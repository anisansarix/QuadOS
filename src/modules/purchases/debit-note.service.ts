import Decimal from "decimal.js";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { calculateDocumentTaxes, type RoundingMode, type TaxType } from "@/lib/gst";
import { MONEY_SCALE, toDecimal } from "@/lib/money";
import { getIndianFinancialYearLabel } from "@/lib/time";
import { assertWarehousesInCompany } from "@/modules/purchases/document-calc";
import type {
  ApplyDebitNoteInput,
  CreateDebitNoteInput,
  ListPurchasesQuery,
  RefundDebitNoteInput,
} from "@/modules/purchases/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  debitNoteApplications,
  debitNoteLines,
  debitNotes,
  glAccounts,
  parties,
  purchaseBillLines,
  purchaseBills,
  warehouses,
} from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";
import { withIdempotency } from "@/server/finance/idempotency";
import { recordStockMovement } from "@/server/finance/inventory";
import {
  postJournalEntry,
  resolveSystemGlAccounts,
  type JournalLineInput,
} from "@/server/finance/ledger";
import { assertPostingDateAllowed } from "@/server/finance/period-lock";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

async function loadPostedDebitStats(
  tx: TenantTransaction,
  organizationId: string,
  purchaseBillId: string,
) {
  const postedNotes = await tx
    .select({
      id: debitNotes.id,
      grandTotal: debitNotes.grandTotal,
    })
    .from(debitNotes)
    .where(
      and(
        eq(debitNotes.organizationId, organizationId),
        eq(debitNotes.purchaseBillId, purchaseBillId),
        eq(debitNotes.status, "POSTED"),
      ),
    );

  const debitedGrandTotal = postedNotes.reduce(
    (sum, n) => sum.plus(toDecimal(n.grandTotal)),
    new Decimal(0),
  );
  const debitedQtyByLine = new Map<string, Decimal>();
  const debitedTaxableByLine = new Map<string, Decimal>();

  if (postedNotes.length > 0) {
    const postedLines = await tx
      .select({
        purchaseBillLineId: debitNoteLines.purchaseBillLineId,
        quantity: debitNoteLines.quantity,
        taxableAmount: debitNoteLines.taxableAmount,
      })
      .from(debitNoteLines)
      .where(
        and(
          eq(debitNoteLines.organizationId, organizationId),
          inArray(
            debitNoteLines.debitNoteId,
            postedNotes.map((n) => n.id),
          ),
        ),
      );

    for (const pl of postedLines) {
      if (!pl.purchaseBillLineId) continue;
      debitedQtyByLine.set(
        pl.purchaseBillLineId,
        (debitedQtyByLine.get(pl.purchaseBillLineId) ?? new Decimal(0)).plus(
          toDecimal(pl.quantity),
        ),
      );
      debitedTaxableByLine.set(
        pl.purchaseBillLineId,
        (debitedTaxableByLine.get(pl.purchaseBillLineId) ?? new Decimal(0)).plus(
          toDecimal(pl.taxableAmount),
        ),
      );
    }
  }

  return { debitedGrandTotal, debitedQtyByLine, debitedTaxableByLine };
}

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

    const [lines, applications, parentRows] = await Promise.all([
      tx
        .select()
        .from(debitNoteLines)
        .where(
          and(
            eq(debitNoteLines.organizationId, ctx.organizationId),
            eq(debitNoteLines.debitNoteId, debitNoteId),
          ),
        )
        .orderBy(asc(debitNoteLines.lineNumber)),
      tx
        .select()
        .from(debitNoteApplications)
        .where(
          and(
            eq(debitNoteApplications.organizationId, ctx.organizationId),
            eq(debitNoteApplications.debitNoteId, debitNoteId),
          ),
        )
        .orderBy(
          desc(debitNoteApplications.applicationDate),
          desc(debitNoteApplications.createdAt),
        ),
      tx
        .select({
          id: purchaseBills.id,
          billNumber: purchaseBills.billNumber,
          billDate: purchaseBills.billDate,
          grandTotal: purchaseBills.grandTotal,
          balanceDue: purchaseBills.balanceDue,
          paymentStatus: purchaseBills.paymentStatus,
        })
        .from(purchaseBills)
        .where(
          and(
            eq(purchaseBills.organizationId, ctx.organizationId),
            eq(purchaseBills.id, note.purchaseBillId),
          ),
        )
        .limit(1),
    ]);
    return { ...note, lines, applications, parentBill: parentRows[0] ?? null };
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
    if (input.debitNoteDate < bill.billDate) {
      throw new ValidationError(
        "Debit note date cannot be earlier than the original purchase bill date",
      );
    }

    const seenLineIds = new Set<string>();
    for (const line of input.lines) {
      if (seenLineIds.has(line.purchaseBillLineId)) {
        throw new ValidationError(
          `Duplicate purchaseBillLineId in debit note: ${line.purchaseBillLineId}`,
        );
      }
      seenLineIds.add(line.purchaseBillLineId);
    }

    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: bill.companyId,
      warehouseIds: [input.warehouseId],
    });

    const originalLines = await tx
      .select()
      .from(purchaseBillLines)
      .where(
        and(
          eq(purchaseBillLines.organizationId, ctx.organizationId),
          eq(purchaseBillLines.purchaseBillId, bill.id),
        ),
      );
    const originalById = new Map(originalLines.map((l) => [l.id, l]));

    const { debitedGrandTotal, debitedQtyByLine, debitedTaxableByLine } =
      await loadPostedDebitStats(tx, ctx.organizationId, bill.id);

    const preparedMeta = input.lines.map((lineInput, index) => {
      const original = originalById.get(lineInput.purchaseBillLineId);
      if (!original) {
        throw new NotFoundError(
          `Purchase bill line not found on bill ${bill.billNumber}: ${lineInput.purchaseBillLineId}`,
        );
      }

      const qty = toDecimal(lineInput.quantity).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
      const originalQty = toDecimal(original.quantity);
      const alreadyQty = debitedQtyByLine.get(original.id) ?? new Decimal(0);
      const remainingQty = originalQty.minus(alreadyQty);
      if (qty.gt(remainingQty)) {
        throw new ConflictError("DEBIT_NOTE_QTY_EXCEEDS_BILL_LINE", {
          purchaseBillLineId: original.id,
          requestedQty: qty.toFixed(MONEY_SCALE),
          remainingQty: remainingQty.toFixed(MONEY_SCALE),
        });
      }

      const originalUnitPrice = toDecimal(original.unitPrice);
      const proportionalDiscount = toDecimal(original.discountAmount)
        .times(qty)
        .dividedBy(originalQty)
        .toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);

      let effectiveUnitPrice: Decimal;
      let effectiveDiscount: Decimal;

      if (input.returnStockItems) {
        if (
          lineInput.unitPrice !== undefined &&
          !toDecimal(lineInput.unitPrice).equals(originalUnitPrice)
        ) {
          throw new ValidationError(
            "Unit price must match the original purchase bill line when returning stock items",
          );
        }
        effectiveUnitPrice = originalUnitPrice;
        effectiveDiscount = proportionalDiscount;
      } else {
        effectiveUnitPrice =
          lineInput.unitPrice !== undefined
            ? toDecimal(lineInput.unitPrice).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP)
            : originalUnitPrice;
        if (effectiveUnitPrice.gt(originalUnitPrice)) {
          throw new ValidationError(
            "Debit note unit price cannot exceed the original purchase bill line unit price",
          );
        }
        effectiveDiscount =
          lineInput.discountAmount !== undefined
            ? toDecimal(lineInput.discountAmount).toDecimalPlaces(
                MONEY_SCALE,
                Decimal.ROUND_HALF_UP,
              )
            : lineInput.unitPrice === undefined
              ? proportionalDiscount
              : new Decimal(0);
      }

      return {
        lineNumber: index + 1,
        purchaseBillLineId: original.id,
        itemId: original.itemId,
        itemType: original.itemType as "GOODS" | "SERVICE",
        trackInventorySnapshot: original.trackInventorySnapshot,
        description: lineInput.description ?? original.description,
        hsnSacCode: original.hsnSacCode,
        unitOfMeasure: original.unitOfMeasure,
        quantity: qty.toFixed(MONEY_SCALE),
        unitPrice: effectiveUnitPrice.toFixed(MONEY_SCALE),
        discountAmount: effectiveDiscount.toFixed(MONEY_SCALE),
        taxRateId: original.taxRateId,
        taxType: original.taxType as TaxType,
        cgstPercent: original.cgstPercent,
        sgstPercent: original.sgstPercent,
        igstPercent: original.igstPercent,
        cessPercent: original.cessPercent,
        itcEligibility: original.itcEligibility,
        originalTaxable: toDecimal(original.taxableAmount),
        alreadyTaxable: debitedTaxableByLine.get(original.id) ?? new Decimal(0),
      };
    });

    const roundingMode = bill.roundingMode as RoundingMode;
    const totals = calculateDocumentTaxes({
      supplierStateCode: bill.vendorStateCode,
      placeOfSupplyStateCode: bill.placeOfSupplyStateCode,
      roundingMode,
      lines: preparedMeta.map((m) => ({
        quantity: m.quantity,
        unitPrice: m.unitPrice,
        discountAmount: m.discountAmount,
        taxType: m.taxType,
        cgstPercent: m.cgstPercent,
        sgstPercent: m.sgstPercent,
        igstPercent: m.igstPercent,
        cessPercent: m.cessPercent,
        hsnSacCode: m.hsnSacCode,
      })),
    });

    for (let i = 0; i < preparedMeta.length; i++) {
      const m = preparedMeta[i]!;
      const calc = totals.lines[i]!;
      const remainingTaxable = m.originalTaxable.minus(m.alreadyTaxable);
      if (toDecimal(calc.taxableAmount).gt(remainingTaxable)) {
        throw new ConflictError("DEBIT_NOTE_VALUE_EXCEEDS_BILL_LINE", {
          purchaseBillLineId: m.purchaseBillLineId,
          requestedTaxable: calc.taxableAmount,
          remainingTaxable: remainingTaxable.toFixed(MONEY_SCALE),
        });
      }
    }

    if (debitedGrandTotal.plus(toDecimal(totals.grandTotal)).gt(toDecimal(bill.grandTotal))) {
      throw new ConflictError("DEBIT_NOTE_EXCEEDS_BILL_TOTAL", {
        billGrandTotal: bill.grandTotal,
        previouslyDebitedTotal: debitedGrandTotal.toFixed(MONEY_SCALE),
        requestedTotal: totals.grandTotal,
      });
    }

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
        vendorName: bill.vendorName,
        vendorGstin: bill.vendorGstin ?? null,
        branchGstin: bill.branchGstin ?? null,
        branchStateCode: bill.branchStateCode,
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
        preparedMeta.map((m, idx) => {
          const calc = totals.lines[idx]!;
          return {
            organizationId: ctx.organizationId,
            debitNoteId: created!.id,
            purchaseBillLineId: m.purchaseBillLineId,
            lineNumber: m.lineNumber,
            itemId: m.itemId,
            itemType: m.itemType,
            trackInventorySnapshot: m.trackInventorySnapshot,
            description: m.description,
            hsnSacCode: calc.hsnSacCode,
            unitOfMeasure: m.unitOfMeasure,
            quantity: m.quantity,
            unitPrice: m.unitPrice,
            discountAmount: calc.discountAmount,
            taxRateId: m.taxRateId,
            taxType: m.taxType,
            cgstPercent: m.cgstPercent,
            sgstPercent: m.sgstPercent,
            igstPercent: m.igstPercent,
            cessPercent: m.cessPercent,
            taxableAmount: calc.taxableAmount,
            cgstAmount: calc.cgstAmount,
            sgstAmount: calc.sgstAmount,
            igstAmount: calc.igstAmount,
            cessAmount: calc.cessAmount,
            lineTotal: calc.lineTotal,
            itcEligibility: m.itcEligibility,
          };
        }),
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
        if (note.debitNoteDate < bill.billDate) {
          throw new ValidationError(
            "Debit note date cannot be earlier than the original purchase bill date",
          );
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

        const billLineRows = await tx
          .select()
          .from(purchaseBillLines)
          .where(
            and(
              eq(purchaseBillLines.organizationId, ctx.organizationId),
              eq(purchaseBillLines.purchaseBillId, bill.id),
            ),
          );
        const billLineById = new Map(billLineRows.map((r) => [r.id, r]));

        const { debitedGrandTotal, debitedQtyByLine, debitedTaxableByLine } =
          await loadPostedDebitStats(tx, ctx.organizationId, bill.id);

        for (const line of lines) {
          if (!line.purchaseBillLineId) {
            throw new ConflictError(
              "Debit note line is missing required link to original purchase bill line",
            );
          }
          const orig = billLineById.get(line.purchaseBillLineId);
          if (!orig) {
            throw new ConflictError("Linked purchase bill line no longer exists on parent bill");
          }
          const nextQty = (debitedQtyByLine.get(orig.id) ?? new Decimal(0)).plus(
            toDecimal(line.quantity),
          );
          if (nextQty.gt(toDecimal(orig.quantity))) {
            throw new ConflictError("DEBIT_NOTE_QTY_EXCEEDS_BILL_LINE", {
              purchaseBillLineId: orig.id,
              originalQty: orig.quantity,
              cumulativeQty: nextQty.toFixed(MONEY_SCALE),
            });
          }
          const nextTaxable = (debitedTaxableByLine.get(orig.id) ?? new Decimal(0)).plus(
            toDecimal(line.taxableAmount),
          );
          if (nextTaxable.gt(toDecimal(orig.taxableAmount))) {
            throw new ConflictError("DEBIT_NOTE_VALUE_EXCEEDS_BILL_LINE", {
              purchaseBillLineId: orig.id,
              originalTaxable: orig.taxableAmount,
              cumulativeTaxable: nextTaxable.toFixed(MONEY_SCALE),
            });
          }
        }

        const noteGrand = toDecimal(note.grandTotal);
        if (debitedGrandTotal.plus(noteGrand).gt(toDecimal(bill.grandTotal))) {
          throw new ConflictError("DEBIT_NOTE_EXCEEDS_BILL_TOTAL", {
            billGrandTotal: bill.grandTotal,
            previouslyDebitedTotal: debitedGrandTotal.toFixed(MONEY_SCALE),
            requestedTotal: note.grandTotal,
          });
        }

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
        let expenseCredit = new Decimal(0);
        let eligibleCgstRev = new Decimal(0);
        let eligibleSgstRev = new Decimal(0);
        let eligibleIgstRev = new Decimal(0);
        let eligibleCessRev = new Decimal(0);

        for (const line of lines) {
          const taxable = toDecimal(line.taxableAmount);
          const isIneligible = line.itcEligibility === "INELIGIBLE";
          const lineCgst = toDecimal(line.cgstAmount);
          const lineSgst = toDecimal(line.sgstAmount);
          const lineIgst = toDecimal(line.igstAmount);
          const lineCess = toDecimal(line.cessAmount);
          const lineTaxSum = lineCgst.plus(lineSgst).plus(lineIgst).plus(lineCess);

          if (isIneligible) {
            expenseCredit = expenseCredit.plus(lineTaxSum);
          } else {
            eligibleCgstRev = eligibleCgstRev.plus(lineCgst);
            eligibleSgstRev = eligibleSgstRev.plus(lineSgst);
            eligibleIgstRev = eligibleIgstRev.plus(lineIgst);
            eligibleCessRev = eligibleCessRev.plus(lineCess);
          }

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
            expenseCredit = expenseCredit.plus(taxable);
          }
        }

        const requiredRoles = ["AP"];
        if (inventoryCredit.gt(0)) requiredRoles.push("INVENTORY");
        if (!expenseCredit.isZero()) requiredRoles.push("PURCHASE_EXPENSE");
        if (eligibleCgstRev.gt(0)) requiredRoles.push("CGST_INPUT");
        if (eligibleSgstRev.gt(0)) requiredRoles.push("SGST_INPUT");
        if (eligibleIgstRev.gt(0)) requiredRoles.push("IGST_INPUT");
        if (eligibleCessRev.gt(0)) requiredRoles.push("CESS_INPUT");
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
        if (eligibleCgstRev.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CGST_INPUT")!,
            credit: eligibleCgstRev.toFixed(MONEY_SCALE),
            description: `Input CGST reversal - ${seq.documentNumber}`,
          });
        }
        if (eligibleSgstRev.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SGST_INPUT")!,
            credit: eligibleSgstRev.toFixed(MONEY_SCALE),
            description: `Input SGST reversal - ${seq.documentNumber}`,
          });
        }
        if (eligibleIgstRev.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("IGST_INPUT")!,
            credit: eligibleIgstRev.toFixed(MONEY_SCALE),
            description: `Input IGST reversal - ${seq.documentNumber}`,
          });
        }
        if (eligibleCessRev.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CESS_INPUT")!,
            credit: eligibleCessRev.toFixed(MONEY_SCALE),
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

        // B3: Apply up to parent bill balanceDue; remainder becomes vendor credit balance
        const currentBalance = toDecimal(bill.balanceDue);
        const appliedAmount = Decimal.min(noteGrand, currentBalance);
        const availableCreditAmount = noteGrand.minus(appliedAmount);
        const nextDebited = toDecimal(bill.debitedAmount).plus(appliedAmount);
        const nextBalance = currentBalance.minus(appliedAmount);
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

        let snapVendorName = note.vendorName ?? bill.vendorName;
        let snapVendorGstin = note.vendorName !== null ? note.vendorGstin : bill.vendorGstin;
        let snapBranchGstin = note.branchGstin ?? bill.branchGstin;
        let snapBranchStateCode = note.branchStateCode ?? bill.branchStateCode;

        if (!snapVendorName || !snapBranchStateCode) {
          const [vend] = await tx
            .select({ name: parties.name, gstin: parties.gstin })
            .from(parties)
            .where(
              and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, note.vendorId)),
            )
            .limit(1);
          const [br] = await tx
            .select({ gstin: branches.gstin, stateCode: branches.stateCode })
            .from(branches)
            .where(
              and(eq(branches.organizationId, ctx.organizationId), eq(branches.id, note.branchId)),
            )
            .limit(1);
          snapVendorName = snapVendorName ?? vend?.name ?? "";
          snapVendorGstin = snapVendorGstin ?? vend?.gstin ?? null;
          snapBranchGstin = snapBranchGstin ?? br?.gstin ?? null;
          snapBranchStateCode = snapBranchStateCode ?? br?.stateCode ?? null;
        }

        const [posted] = await tx
          .update(debitNotes)
          .set({
            debitNoteNumber: seq.documentNumber,
            financialYear: seq.financialYear,
            status: "POSTED",
            appliedAmount: appliedAmount.toFixed(MONEY_SCALE),
            availableCreditAmount: availableCreditAmount.toFixed(MONEY_SCALE),
            vendorName: snapVendorName,
            vendorGstin: snapVendorGstin,
            branchGstin: snapBranchGstin,
            branchStateCode: snapBranchStateCode,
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
            appliedAmount: appliedAmount.toFixed(MONEY_SCALE),
            availableCreditAmount: availableCreditAmount.toFixed(MONEY_SCALE),
          },
        });

        return {
          resourceId: note.id,
          result: {
            debitNoteId: posted!.id,
            debitNoteNumber: posted!.debitNoteNumber!,
            journalEntryId: journal.journalEntryId,
            grandTotal: posted!.grandTotal,
            appliedAmount: appliedAmount.toFixed(MONEY_SCALE),
            availableCreditAmount: availableCreditAmount.toFixed(MONEY_SCALE),
            returnStockItems: posted!.returnStockItems,
            billBalanceDue: nextBalance.toFixed(MONEY_SCALE),
          },
        };
      },
    }),
  );
}

export async function applyDebitNoteToBill(
  ctx: TenantContext,
  debitNoteId: string,
  input: ApplyDebitNoteInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "purchase:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "debit_note.apply",
      idempotencyKey,
      payload: { debitNoteId, ...input },
      responseStatus: 200,
      execute: async () => {
        const amount = toDecimal(input.amount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
        if (amount.lte(0)) {
          throw new ValidationError("Application amount must be greater than zero");
        }

        const [note] = await tx
          .select()
          .from(debitNotes)
          .where(
            and(eq(debitNotes.organizationId, ctx.organizationId), eq(debitNotes.id, debitNoteId)),
          )
          .for("update")
          .limit(1);
        if (!note) throw new NotFoundError("Debit note not found");
        if (note.status !== "POSTED") {
          throw new ConflictError("Only POSTED debit notes can be applied to bills");
        }

        const available = toDecimal(note.availableCreditAmount);
        if (amount.gt(available)) {
          throw new ConflictError(
            `Application amount (${amount.toFixed(MONEY_SCALE)}) exceeds available vendor credit (${available.toFixed(MONEY_SCALE)})`,
          );
        }

        const [targetBill] = await tx
          .select()
          .from(purchaseBills)
          .where(
            and(
              eq(purchaseBills.organizationId, ctx.organizationId),
              eq(purchaseBills.id, input.targetPurchaseBillId),
            ),
          )
          .for("update")
          .limit(1);
        if (!targetBill) throw new NotFoundError("Target purchase bill not found");
        if (targetBill.status !== "POSTED") {
          throw new ConflictError("Target purchase bill must be POSTED");
        }
        if (targetBill.companyId !== note.companyId || targetBill.vendorId !== note.vendorId) {
          throw new ValidationError(
            "Target bill must belong to the same company and vendor as the debit note",
          );
        }
        if (input.applicationDate < note.debitNoteDate) {
          throw new ValidationError("Application date cannot be earlier than the debit note date");
        }
        if (input.applicationDate < targetBill.billDate) {
          throw new ValidationError("Application date cannot be earlier than the target bill date");
        }

        await assertPostingDateAllowed(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          documentDate: input.applicationDate,
        });

        const targetBalance = toDecimal(targetBill.balanceDue);
        if (amount.gt(targetBalance)) {
          throw new ConflictError(
            `Application amount (${amount.toFixed(MONEY_SCALE)}) exceeds target bill balance due (${targetBalance.toFixed(MONEY_SCALE)})`,
          );
        }

        const nextApplied = toDecimal(note.appliedAmount).plus(amount);
        const nextAvailable = available.minus(amount);
        const nextBillDebited = toDecimal(targetBill.debitedAmount).plus(amount);
        const nextBillBalance = targetBalance.minus(amount);
        const nextPaymentStatus = nextBillBalance.isZero()
          ? "PAID"
          : nextBillDebited.gt(0) || toDecimal(targetBill.paidAmount).gt(0)
            ? "PARTIALLY_PAID"
            : "UNPAID";

        await tx
          .update(debitNotes)
          .set({
            appliedAmount: nextApplied.toFixed(MONEY_SCALE),
            availableCreditAmount: nextAvailable.toFixed(MONEY_SCALE),
            updatedAt: sql`NOW()`,
          })
          .where(
            and(eq(debitNotes.organizationId, ctx.organizationId), eq(debitNotes.id, note.id)),
          );

        await tx
          .update(purchaseBills)
          .set({
            debitedAmount: nextBillDebited.toFixed(MONEY_SCALE),
            balanceDue: nextBillBalance.toFixed(MONEY_SCALE),
            paymentStatus: nextPaymentStatus,
            updatedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(purchaseBills.organizationId, ctx.organizationId),
              eq(purchaseBills.id, targetBill.id),
            ),
          );

        const [app] = await tx
          .insert(debitNoteApplications)
          .values({
            organizationId: ctx.organizationId,
            companyId: note.companyId,
            branchId: targetBill.branchId,
            debitNoteId: note.id,
            applicationType: "BILL_OFFSET",
            targetPurchaseBillId: targetBill.id,
            applicationDate: input.applicationDate,
            amount: amount.toFixed(MONEY_SCALE),
            notes: input.notes ?? null,
            createdByUserId: ctx.user.id,
          })
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "debit_note.applied",
          entityType: "debit_note",
          entityId: note.id,
          requestId,
          metadata: {
            applicationId: app!.id,
            targetPurchaseBillId: targetBill.id,
            amount: amount.toFixed(MONEY_SCALE),
            availableCreditRemaining: nextAvailable.toFixed(MONEY_SCALE),
          },
        });

        return {
          resourceId: app!.id,
          result: {
            applicationId: app!.id,
            debitNoteId: note.id,
            targetPurchaseBillId: targetBill.id,
            amount: amount.toFixed(MONEY_SCALE),
            appliedAmount: nextApplied.toFixed(MONEY_SCALE),
            availableCreditAmount: nextAvailable.toFixed(MONEY_SCALE),
            targetBillBalanceDue: nextBillBalance.toFixed(MONEY_SCALE),
          },
        };
      },
    }),
  );
}

export async function refundDebitNote(
  ctx: TenantContext,
  debitNoteId: string,
  input: RefundDebitNoteInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "purchase:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "debit_note.refund",
      idempotencyKey,
      payload: { debitNoteId, ...input },
      responseStatus: 200,
      execute: async () => {
        const amount = toDecimal(input.amount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
        if (amount.lte(0)) {
          throw new ValidationError("Refund amount must be greater than zero");
        }

        const [note] = await tx
          .select()
          .from(debitNotes)
          .where(
            and(eq(debitNotes.organizationId, ctx.organizationId), eq(debitNotes.id, debitNoteId)),
          )
          .for("update")
          .limit(1);
        if (!note) throw new NotFoundError("Debit note not found");
        if (note.status !== "POSTED") {
          throw new ConflictError("Only POSTED debit notes can be refunded");
        }
        if (input.refundDate < note.debitNoteDate) {
          throw new ValidationError("Refund date cannot be earlier than the debit note date");
        }

        const available = toDecimal(note.availableCreditAmount);
        if (amount.gt(available)) {
          throw new ConflictError(
            `Refund amount (${amount.toFixed(MONEY_SCALE)}) exceeds available vendor credit (${available.toFixed(MONEY_SCALE)})`,
          );
        }

        const targetBranchId = input.branchId ?? note.branchId;
        const [branch] = await tx
          .select({ id: branches.id })
          .from(branches)
          .where(
            and(
              eq(branches.organizationId, ctx.organizationId),
              eq(branches.companyId, note.companyId),
              eq(branches.id, targetBranchId),
            ),
          )
          .limit(1);
        if (!branch) throw new NotFoundError("Branch not found in company");

        const requiredRoles = ["AP"];
        if (!input.refundAccountId) {
          requiredRoles.push(input.paymentMode === "CASH" ? "CASH" : "BANK");
        }
        const glMap = await resolveSystemGlAccounts(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          roles: requiredRoles,
        });

        let refundAccountId = input.refundAccountId;
        if (refundAccountId) {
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
                eq(glAccounts.companyId, note.companyId),
                eq(glAccounts.id, refundAccountId),
              ),
            )
            .limit(1);
          if (!acct) throw new NotFoundError("Refund GL account not found in company");
          if (!acct.isActive || !acct.isPaymentAccount || acct.accountType !== "ASSET") {
            throw new ValidationError(
              "Refund account must be an active Cash or Bank payment account",
            );
          }
        } else {
          refundAccountId = glMap.get(input.paymentMode === "CASH" ? "CASH" : "BANK")!;
        }

        const journal = await postJournalEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          branchId: targetBranchId,
          entryDate: input.refundDate,
          sourceDocType: "DEBIT_NOTE",
          sourceDocId: note.id,
          narration: `Vendor refund received for Debit Note ${note.debitNoteNumber}`,
          createdByUserId: ctx.user.id,
          lines: [
            {
              glAccountId: refundAccountId,
              debit: amount.toFixed(MONEY_SCALE),
              description: `Vendor refund received for ${note.debitNoteNumber}`,
            },
            {
              glAccountId: glMap.get("AP")!,
              partyId: note.vendorId,
              credit: amount.toFixed(MONEY_SCALE),
              description: `Vendor refund settlement for ${note.debitNoteNumber}`,
            },
          ],
        });

        const nextAvailable = available.minus(amount);
        await tx
          .update(debitNotes)
          .set({
            availableCreditAmount: nextAvailable.toFixed(MONEY_SCALE),
            updatedAt: sql`NOW()`,
          })
          .where(
            and(eq(debitNotes.organizationId, ctx.organizationId), eq(debitNotes.id, note.id)),
          );

        const [app] = await tx
          .insert(debitNoteApplications)
          .values({
            organizationId: ctx.organizationId,
            companyId: note.companyId,
            branchId: targetBranchId,
            debitNoteId: note.id,
            applicationType: "REFUND",
            refundAccountId,
            paymentMode: input.paymentMode,
            referenceNumber: input.referenceNumber ?? null,
            applicationDate: input.refundDate,
            amount: amount.toFixed(MONEY_SCALE),
            journalEntryId: journal.journalEntryId,
            notes: input.notes ?? null,
            createdByUserId: ctx.user.id,
          })
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "debit_note.refunded",
          entityType: "debit_note",
          entityId: note.id,
          requestId,
          metadata: {
            applicationId: app!.id,
            journalEntryId: journal.journalEntryId,
            amount: amount.toFixed(MONEY_SCALE),
            availableCreditRemaining: nextAvailable.toFixed(MONEY_SCALE),
          },
        });

        return {
          resourceId: app!.id,
          result: {
            applicationId: app!.id,
            debitNoteId: note.id,
            journalEntryId: journal.journalEntryId,
            amount: amount.toFixed(MONEY_SCALE),
            availableCreditAmount: nextAvailable.toFixed(MONEY_SCALE),
          },
        };
      },
    }),
  );
}
