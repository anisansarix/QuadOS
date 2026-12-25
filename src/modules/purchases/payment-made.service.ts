import crypto from "node:crypto";
import Decimal from "decimal.js";
import { and, desc, eq, sql } from "drizzle-orm";

import { MONEY_SCALE, toDecimal } from "@/lib/money";
import type { ListPurchasesQuery, RecordPaymentMadeInput } from "@/modules/purchases/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  glAccounts,
  paymentAllocations,
  payments,
  purchaseBills,
} from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import {
  postJournalEntry,
  resolveSystemGlAccounts,
  type JournalLineInput,
} from "@/server/finance/ledger";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

export async function listPaymentsMade(ctx: TenantContext, query: ListPurchasesQuery = {}) {
  authorize(ctx, "purchase:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [
      eq(payments.organizationId, ctx.organizationId),
      eq(payments.paymentDirection, "PAYMENT"),
    ];
    if (query.companyId) conditions.push(eq(payments.companyId, query.companyId));
    if (query.vendorId) conditions.push(eq(payments.partyId, query.vendorId));
    return tx
      .select()
      .from(payments)
      .where(and(...conditions))
      .orderBy(desc(payments.paymentDate), desc(payments.createdAt));
  });
}

export async function getPaymentMadeById(ctx: TenantContext, paymentId: string) {
  authorize(ctx, "purchase:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [payment] = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.organizationId, ctx.organizationId),
          eq(payments.id, paymentId),
          eq(payments.paymentDirection, "PAYMENT"),
        ),
      )
      .limit(1);
    if (!payment) throw new NotFoundError("Payment made not found");

    const allocations = await tx
      .select()
      .from(paymentAllocations)
      .where(
        and(
          eq(paymentAllocations.organizationId, ctx.organizationId),
          eq(paymentAllocations.paymentId, paymentId),
        ),
      );
    return { ...payment, allocations };
  });
}

export async function recordPaymentMade(
  ctx: TenantContext,
  input: RecordPaymentMadeInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "purchase:post");

  const netAmount = toDecimal(input.netAmount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
  const tdsAmount = toDecimal(input.tdsAmount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
  const grossAmount = netAmount.plus(tdsAmount);

  if (grossAmount.lte(0)) {
    throw new ValidationError("Total payment gross amount (net + TDS) must be greater than zero");
  }

  const allocatedIds = new Set<string>();
  for (const alloc of input.allocations) {
    if (allocatedIds.has(alloc.purchaseBillId)) {
      throw new ValidationError(`Duplicate purchase bill allocation: ${alloc.purchaseBillId}`);
    }
    allocatedIds.add(alloc.purchaseBillId);
  }

  const allocatedSum = input.allocations.reduce(
    (sum, alloc) =>
      sum.plus(toDecimal(alloc.amount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP)),
    new Decimal(0),
  );
  if (!allocatedSum.equals(grossAmount)) {
    throw new ValidationError(
      `Allocated bill total (${allocatedSum.toFixed(MONEY_SCALE)}) must equal gross payment amount (${grossAmount.toFixed(MONEY_SCALE)})`,
    );
  }

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "payment_made.record",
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

        const requiredRoles = ["AP"];
        if (tdsAmount.gt(0)) requiredRoles.push("TDS_PAYABLE");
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

        const lockedBills: Array<{
          id: string;
          paidAmount: Decimal;
          balanceDue: Decimal;
          amount: Decimal;
        }> = [];

        for (const alloc of input.allocations) {
          const [bill] = await tx
            .select()
            .from(purchaseBills)
            .where(
              and(
                eq(purchaseBills.organizationId, ctx.organizationId),
                eq(purchaseBills.companyId, input.companyId),
                eq(purchaseBills.id, alloc.purchaseBillId),
              ),
            )
            .for("update")
            .limit(1);

          if (!bill) {
            throw new NotFoundError(`Purchase bill not found: ${alloc.purchaseBillId}`);
          }
          if (bill.status !== "POSTED") {
            throw new ConflictError("Payments can only be allocated to POSTED purchase bills");
          }
          if (bill.vendorId !== input.vendorId) {
            throw new ValidationError("Allocated purchase bill belongs to a different vendor");
          }

          // TDS Double-Deduction Guard
          if (
            tdsAmount.gt(0) &&
            toDecimal(bill.tdsAmount).gt(0) &&
            input.overrideTdsGuard !== true
          ) {
            throw new ConflictError("TDS_ALREADY_DEDUCTED_ON_BILL", {
              purchaseBillId: bill.id,
              billNumber: bill.billNumber,
              billTdsAmount: bill.tdsAmount,
            });
          }

          const allocAmount = toDecimal(alloc.amount).toDecimalPlaces(
            MONEY_SCALE,
            Decimal.ROUND_HALF_UP,
          );
          const balance = toDecimal(bill.balanceDue);
          if (allocAmount.gt(balance)) {
            throw new ConflictError(
              `Allocation (${allocAmount.toFixed(MONEY_SCALE)}) exceeds purchase bill balance due (${balance.toFixed(MONEY_SCALE)})`,
            );
          }

          lockedBills.push({
            id: bill.id,
            paidAmount: toDecimal(bill.paidAmount),
            balanceDue: balance,
            amount: allocAmount,
          });
        }

        const seq = await allocateDocumentNumber(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          branchId: input.branchId,
          documentType: "PAYMENT_MADE",
          documentDate: input.paymentDate,
        });

        const journalLinesInput: JournalLineInput[] = [
          {
            glAccountId: glMap.get("AP")!,
            partyId: input.vendorId,
            debit: grossAmount.toFixed(MONEY_SCALE),
            description: `AP settlement - ${seq.documentNumber}`,
          },
        ];
        if (netAmount.gt(0)) {
          journalLinesInput.push({
            glAccountId: depositAccountId,
            credit: netAmount.toFixed(MONEY_SCALE),
            description: `Payment ${seq.documentNumber}`,
          });
        }
        if (tdsAmount.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("TDS_PAYABLE")!,
            partyId: input.vendorId,
            credit: tdsAmount.toFixed(MONEY_SCALE),
            description: `TDS ${input.tdsSection ?? ""} - ${seq.documentNumber}`.trim(),
          });
        }

        const paymentId = crypto.randomUUID();
        const journal = await postJournalEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: input.companyId,
          branchId: input.branchId,
          entryDate: input.paymentDate,
          sourceDocType: "PAYMENT_MADE",
          sourceDocId: paymentId,
          narration: `Payment Made ${seq.documentNumber}`,
          createdByUserId: ctx.user.id,
          lines: journalLinesInput,
        });

        const [payment] = await tx
          .insert(payments)
          .values({
            id: paymentId,
            organizationId: ctx.organizationId,
            companyId: input.companyId,
            branchId: input.branchId,
            partyId: input.vendorId,
            paymentDirection: "PAYMENT",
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

        for (const bill of lockedBills) {
          await tx.insert(paymentAllocations).values({
            organizationId: ctx.organizationId,
            paymentId: payment!.id,
            targetDocType: "PURCHASE_BILL",
            targetDocId: bill.id,
            allocatedAmount: bill.amount.toFixed(MONEY_SCALE),
          });

          const nextPaid = bill.paidAmount.plus(bill.amount);
          const nextBalance = bill.balanceDue.minus(bill.amount);
          const nextStatus = nextBalance.isZero() ? "PAID" : "PARTIALLY_PAID";

          await tx
            .update(purchaseBills)
            .set({
              paidAmount: nextPaid.toFixed(MONEY_SCALE),
              balanceDue: nextBalance.toFixed(MONEY_SCALE),
              paymentStatus: nextStatus,
              updatedAt: sql`NOW()`,
            })
            .where(
              and(
                eq(purchaseBills.organizationId, ctx.organizationId),
                eq(purchaseBills.id, bill.id),
              ),
            );
        }

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "payment_made.recorded",
          entityType: "payment",
          entityId: payment!.id,
          requestId,
          metadata: {
            paymentNumber: seq.documentNumber,
            netAmount: payment!.netAmount,
            tdsAmount: payment!.tdsAmount,
            grossAmount: payment!.grossAmount,
            overrideTdsGuard: input.overrideTdsGuard,
          },
        });

        return {
          resourceId: payment!.id,
          result: {
            paymentId: payment!.id,
            paymentNumber: payment!.paymentNumber,
            journalEntryId: journal.journalEntryId,
            netAmount: payment!.netAmount,
            tdsAmount: payment!.tdsAmount,
            grossAmount: payment!.grossAmount,
          },
        };
      },
    }),
  );
}
