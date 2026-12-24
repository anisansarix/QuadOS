import Decimal from "decimal.js";
import { and, desc, eq, sql } from "drizzle-orm";

import type { RoundingMode } from "@/lib/gst";
import { MONEY_SCALE, toDecimal } from "@/lib/money";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  assertWarehousesInCompany,
  resolveAndCalculatePurchaseLines,
} from "@/modules/purchases/document-calc";
import type { CreateDebitNoteInput, ListPurchasesQuery } from "@/modules/purchases/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  companies,
  debitNoteLines,
  debitNotes,
  purchaseBills,
  warehouses,
} from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import { recordStockMovement } from "@/server/finance/inventory";
import {
  postJournalEntry,
  resolveSystemGlAccounts,
  type JournalLineInput,
} from "@/server/finance/ledger";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError } from "@/server/http/errors";

export async function listDebitNotes(ctx: TenantContext, query: ListPurchasesQuery = {}) {
  authorize(ctx, "purchase:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(debitNotes.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(debitNotes.companyId, query.companyId));
    if (query.vendorId) conditions.push(eq(debitNotes.vendorId, query.vendorId));
    if (query.status) conditions.push(eq(debitNotes.status, query.status));
    return tx
      .select()
      .from(debitNotes)
      .where(and(...conditions))
      .orderBy(desc(debitNotes.debitNoteDate), desc(debitNotes.createdAt));
  });
}

export async function getDebitNoteById(ctx: TenantContext, debitNoteId: string) {
  authorize(ctx, "purchase:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [note] = await tx
      .select()
      .from(debitNotes)
      .where(and(eq(debitNotes.organizationId, ctx.organizationId), eq(debitNotes.id, debitNoteId)))
      .limit(1);
    if (!note) throw new NotFoundError("Debit note not found");

    const lines = await tx
      .select()
      .from(debitNoteLines)
      .where(
        and(
          eq(debitNoteLines.organizationId, ctx.organizationId),
          eq(debitNoteLines.debitNoteId, debitNoteId),
        ),
      );
    return { ...note, lines };
  });
}

export async function createDraftDebitNote(
  ctx: TenantContext,
  input: CreateDebitNoteInput,
  requestId?: string,
) {
  authorize(ctx, "purchase:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [bill] = await tx
      .select()
      .from(purchaseBills)
      .where(
        and(
          eq(purchaseBills.organizationId, ctx.organizationId),
          eq(purchaseBills.id, input.purchaseBillId),
        ),
      )
      .limit(1);

    if (!bill) throw new NotFoundError("Parent purchase bill not found");
    if (bill.status !== "POSTED") {
      throw new ConflictError("Debit notes can only be issued against POSTED purchase bills");
    }

    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: bill.companyId,
      warehouseIds: [input.warehouseId, ...input.lines.map((l) => l.warehouseId)],
    });

    const roundingMode = bill.roundingMode as RoundingMode;
    const { resolvedLines, totals } = await resolveAndCalculatePurchaseLines(tx, {
      organizationId: ctx.organizationId,
      companyId: bill.companyId,
      vendorStateCode: bill.vendorStateCode,
      placeOfSupplyStateCode: bill.placeOfSupplyStateCode,
      roundingMode,
      lines: input.lines,
    });

    const [company] = await tx
      .select({ financialYearStartMonth: companies.financialYearStartMonth })
      .from(companies)
      .where(
        and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, bill.companyId)),
      )
      .limit(1);

    const financialYear = getIndianFinancialYearLabel(
      input.debitNoteDate,
      company?.financialYearStartMonth ?? 4,
    );

    const [created] = await tx
      .insert(debitNotes)
      .values({
        organizationId: ctx.organizationId,
        companyId: bill.companyId,
        branchId: bill.branchId,
        purchaseBillId: bill.id,
        vendorId: bill.vendorId,
        warehouseId: input.warehouseId ?? bill.warehouseId ?? null,
        debitNoteDate: input.debitNoteDate,
        financialYear,
        reason: input.reason,
        status: "DRAFT",
        returnStockItems: input.returnStockItems,
        vendorStateCode: bill.vendorStateCode,
        placeOfSupplyStateCode: bill.placeOfSupplyStateCode,
        supplyType: totals.supplyType,
        roundingMode,
        subtotal: totals.subtotal,
        totalDiscount: totals.totalDiscount,
        totalTaxable: totals.totalTaxable,
        totalCgst: totals.totalCgst,
        totalSgst: totals.totalSgst,
        totalIgst: totals.totalIgst,
        totalCess: totals.totalCess,
        totalTax: totals.totalTax,
        roundOff: totals.roundOff,
        grandTotal: totals.grandTotal,
        hsnSummary: totals.hsnSummary,
      })
      .returning();

    const lines = await tx
      .insert(debitNoteLines)
      .values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          debitNoteId: created!.id,
          lineNumber: l.lineNumber,
          itemId: l.itemId,
          itemType: l.itemType,
          trackInventorySnapshot: l.trackInventorySnapshot,
          description: l.description,
          hsnSacCode: l.hsnSacCode,
          unitOfMeasure: l.unitOfMeasure,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountAmount: l.discountAmount,
          taxRateId: l.taxRateId,
          taxType: l.taxType,
          cgstPercent: l.cgstPercent,
          sgstPercent: l.sgstPercent,
          igstPercent: l.igstPercent,
          cessPercent: l.cessPercent,
          taxableAmount: l.taxableAmount,
          cgstAmount: l.cgstAmount,
          sgstAmount: l.sgstAmount,
          igstAmount: l.igstAmount,
          cessAmount: l.cessAmount,
          lineTotal: l.lineTotal,
        })),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "debit_note.draft_created",
      entityType: "debit_note",
      entityId: created!.id,
      requestId,
      metadata: {
        purchaseBillId: bill.id,
        returnStockItems: input.returnStockItems,
        grandTotal: created!.grandTotal,
      },
    });

    return { ...created!, lines };
  });
}

export async function postDebitNote(
  ctx: TenantContext,
  debitNoteId: string,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "purchase:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "debit_note.post",
      idempotencyKey,
      payload: { debitNoteId },
      responseStatus: 200,
      execute: async () => {
        const [note] = await tx
          .select()
          .from(debitNotes)
          .where(
            and(eq(debitNotes.organizationId, ctx.organizationId), eq(debitNotes.id, debitNoteId)),
          )
          .for("update")
          .limit(1);

        if (!note) throw new NotFoundError("Debit note not found");
        if (note.status === "POSTED") {
          throw new ConflictError("Debit note is already posted");
        }

        const [bill] = await tx
          .select()
          .from(purchaseBills)
          .where(
            and(
              eq(purchaseBills.organizationId, ctx.organizationId),
              eq(purchaseBills.id, note.purchaseBillId),
            ),
          )
          .for("update")
          .limit(1);

        if (!bill || bill.status !== "POSTED") {
          throw new ConflictError("Parent purchase bill must be POSTED");
        }

        const noteGrand = toDecimal(note.grandTotal);
        const currentBalance = toDecimal(bill.balanceDue);
        if (noteGrand.gt(currentBalance)) {
          throw new ConflictError("Debit note amount exceeds purchase bill balance due");
        }

        const [company] = await tx
          .select()
          .from(companies)
          .where(
            and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, note.companyId)),
          )
          .limit(1);
        if (!company) throw new NotFoundError("Company not found");

        const lines = await tx
          .select()
          .from(debitNoteLines)
          .where(
            and(
              eq(debitNoteLines.organizationId, ctx.organizationId),
              eq(debitNoteLines.debitNoteId, note.id),
            ),
          );

        const seq = await allocateDocumentNumber(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          branchId: note.branchId,
          documentType: "DEBIT_NOTE",
          documentDate: note.debitNoteDate,
        });

        let targetWarehouseId = note.warehouseId ?? bill.warehouseId;
        if (!targetWarehouseId && note.returnStockItems && company.moduleFlags?.inventory) {
          const [wh] = await tx
            .select({ id: warehouses.id })
            .from(warehouses)
            .where(
              and(
                eq(warehouses.organizationId, ctx.organizationId),
                eq(warehouses.companyId, note.companyId),
                eq(warehouses.isDefault, true),
              ),
            )
            .limit(1);
          targetWarehouseId = wh?.id ?? null;
        }

        let inventoryCredit = new Decimal(0);
        // Positive = credit PURCHASE_EXPENSE, negative = debit PURCHASE_EXPENSE (valuation variance)
        let expenseCredit = new Decimal(0);

        for (const line of lines) {
          const taxable = toDecimal(line.taxableAmount);

          const shouldReturnStock =
            note.returnStockItems &&
            Boolean(company.moduleFlags?.inventory) &&
            line.itemType === "GOODS" &&
            line.trackInventorySnapshot &&
            Boolean(line.itemId);

          if (shouldReturnStock) {
            if (!targetWarehouseId) {
              throw new ConflictError("Warehouse is required when returnStockItems is enabled");
            }
            const movement = await recordStockMovement(tx, {
              organizationId: ctx.organizationId,
              companyId: note.companyId,
              warehouseId: targetWarehouseId,
              itemId: line.itemId!,
              movementDate: note.debitNoteDate,
              sourceDocType: "DEBIT_NOTE",
              sourceDocId: note.id,
              sourceLineId: line.id,
              qtyDelta: toDecimal(line.quantity).negated().toFixed(MONEY_SCALE),
              allowNegativeStock: false,
              createdByUserId: ctx.user.id,
            });
            const stockOutVal = toDecimal(movement.valueDelta).abs();
            inventoryCredit = inventoryCredit.plus(stockOutVal);
            // Any variance between vendor credit taxable and stock-out avg valuation goes to PURCHASE_EXPENSE
            expenseCredit = expenseCredit.plus(taxable.minus(stockOutVal));

            await tx
              .update(debitNoteLines)
              .set({ returnUnitCost: movement.unitCost })
              .where(
                and(
                  eq(debitNoteLines.organizationId, ctx.organizationId),
                  eq(debitNoteLines.id, line.id),
                ),
              );
          } else {
            // Rate adjustment / service / non-tracked: keep stock_balances reconciled with INVENTORY GL
            expenseCredit = expenseCredit.plus(taxable);
          }
        }

        const requiredRoles = ["AP"];
        if (inventoryCredit.gt(0)) requiredRoles.push("INVENTORY");
        if (!expenseCredit.isZero()) requiredRoles.push("PURCHASE_EXPENSE");
        if (toDecimal(note.totalCgst).gt(0)) requiredRoles.push("CGST_INPUT");
        if (toDecimal(note.totalSgst).gt(0)) requiredRoles.push("SGST_INPUT");
        if (toDecimal(note.totalIgst).gt(0)) requiredRoles.push("IGST_INPUT");
        if (toDecimal(note.totalCess).gt(0)) requiredRoles.push("CESS_INPUT");
        if (!toDecimal(note.roundOff).isZero()) requiredRoles.push("ROUNDING_ADJUSTMENT");

        const glMap = await resolveSystemGlAccounts(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          roles: requiredRoles,
        });

        const journalLinesInput: JournalLineInput[] = [
          {
            glAccountId: glMap.get("AP")!,
            partyId: note.vendorId,
            debit: note.grandTotal,
            description: `Debit Note ${seq.documentNumber}`,
          },
        ];

        if (inventoryCredit.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("INVENTORY")!,
            credit: inventoryCredit.toFixed(MONEY_SCALE),
            description: `Inventory return - ${seq.documentNumber}`,
          });
        }
        if (expenseCredit.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("PURCHASE_EXPENSE")!,
            credit: expenseCredit.toFixed(MONEY_SCALE),
            description: `Purchase / variance credit - ${seq.documentNumber}`,
          });
        } else if (expenseCredit.lt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("PURCHASE_EXPENSE")!,
            debit: expenseCredit.abs().toFixed(MONEY_SCALE),
            description: `Inventory return variance - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(note.totalCgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CGST_INPUT")!,
            credit: note.totalCgst,
            description: `Input CGST reversal - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(note.totalSgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SGST_INPUT")!,
            credit: note.totalSgst,
            description: `Input SGST reversal - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(note.totalIgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("IGST_INPUT")!,
            credit: note.totalIgst,
            description: `Input IGST reversal - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(note.totalCess).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CESS_INPUT")!,
            credit: note.totalCess,
            description: `Input GST Cess reversal - ${seq.documentNumber}`,
          });
        }
        const roundOff = toDecimal(note.roundOff);
        if (roundOff.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("ROUNDING_ADJUSTMENT")!,
            credit: roundOff.toFixed(MONEY_SCALE),
            description: `Round off reversal - ${seq.documentNumber}`,
          });
        } else if (roundOff.lt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("ROUNDING_ADJUSTMENT")!,
            debit: roundOff.abs().toFixed(MONEY_SCALE),
            description: `Round off reversal - ${seq.documentNumber}`,
          });
        }

        const journal = await postJournalEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          branchId: note.branchId,
          entryDate: note.debitNoteDate,
          sourceDocType: "DEBIT_NOTE",
          sourceDocId: note.id,
          narration: `Posted Debit Note ${seq.documentNumber} against ${bill.billNumber}`,
          createdByUserId: ctx.user.id,
          lines: journalLinesInput,
        });

        const nextDebited = toDecimal(bill.debitedAmount).plus(noteGrand);
        const nextBalance = currentBalance.minus(noteGrand);
        const nextPaymentStatus = nextBalance.isZero()
          ? "PAID"
          : nextDebited.gt(0) || toDecimal(bill.paidAmount).gt(0)
            ? "PARTIALLY_PAID"
            : "UNPAID";

        await tx
          .update(purchaseBills)
          .set({
            debitedAmount: nextDebited.toFixed(MONEY_SCALE),
            balanceDue: nextBalance.toFixed(MONEY_SCALE),
            paymentStatus: nextPaymentStatus,
            updatedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(purchaseBills.organizationId, ctx.organizationId),
              eq(purchaseBills.id, bill.id),
            ),
          );

        const [posted] = await tx
          .update(debitNotes)
          .set({
            debitNoteNumber: seq.documentNumber,
            financialYear: seq.financialYear,
            status: "POSTED",
            journalEntryId: journal.journalEntryId,
            postedAt: sql`NOW()`,
            postedByUserId: ctx.user.id,
            updatedAt: sql`NOW()`,
          })
          .where(and(eq(debitNotes.organizationId, ctx.organizationId), eq(debitNotes.id, note.id)))
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "debit_note.posted",
          entityType: "debit_note",
          entityId: note.id,
          requestId,
          metadata: {
            debitNoteNumber: seq.documentNumber,
            purchaseBillId: bill.id,
            returnStockItems: note.returnStockItems,
            grandTotal: posted!.grandTotal,
          },
        });

        return {
          resourceId: note.id,
          result: {
            debitNoteId: posted!.id,
            debitNoteNumber: posted!.debitNoteNumber!,
            journalEntryId: journal.journalEntryId,
            grandTotal: posted!.grandTotal,
            returnStockItems: posted!.returnStockItems,
            billBalanceDue: nextBalance.toFixed(MONEY_SCALE),
          },
        };
      },
    }),
  );
}
