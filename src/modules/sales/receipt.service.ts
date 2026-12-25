import crypto from "node:crypto";
import Decimal from "decimal.js";
import { and, desc, eq, sql } from "drizzle-orm";

import { MONEY_SCALE, toDecimal } from "@/lib/money";
import type {
  ApplyReceiptAdvanceInput,
  ListSalesQuery,
  RecordReceiptInput,
  VoidSalesDocumentInput,
} from "@/modules/sales/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  glAccounts,
  parties,
  paymentAllocations,
  payments,
  salesInvoices,
} from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import {
  postJournalEntry,
  postReversingJournalForEntry,
  resolveSystemGlAccounts,
  type JournalLineInput,
} from "@/server/finance/ledger";
import { assertPostingDateAllowed } from "@/server/finance/period-lock";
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
  if (allocatedSum.gt(grossAmount)) {
    throw new ValidationError(
      `Allocated invoice total (${allocatedSum.toFixed(MONEY_SCALE)}) cannot exceed gross receipt amount (${grossAmount.toFixed(MONEY_SCALE)})`,
    );
  }
  const unallocatedAmount = grossAmount.minus(allocatedSum);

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

        const [customer] = await tx
          .select({ id: parties.id, partyType: parties.partyType })
          .from(parties)
          .where(
            and(
              eq(parties.organizationId, ctx.organizationId),
              eq(parties.companyId, input.companyId),
              eq(parties.id, input.customerId),
            ),
          )
          .limit(1);
        if (!customer) throw new NotFoundError("Customer not found in company");
        if (customer.partyType !== "CUSTOMER" && customer.partyType !== "BOTH") {
          throw new ValidationError("Selected party is not a customer");
        }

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
            status: "POSTED",
            allocatedAmount: allocatedSum.toFixed(MONEY_SCALE),
            unallocatedAmount: unallocatedAmount.toFixed(MONEY_SCALE),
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
            allocatedAmount: receipt!.allocatedAmount,
            unallocatedAmount: receipt!.unallocatedAmount,
            status: receipt!.status,
          },
        };
      },
    }),
  );
}

export async function applyReceiptAdvanceToInvoices(
  ctx: TenantContext,
  receiptId: string,
  input: ApplyReceiptAdvanceInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  const seenIds = new Set<string>();
  for (const alloc of input.allocations) {
    if (seenIds.has(alloc.salesInvoiceId)) {
      throw new ValidationError(`Duplicate invoice allocation: ${alloc.salesInvoiceId}`);
    }
    seenIds.add(alloc.salesInvoiceId);
  }

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "payment_receipt.apply_advance",
      idempotencyKey,
      payload: { receiptId, ...input },
      responseStatus: 200,
      execute: async () => {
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
          .for("update")
          .limit(1);

        if (!receipt) throw new NotFoundError("Payment receipt not found");
        if (receipt.status !== "POSTED") {
          throw new ConflictError("Cannot apply advance from a voided receipt");
        }
        if (input.applicationDate < receipt.paymentDate) {
          throw new ValidationError(
            `Application date (${input.applicationDate}) cannot be earlier than receipt date (${receipt.paymentDate})`,
          );
        }

        await assertPostingDateAllowed(tx, {
          organizationId: ctx.organizationId,
          companyId: receipt.companyId,
          documentDate: input.applicationDate,
        });

        const totalApply = input.allocations.reduce(
          (sum, a) =>
            sum.plus(toDecimal(a.amount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP)),
          new Decimal(0),
        );
        const unallocated = toDecimal(receipt.unallocatedAmount);
        if (totalApply.gt(unallocated)) {
          throw new ConflictError(
            `Applied amount (${totalApply.toFixed(MONEY_SCALE)}) exceeds unallocated advance (${unallocated.toFixed(MONEY_SCALE)})`,
          );
        }

        for (const alloc of input.allocations) {
          const [invoice] = await tx
            .select()
            .from(salesInvoices)
            .where(
              and(
                eq(salesInvoices.organizationId, ctx.organizationId),
                eq(salesInvoices.companyId, receipt.companyId),
                eq(salesInvoices.id, alloc.salesInvoiceId),
              ),
            )
            .for("update")
            .limit(1);

          if (!invoice) throw new NotFoundError(`Invoice not found: ${alloc.salesInvoiceId}`);
          if (invoice.status !== "POSTED") {
            throw new ConflictError("Advance can only be applied to POSTED invoices");
          }
          if (invoice.customerId !== receipt.partyId) {
            throw new ValidationError("Target invoice belongs to a different customer");
          }
          if (input.applicationDate < invoice.invoiceDate) {
            throw new ValidationError(
              `Application date (${input.applicationDate}) cannot be earlier than invoice date (${invoice.invoiceDate})`,
            );
          }

          const amount = toDecimal(alloc.amount).toDecimalPlaces(
            MONEY_SCALE,
            Decimal.ROUND_HALF_UP,
          );
          const balance = toDecimal(invoice.balanceDue);
          if (amount.gt(balance)) {
            throw new ConflictError(
              `Applied amount (${amount.toFixed(MONEY_SCALE)}) exceeds invoice balance due (${balance.toFixed(MONEY_SCALE)})`,
            );
          }

          const [existingAlloc] = await tx
            .select()
            .from(paymentAllocations)
            .where(
              and(
                eq(paymentAllocations.organizationId, ctx.organizationId),
                eq(paymentAllocations.paymentId, receipt.id),
                eq(paymentAllocations.targetDocType, "SALES_INVOICE"),
                eq(paymentAllocations.targetDocId, invoice.id),
              ),
            )
            .for("update")
            .limit(1);

          if (existingAlloc) {
            await tx
              .update(paymentAllocations)
              .set({
                allocatedAmount: toDecimal(existingAlloc.allocatedAmount)
                  .plus(amount)
                  .toFixed(MONEY_SCALE),
              })
              .where(eq(paymentAllocations.id, existingAlloc.id));
          } else {
            await tx.insert(paymentAllocations).values({
              organizationId: ctx.organizationId,
              paymentId: receipt.id,
              targetDocType: "SALES_INVOICE",
              targetDocId: invoice.id,
              allocatedAmount: amount.toFixed(MONEY_SCALE),
            });
          }

          const nextPaid = toDecimal(invoice.paidAmount).plus(amount);
          const nextBalance = balance.minus(amount);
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
                eq(salesInvoices.id, invoice.id),
              ),
            );
        }

        const nextAllocated = toDecimal(receipt.allocatedAmount).plus(totalApply);
        const nextUnallocated = unallocated.minus(totalApply);
        const [updatedReceipt] = await tx
          .update(payments)
          .set({
            allocatedAmount: nextAllocated.toFixed(MONEY_SCALE),
            unallocatedAmount: nextUnallocated.toFixed(MONEY_SCALE),
          })
          .where(and(eq(payments.organizationId, ctx.organizationId), eq(payments.id, receipt.id)))
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "payment_receipt.advance_applied",
          entityType: "payment",
          entityId: receipt.id,
          requestId,
          metadata: {
            paymentNumber: receipt.paymentNumber,
            appliedAmount: totalApply.toFixed(MONEY_SCALE),
            remainingUnallocated: nextUnallocated.toFixed(MONEY_SCALE),
            allocationCount: input.allocations.length,
          },
        });

        return {
          resourceId: receipt.id,
          result: {
            receiptId: updatedReceipt!.id,
            allocatedAmount: updatedReceipt!.allocatedAmount,
            unallocatedAmount: updatedReceipt!.unallocatedAmount,
          },
        };
      },
    }),
  );
}

export async function voidPaymentReceipt(
  ctx: TenantContext,
  receiptId: string,
  input: VoidSalesDocumentInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "payment_receipt.void",
      idempotencyKey,
      payload: { receiptId, ...input },
      responseStatus: 200,
      execute: async () => {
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
          .for("update")
          .limit(1);

        if (!receipt) throw new NotFoundError("Payment receipt not found");
        if (receipt.status !== "POSTED") {
          throw new ConflictError("Payment receipt is already voided");
        }
        if (input.voidDate < receipt.paymentDate) {
          throw new ValidationError(
            `Void date (${input.voidDate}) cannot be earlier than receipt date (${receipt.paymentDate})`,
          );
        }
        if (!receipt.journalEntryId) {
          throw new ConflictError("Payment receipt is missing its journal entry reference");
        }

        const allocations = await tx
          .select()
          .from(paymentAllocations)
          .where(
            and(
              eq(paymentAllocations.organizationId, ctx.organizationId),
              eq(paymentAllocations.paymentId, receipt.id),
            ),
          );

        for (const alloc of allocations) {
          if (alloc.targetDocType !== "SALES_INVOICE") continue;
          const [invoice] = await tx
            .select()
            .from(salesInvoices)
            .where(
              and(
                eq(salesInvoices.organizationId, ctx.organizationId),
                eq(salesInvoices.id, alloc.targetDocId),
              ),
            )
            .for("update")
            .limit(1);
          if (!invoice) continue;

          const allocAmt = toDecimal(alloc.allocatedAmount);
          const nextPaid = Decimal.max(0, toDecimal(invoice.paidAmount).minus(allocAmt));
          const nextCredited = toDecimal(invoice.creditedAmount);
          const nextBalance = toDecimal(invoice.balanceDue).plus(allocAmt);
          const nextPaymentStatus =
            nextPaid.isZero() && nextCredited.isZero()
              ? "UNPAID"
              : nextBalance.isZero()
                ? "PAID"
                : "PARTIALLY_PAID";

          await tx
            .update(salesInvoices)
            .set({
              paidAmount: nextPaid.toFixed(MONEY_SCALE),
              balanceDue: nextBalance.toFixed(MONEY_SCALE),
              paymentStatus: nextPaymentStatus,
              updatedAt: sql`NOW()`,
            })
            .where(
              and(
                eq(salesInvoices.organizationId, ctx.organizationId),
                eq(salesInvoices.id, invoice.id),
              ),
            );
        }

        const reversal = await postReversingJournalForEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: receipt.companyId,
          branchId: receipt.branchId,
          originalJournalEntryId: receipt.journalEntryId,
          reversalDate: input.voidDate,
          reason: input.reason,
          sourceDocId: receipt.id,
          createdByUserId: ctx.user.id,
        });

        const [voided] = await tx
          .update(payments)
          .set({
            status: "VOIDED",
            allocatedAmount: "0.0000",
            unallocatedAmount: "0.0000",
            voidedAt: sql`NOW()`,
            voidedByUserId: ctx.user.id,
            voidReason: input.reason,
            reversalJournalEntryId: reversal.journalEntryId,
          })
          .where(and(eq(payments.organizationId, ctx.organizationId), eq(payments.id, receipt.id)))
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "payment_receipt.voided",
          entityType: "payment",
          entityId: receipt.id,
          requestId,
          metadata: {
            paymentNumber: receipt.paymentNumber,
            reversalJournalEntryId: reversal.journalEntryId,
            reversalEntryNumber: reversal.entryNumber,
            voidDate: input.voidDate,
            reason: input.reason,
          },
        });

        return {
          resourceId: receipt.id,
          result: {
            receiptId: voided!.id,
            paymentNumber: voided!.paymentNumber,
            status: voided!.status,
            reversalJournalEntryId: reversal.journalEntryId,
            reversalEntryNumber: reversal.entryNumber,
          },
        };
      },
    }),
  );
}
