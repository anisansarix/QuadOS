import crypto from "node:crypto";
import Decimal from "decimal.js";
import { and, desc, eq, sql } from "drizzle-orm";

import { MONEY_SCALE, toDecimal } from "@/lib/money";
import type { ListSalesQuery, RecordReceiptInput } from "@/modules/sales/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  glAccounts,
  paymentAllocations,
  payments,
  salesInvoices,
} from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import {
  postJournalEntry,
  resolveSystemGlAccounts,
  type JournalLineInput,
} from "@/server/finance/ledger";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

export async function listReceipts(ctx: TenantContext, query: ListSalesQuery = {}) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [
      eq(payments.organizationId, ctx.organizationId),
      eq(payments.paymentDirection, "RECEIPT"),
    ];
    if (query.companyId) conditions.push(eq(payments.companyId, query.companyId));
    if (query.customerId) conditions.push(eq(payments.partyId, query.customerId));
    return tx
      .select()
      .from(payments)
      .where(and(...conditions))
      .orderBy(desc(payments.paymentDate), desc(payments.createdAt));
  });
}

export async function getReceiptById(ctx: TenantContext, receiptId: string) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [receipt] = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.organizationId, ctx.organizationId),
          eq(payments.id, receiptId),
          eq(payments.paymentDirection, "RECEIPT"),
        ),
      )
      .limit(1);
    if (!receipt) throw new NotFoundError("Payment receipt not found");

    const allocations = await tx
      .select()
      .from(paymentAllocations)
      .where(
        and(
          eq(paymentAllocations.organizationId, ctx.organizationId),
          eq(paymentAllocations.paymentId, receiptId),
        ),
      );
    return { ...receipt, allocations };
  });
}

export async function recordPaymentReceipt(
  ctx: TenantContext,
  input: RecordReceiptInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  const netAmount = toDecimal(input.netAmount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
  const tdsAmount = toDecimal(input.tdsAmount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
  const grossAmount = netAmount.plus(tdsAmount);

  if (grossAmount.lte(0)) {
    throw new ValidationError("Total receipt gross amount (net + TDS) must be greater than zero");
  }

  const allocatedIds = new Set<string>();
  for (const alloc of input.allocations) {
    if (allocatedIds.has(alloc.salesInvoiceId)) {
      throw new ValidationError(`Duplicate invoice allocation: ${alloc.salesInvoiceId}`);
    }
    allocatedIds.add(alloc.salesInvoiceId);
  }

  const allocatedSum = input.allocations.reduce(
    (sum, alloc) =>
      sum.plus(toDecimal(alloc.amount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP)),
    new Decimal(0),
  );
  if (!allocatedSum.equals(grossAmount)) {
    throw new ValidationError(
      `Allocated invoice total (${allocatedSum.toFixed(MONEY_SCALE)}) must equal gross receipt amount (${grossAmount.toFixed(MONEY_SCALE)})`,
    );
  }

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "payment_receipt.record",
      idempotencyKey,
      payload: input,
      responseStatus: 201,
      execute: async () => {
        const [branch] = await tx
          .select({ id: branches.id })
          .from(branches)
          .where(
            and(
              eq(branches.organizationId, ctx.organizationId),
              eq(branches.companyId, input.companyId),
              eq(branches.id, input.branchId),
            ),
          )
          .limit(1);
        if (!branch) throw new NotFoundError("Branch not found in company");

        const requiredRoles = ["AR"];
        if (tdsAmount.gt(0)) requiredRoles.push("TDS_RECEIVABLE");
        if (!input.depositAccountId) {
          requiredRoles.push(input.paymentMode === "CASH" ? "CASH" : "BANK");
        }

        const glMap = await resolveSystemGlAccounts(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          roles: requiredRoles,
        });

        let depositAccountId = input.depositAccountId;
        if (depositAccountId) {
          const [acct] = await tx
            .select({
              id: glAccounts.id,
              isActive: glAccounts.isActive,
              isPaymentAccount: glAccounts.isPaymentAccount,
              accountType: glAccounts.accountType,
            })
            .from(glAccounts)
            .where(
              and(
                eq(glAccounts.organizationId, ctx.organizationId),
                eq(glAccounts.companyId, input.companyId),
                eq(glAccounts.id, depositAccountId),
              ),
            )
            .limit(1);
          if (!acct) throw new NotFoundError("Deposit GL account not found in company");
          if (!acct.isActive || !acct.isPaymentAccount || acct.accountType !== "ASSET") {
            throw new ValidationError(
              "Deposit account must be an active Cash or Bank payment account",
            );
          }
        } else {
          depositAccountId = glMap.get(input.paymentMode === "CASH" ? "CASH" : "BANK")!;
        }

        // Lock and validate each allocated invoice
        const lockedInvoices: Array<{
          id: string;
          paidAmount: Decimal;
          balanceDue: Decimal;
          amount: Decimal;
        }> = [];
        for (const alloc of input.allocations) {
          const [invoice] = await tx
            .select()
            .from(salesInvoices)
            .where(
              and(
                eq(salesInvoices.organizationId, ctx.organizationId),
                eq(salesInvoices.companyId, input.companyId),
                eq(salesInvoices.id, alloc.salesInvoiceId),
              ),
            )
            .for("update")
            .limit(1);

          if (!invoice) {
            throw new NotFoundError(`Invoice not found: ${alloc.salesInvoiceId}`);
          }
          if (invoice.status !== "POSTED") {
            throw new ConflictError("Payments can only be allocated to POSTED invoices");
          }
          if (invoice.customerId !== input.customerId) {
            throw new ValidationError("Allocated invoice belongs to a different customer");
          }

          const allocAmount = toDecimal(alloc.amount).toDecimalPlaces(
            MONEY_SCALE,
            Decimal.ROUND_HALF_UP,
          );
          const balance = toDecimal(invoice.balanceDue);
          if (allocAmount.gt(balance)) {
            throw new ConflictError(
              `Allocation (${allocAmount.toFixed(MONEY_SCALE)}) exceeds invoice balance due (${balance.toFixed(MONEY_SCALE)})`,
            );
          }

          lockedInvoices.push({
            id: invoice.id,
            paidAmount: toDecimal(invoice.paidAmount),
            balanceDue: balance,
            amount: allocAmount,
          });
        }

        const seq = await allocateDocumentNumber(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          branchId: input.branchId,
          documentType: "PAYMENT_RECEIPT",
          documentDate: input.paymentDate,
          customPrefix: "RCPT",
        });

        const journalLinesInput: JournalLineInput[] = [];
        if (netAmount.gt(0)) {
          journalLinesInput.push({
            glAccountId: depositAccountId,
            debit: netAmount.toFixed(MONEY_SCALE),
            description: `Receipt ${seq.documentNumber}`,
          });
        }
        if (tdsAmount.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("TDS_RECEIVABLE")!,
            partyId: input.customerId,
            debit: tdsAmount.toFixed(MONEY_SCALE),
            description: `TDS ${input.tdsSection ?? ""} - ${seq.documentNumber}`.trim(),
          });
        }
        journalLinesInput.push({
          glAccountId: glMap.get("AR")!,
          partyId: input.customerId,
          credit: grossAmount.toFixed(MONEY_SCALE),
          description: `AR settlement - ${seq.documentNumber}`,
        });

        const paymentId = crypto.randomUUID();
        const journal = await postJournalEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          branchId: input.branchId,
          entryDate: input.paymentDate,
          sourceDocType: "PAYMENT_RECEIPT",
          sourceDocId: paymentId,
          narration: `Payment Receipt ${seq.documentNumber}`,
          createdByUserId: ctx.user.id,
          lines: journalLinesInput,
        });

        const [receipt] = await tx
          .insert(payments)
          .values({
            id: paymentId,
            organizationId: ctx.organizationId,
            companyId: input.companyId,
            branchId: input.branchId,
            partyId: input.customerId,
            paymentDirection: "RECEIPT",
            paymentNumber: seq.documentNumber,
            paymentDate: input.paymentDate,
            financialYear: seq.financialYear,
            paymentMode: input.paymentMode,
            depositAccountId,
            referenceNumber: input.referenceNumber ?? null,
            netAmount: netAmount.toFixed(MONEY_SCALE),
            tdsAmount: tdsAmount.toFixed(MONEY_SCALE),
            tdsSection: input.tdsSection ?? null,
            grossAmount: grossAmount.toFixed(MONEY_SCALE),
            notes: input.notes ?? null,
            journalEntryId: journal.journalEntryId,
            createdByUserId: ctx.user.id,
          })
          .returning();

        for (const inv of lockedInvoices) {
          await tx.insert(paymentAllocations).values({
            organizationId: ctx.organizationId,
            paymentId: receipt!.id,
            targetDocType: "SALES_INVOICE",
            targetDocId: inv.id,
            allocatedAmount: inv.amount.toFixed(MONEY_SCALE),
          });

          const nextPaid = inv.paidAmount.plus(inv.amount);
          const nextBalance = inv.balanceDue.minus(inv.amount);
          const nextStatus = nextBalance.isZero() ? "PAID" : "PARTIALLY_PAID";

          await tx
            .update(salesInvoices)
            .set({
              paidAmount: nextPaid.toFixed(MONEY_SCALE),
              balanceDue: nextBalance.toFixed(MONEY_SCALE),
              paymentStatus: nextStatus,
              updatedAt: sql`NOW()`,
            })
            .where(
              and(
                eq(salesInvoices.organizationId, ctx.organizationId),
                eq(salesInvoices.id, inv.id),
              ),
            );
        }

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "payment_receipt.recorded",
          entityType: "payment",
          entityId: receipt!.id,
          requestId,
          metadata: {
            paymentNumber: seq.documentNumber,
            netAmount: receipt!.netAmount,
            tdsAmount: receipt!.tdsAmount,
            grossAmount: receipt!.grossAmount,
          },
        });

        return {
          resourceId: receipt!.id,
          result: {
            receiptId: receipt!.id,
            paymentNumber: receipt!.paymentNumber,
            journalEntryId: journal.journalEntryId,
            netAmount: receipt!.netAmount,
            tdsAmount: receipt!.tdsAmount,
            grossAmount: receipt!.grossAmount,
          },
        };
      },
    }),
  );
}
