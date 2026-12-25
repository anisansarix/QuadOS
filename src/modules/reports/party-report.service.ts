import Decimal from "decimal.js";
import { and, asc, eq, gte, inArray, lt, lte } from "drizzle-orm";

import { MONEY_SCALE, toDecimal } from "@/lib/money";
import type { PartyAgingQuery, PartyLedgerQuery } from "@/modules/reports/schemas";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  creditNoteApplications,
  creditNotes,
  debitNoteApplications,
  debitNotes,
  glAccounts,
  journalEntries,
  journalLines,
  parties,
  paymentAllocations,
  payments,
  purchaseBills,
  salesInvoices,
} from "@/server/db/schema";
import { NotFoundError } from "@/server/http/errors";

function utcDateDiffDays(laterIso: string, earlierIso: string): number {
  const [ly, lm, ld] = laterIso.split("-").map(Number);
  const [ey, em, ed] = earlierIso.split("-").map(Number);
  const laterMs = Date.UTC(ly!, (lm ?? 1) - 1, ld ?? 1);
  const earlierMs = Date.UTC(ey!, (em ?? 1) - 1, ed ?? 1);
  return Math.floor((laterMs - earlierMs) / 86_400_000);
}

export async function getPartyLedger(ctx: TenantContext, query: PartyLedgerQuery) {
  authorize(ctx, "report:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const [party] = await tx
      .select()
      .from(parties)
      .where(
        and(
          eq(parties.organizationId, ctx.organizationId),
          eq(parties.companyId, query.companyId),
          eq(parties.id, query.partyId),
        ),
      )
      .limit(1);
    if (!party) throw new NotFoundError("Party not found in company");

    const priorLines = await tx
      .select({ debit: journalLines.debit, credit: journalLines.credit })
      .from(journalLines)
      .innerJoin(
        journalEntries,
        and(
          eq(journalEntries.organizationId, journalLines.organizationId),
          eq(journalEntries.id, journalLines.journalEntryId),
        ),
      )
      .innerJoin(
        glAccounts,
        and(
          eq(glAccounts.organizationId, journalLines.organizationId),
          eq(glAccounts.id, journalLines.glAccountId),
        ),
      )
      .where(
        and(
          eq(journalLines.organizationId, ctx.organizationId),
          eq(journalEntries.companyId, query.companyId),
          eq(journalLines.partyId, query.partyId),
          inArray(glAccounts.systemRole, ["AR", "AP"]),
          lt(journalEntries.entryDate, query.fromDate),
        ),
      );

    let running = new Decimal(0);
    for (const p of priorLines) {
      running = running.plus(p.debit).minus(p.credit);
    }
    const openingBalance = running;

    const rows = await tx
      .select({
        id: journalLines.id,
        entryDate: journalEntries.entryDate,
        entryNumber: journalEntries.entryNumber,
        sourceDocType: journalEntries.sourceDocType,
        narration: journalEntries.narration,
        description: journalLines.description,
        accountName: glAccounts.name,
        accountCode: glAccounts.code,
        debit: journalLines.debit,
        credit: journalLines.credit,
      })
      .from(journalLines)
      .innerJoin(
        journalEntries,
        and(
          eq(journalEntries.organizationId, journalLines.organizationId),
          eq(journalEntries.id, journalLines.journalEntryId),
        ),
      )
      .innerJoin(
        glAccounts,
        and(
          eq(glAccounts.organizationId, journalLines.organizationId),
          eq(glAccounts.id, journalLines.glAccountId),
        ),
      )
      .where(
        and(
          eq(journalLines.organizationId, ctx.organizationId),
          eq(journalEntries.companyId, query.companyId),
          eq(journalLines.partyId, query.partyId),
          inArray(glAccounts.systemRole, ["AR", "AP"]),
          gte(journalEntries.entryDate, query.fromDate),
          lte(journalEntries.entryDate, query.toDate),
        ),
      )
      .orderBy(
        asc(journalEntries.entryDate),
        asc(journalEntries.createdAt),
        asc(journalLines.lineNumber),
      );

    const entries = rows.map((row) => {
      running = running.plus(row.debit).minus(row.credit);
      return {
        id: row.id,
        entryDate: row.entryDate,
        entryNumber: row.entryNumber,
        sourceDocType: row.sourceDocType,
        accountCode: row.accountCode,
        accountName: row.accountName,
        description: row.description ?? row.narration ?? "",
        debit: row.debit,
        credit: row.credit,
        runningBalance: running.abs().toFixed(MONEY_SCALE),
        balanceType: running.gte(0) ? ("Dr" as const) : ("Cr" as const),
      };
    });

    return {
      party: {
        id: party.id,
        code: party.code,
        name: party.name,
        partyType: party.partyType,
        gstin: party.gstin,
      },
      fromDate: query.fromDate,
      toDate: query.toDate,
      openingBalance: openingBalance.abs().toFixed(MONEY_SCALE),
      openingBalanceType: openingBalance.gte(0) ? ("Dr" as const) : ("Cr" as const),
      closingBalance: running.abs().toFixed(MONEY_SCALE),
      closingBalanceType: running.gte(0) ? ("Dr" as const) : ("Cr" as const),
      entries,
    };
  });
}

export interface PartyAgingRow {
  partyId: string;
  partyCode: string;
  partyName: string;
  gstin: string | null;
  openDocCount: number;
  current: string;
  days1To30: string;
  days31To60: string;
  days61To90: string;
  days90Plus: string;
  totalOutstanding: string;
}

export async function getPartyAgingReport(ctx: TenantContext, query: PartyAgingQuery) {
  authorize(ctx, "report:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const asOfDate = query.asOfDate;
    const isAr = query.direction === "AR";

    type OpenDoc = {
      id: string;
      partyId: string;
      partyCode: string;
      partyName: string;
      gstin: string | null;
      dueDate: string;
      asOfBalance: Decimal;
    };

    const openDocs: OpenDoc[] = [];

    if (isAr) {
      const invoices = await tx
        .select({
          id: salesInvoices.id,
          partyId: salesInvoices.customerId,
          partyCode: parties.code,
          partyName: parties.name,
          gstin: parties.gstin,
          dueDate: salesInvoices.dueDate,
          status: salesInvoices.status,
          grandTotal: salesInvoices.grandTotal,
          reversalJournalEntryId: salesInvoices.reversalJournalEntryId,
        })
        .from(salesInvoices)
        .innerJoin(
          parties,
          and(
            eq(parties.organizationId, salesInvoices.organizationId),
            eq(parties.id, salesInvoices.customerId),
          ),
        )
        .where(
          and(
            eq(salesInvoices.organizationId, ctx.organizationId),
            eq(salesInvoices.companyId, query.companyId),
            inArray(salesInvoices.status, ["POSTED", "VOIDED"]),
            lte(salesInvoices.invoiceDate, asOfDate),
          ),
        );

      const invIds = invoices.map((i) => i.id);
      const revIds = invoices
        .map((i) => i.reversalJournalEntryId)
        .filter((id): id is string => Boolean(id));

      const revDates = new Map<string, string>();
      if (revIds.length > 0) {
        const revRows = await tx
          .select({ id: journalEntries.id, entryDate: journalEntries.entryDate })
          .from(journalEntries)
          .where(
            and(
              eq(journalEntries.organizationId, ctx.organizationId),
              inArray(journalEntries.id, revIds),
            ),
          );
        for (const r of revRows) revDates.set(r.id, r.entryDate);
      }

      const activeInvoices = invoices.filter((inv) => {
        if (inv.status === "POSTED") return true;
        const revDate = inv.reversalJournalEntryId
          ? revDates.get(inv.reversalJournalEntryId)
          : undefined;
        return revDate !== undefined && revDate > asOfDate;
      });

      const activeInvIds = activeInvoices.map((i) => i.id);
      const settledByInv = new Map<string, Decimal>();
      const addSettled = (id: string, amt: Decimal) => {
        settledByInv.set(id, (settledByInv.get(id) ?? new Decimal(0)).plus(amt));
      };

      if (activeInvIds.length > 0) {
        const allocs = await tx
          .select({
            targetDocId: paymentAllocations.targetDocId,
            allocatedAmount: paymentAllocations.allocatedAmount,
            paymentStatus: payments.status,
            paymentReversalId: payments.reversalJournalEntryId,
          })
          .from(paymentAllocations)
          .innerJoin(
            payments,
            and(
              eq(payments.organizationId, paymentAllocations.organizationId),
              eq(payments.id, paymentAllocations.paymentId),
            ),
          )
          .where(
            and(
              eq(paymentAllocations.organizationId, ctx.organizationId),
              eq(paymentAllocations.targetDocType, "SALES_INVOICE"),
              inArray(paymentAllocations.targetDocId, activeInvIds),
              lte(payments.paymentDate, asOfDate),
            ),
          );

        const payRevIds = allocs
          .map((a) => a.paymentReversalId)
          .filter((id): id is string => Boolean(id));
        const payRevDates = new Map<string, string>();
        if (payRevIds.length > 0) {
          const rows = await tx
            .select({ id: journalEntries.id, entryDate: journalEntries.entryDate })
            .from(journalEntries)
            .where(
              and(
                eq(journalEntries.organizationId, ctx.organizationId),
                inArray(journalEntries.id, payRevIds),
              ),
            );
          for (const r of rows) payRevDates.set(r.id, r.entryDate);
        }

        for (const a of allocs) {
          if (a.paymentStatus === "VOIDED") {
            const revDate = a.paymentReversalId ? payRevDates.get(a.paymentReversalId) : undefined;
            if (!revDate || revDate <= asOfDate) continue;
          }
          addSettled(a.targetDocId, toDecimal(a.allocatedAmount));
        }

        const directNotes = await tx
          .select({
            salesInvoiceId: creditNotes.salesInvoiceId,
            appliedAmount: creditNotes.appliedAmount,
            grandTotal: creditNotes.grandTotal,
          })
          .from(creditNotes)
          .where(
            and(
              eq(creditNotes.organizationId, ctx.organizationId),
              inArray(creditNotes.salesInvoiceId, activeInvIds),
              eq(creditNotes.status, "POSTED"),
              lte(creditNotes.creditNoteDate, asOfDate),
            ),
          );
        for (const cn of directNotes) {
          addSettled(cn.salesInvoiceId, toDecimal(cn.appliedAmount));
        }

        const offsetApps = await tx
          .select({
            targetSalesInvoiceId: creditNoteApplications.targetSalesInvoiceId,
            amount: creditNoteApplications.amount,
          })
          .from(creditNoteApplications)
          .where(
            and(
              eq(creditNoteApplications.organizationId, ctx.organizationId),
              eq(creditNoteApplications.applicationType, "INVOICE_OFFSET"),
              inArray(creditNoteApplications.targetSalesInvoiceId, activeInvIds),
              lte(creditNoteApplications.applicationDate, asOfDate),
            ),
          );
        for (const app of offsetApps) {
          if (app.targetSalesInvoiceId) {
            addSettled(app.targetSalesInvoiceId, toDecimal(app.amount));
          }
        }
      }

      void invIds;
      for (const inv of activeInvoices) {
        const remaining = toDecimal(inv.grandTotal).minus(
          settledByInv.get(inv.id) ?? new Decimal(0),
        );
        if (remaining.gt(0)) {
          openDocs.push({
            id: inv.id,
            partyId: inv.partyId,
            partyCode: inv.partyCode,
            partyName: inv.partyName,
            gstin: inv.gstin,
            dueDate: inv.dueDate,
            asOfBalance: remaining,
          });
        }
      }
    } else {
      const bills = await tx
        .select({
          id: purchaseBills.id,
          partyId: purchaseBills.vendorId,
          partyCode: parties.code,
          partyName: parties.name,
          gstin: parties.gstin,
          dueDate: purchaseBills.dueDate,
          status: purchaseBills.status,
          netPayable: purchaseBills.netPayable,
          reversalJournalEntryId: purchaseBills.reversalJournalEntryId,
        })
        .from(purchaseBills)
        .innerJoin(
          parties,
          and(
            eq(parties.organizationId, purchaseBills.organizationId),
            eq(parties.id, purchaseBills.vendorId),
          ),
        )
        .where(
          and(
            eq(purchaseBills.organizationId, ctx.organizationId),
            eq(purchaseBills.companyId, query.companyId),
            inArray(purchaseBills.status, ["POSTED", "VOIDED"]),
            lte(purchaseBills.billDate, asOfDate),
          ),
        );

      const revIds = bills
        .map((b) => b.reversalJournalEntryId)
        .filter((id): id is string => Boolean(id));
      const revDates = new Map<string, string>();
      if (revIds.length > 0) {
        const revRows = await tx
          .select({ id: journalEntries.id, entryDate: journalEntries.entryDate })
          .from(journalEntries)
          .where(
            and(
              eq(journalEntries.organizationId, ctx.organizationId),
              inArray(journalEntries.id, revIds),
            ),
          );
        for (const r of revRows) revDates.set(r.id, r.entryDate);
      }

      const activeBills = bills.filter((bill) => {
        if (bill.status === "POSTED") return true;
        const revDate = bill.reversalJournalEntryId
          ? revDates.get(bill.reversalJournalEntryId)
          : undefined;
        return revDate !== undefined && revDate > asOfDate;
      });

      const activeBillIds = activeBills.map((b) => b.id);
      const settledByBill = new Map<string, Decimal>();
      const addSettled = (id: string, amt: Decimal) => {
        settledByBill.set(id, (settledByBill.get(id) ?? new Decimal(0)).plus(amt));
      };

      if (activeBillIds.length > 0) {
        const allocs = await tx
          .select({
            targetDocId: paymentAllocations.targetDocId,
            allocatedAmount: paymentAllocations.allocatedAmount,
            paymentStatus: payments.status,
            paymentReversalId: payments.reversalJournalEntryId,
          })
          .from(paymentAllocations)
          .innerJoin(
            payments,
            and(
              eq(payments.organizationId, paymentAllocations.organizationId),
              eq(payments.id, paymentAllocations.paymentId),
            ),
          )
          .where(
            and(
              eq(paymentAllocations.organizationId, ctx.organizationId),
              eq(paymentAllocations.targetDocType, "PURCHASE_BILL"),
              inArray(paymentAllocations.targetDocId, activeBillIds),
              lte(payments.paymentDate, asOfDate),
            ),
          );

        const payRevIds = allocs
          .map((a) => a.paymentReversalId)
          .filter((id): id is string => Boolean(id));
        const payRevDates = new Map<string, string>();
        if (payRevIds.length > 0) {
          const rows = await tx
            .select({ id: journalEntries.id, entryDate: journalEntries.entryDate })
            .from(journalEntries)
            .where(
              and(
                eq(journalEntries.organizationId, ctx.organizationId),
                inArray(journalEntries.id, payRevIds),
              ),
            );
          for (const r of rows) payRevDates.set(r.id, r.entryDate);
        }

        for (const a of allocs) {
          if (a.paymentStatus === "VOIDED") {
            const revDate = a.paymentReversalId ? payRevDates.get(a.paymentReversalId) : undefined;
            if (!revDate || revDate <= asOfDate) continue;
          }
          addSettled(a.targetDocId, toDecimal(a.allocatedAmount));
        }

        const directNotes = await tx
          .select({
            purchaseBillId: debitNotes.purchaseBillId,
            appliedAmount: debitNotes.appliedAmount,
          })
          .from(debitNotes)
          .where(
            and(
              eq(debitNotes.organizationId, ctx.organizationId),
              inArray(debitNotes.purchaseBillId, activeBillIds),
              eq(debitNotes.status, "POSTED"),
              lte(debitNotes.debitNoteDate, asOfDate),
            ),
          );
        for (const dn of directNotes) {
          addSettled(dn.purchaseBillId, toDecimal(dn.appliedAmount));
        }

        const offsetApps = await tx
          .select({
            targetPurchaseBillId: debitNoteApplications.targetPurchaseBillId,
            amount: debitNoteApplications.amount,
          })
          .from(debitNoteApplications)
          .where(
            and(
              eq(debitNoteApplications.organizationId, ctx.organizationId),
              eq(debitNoteApplications.applicationType, "BILL_OFFSET"),
              inArray(debitNoteApplications.targetPurchaseBillId, activeBillIds),
              lte(debitNoteApplications.applicationDate, asOfDate),
            ),
          );
        for (const app of offsetApps) {
          if (app.targetPurchaseBillId) {
            addSettled(app.targetPurchaseBillId, toDecimal(app.amount));
          }
        }
      }

      for (const bill of activeBills) {
        const remaining = toDecimal(bill.netPayable).minus(
          settledByBill.get(bill.id) ?? new Decimal(0),
        );
        if (remaining.gt(0)) {
          openDocs.push({
            id: bill.id,
            partyId: bill.partyId,
            partyCode: bill.partyCode,
            partyName: bill.partyName,
            gstin: bill.gstin,
            dueDate: bill.dueDate,
            asOfBalance: remaining,
          });
        }
      }
    }

    const byParty = new Map<
      string,
      {
        partyId: string;
        partyCode: string;
        partyName: string;
        gstin: string | null;
        openDocCount: number;
        current: Decimal;
        days1To30: Decimal;
        days31To60: Decimal;
        days61To90: Decimal;
        days90Plus: Decimal;
        total: Decimal;
      }
    >();

    for (const doc of openDocs) {
      const entry = byParty.get(doc.partyId) ?? {
        partyId: doc.partyId,
        partyCode: doc.partyCode,
        partyName: doc.partyName,
        gstin: doc.gstin,
        openDocCount: 0,
        current: new Decimal(0),
        days1To30: new Decimal(0),
        days31To60: new Decimal(0),
        days61To90: new Decimal(0),
        days90Plus: new Decimal(0),
        total: new Decimal(0),
      };

      const amt = doc.asOfBalance;
      const daysOverdue = utcDateDiffDays(query.asOfDate, doc.dueDate);

      if (daysOverdue <= 0) {
        entry.current = entry.current.plus(amt);
      } else if (daysOverdue <= 30) {
        entry.days1To30 = entry.days1To30.plus(amt);
      } else if (daysOverdue <= 60) {
        entry.days31To60 = entry.days31To60.plus(amt);
      } else if (daysOverdue <= 90) {
        entry.days61To90 = entry.days61To90.plus(amt);
      } else {
        entry.days90Plus = entry.days90Plus.plus(amt);
      }

      entry.openDocCount += 1;
      entry.total = entry.total.plus(amt);
      byParty.set(doc.partyId, entry);
    }

    const sorted = Array.from(byParty.values()).sort((a, b) =>
      a.partyName.localeCompare(b.partyName),
    );

    const totals = sorted.reduce(
      (acc, r) => ({
        current: acc.current.plus(r.current),
        days1To30: acc.days1To30.plus(r.days1To30),
        days31To60: acc.days31To60.plus(r.days31To60),
        days61To90: acc.days61To90.plus(r.days61To90),
        days90Plus: acc.days90Plus.plus(r.days90Plus),
        total: acc.total.plus(r.total),
      }),
      {
        current: new Decimal(0),
        days1To30: new Decimal(0),
        days31To60: new Decimal(0),
        days61To90: new Decimal(0),
        days90Plus: new Decimal(0),
        total: new Decimal(0),
      },
    );

    const rows: PartyAgingRow[] = sorted.map((r) => ({
      partyId: r.partyId,
      partyCode: r.partyCode,
      partyName: r.partyName,
      gstin: r.gstin,
      openDocCount: r.openDocCount,
      current: r.current.toFixed(MONEY_SCALE),
      days1To30: r.days1To30.toFixed(MONEY_SCALE),
      days31To60: r.days31To60.toFixed(MONEY_SCALE),
      days61To90: r.days61To90.toFixed(MONEY_SCALE),
      days90Plus: r.days90Plus.toFixed(MONEY_SCALE),
      totalOutstanding: r.total.toFixed(MONEY_SCALE),
    }));

    return {
      companyId: query.companyId,
      direction: query.direction,
      asOfDate: query.asOfDate,
      rows,
      totals: {
        current: totals.current.toFixed(MONEY_SCALE),
        days1To30: totals.days1To30.toFixed(MONEY_SCALE),
        days31To60: totals.days31To60.toFixed(MONEY_SCALE),
        days61To90: totals.days61To90.toFixed(MONEY_SCALE),
        days90Plus: totals.days90Plus.toFixed(MONEY_SCALE),
        totalOutstanding: totals.total.toFixed(MONEY_SCALE),
      },
    };
  });
}
