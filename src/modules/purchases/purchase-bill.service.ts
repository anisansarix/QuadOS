import Decimal from "decimal.js";
import { and, asc, desc, eq, gte, ilike, lt, lte, ne, or, sql } from "drizzle-orm";

import type { RoundingMode } from "@/lib/gst";
import { MONEY_SCALE, toDecimal } from "@/lib/money";
import { buildPaginatedResult, decodeCursor, type PaginatedResult } from "@/lib/pagination";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  assertWarehousesInCompany,
  resolveAndCalculatePurchaseLines,
  resolveVendorBranchCompany,
} from "@/modules/purchases/document-calc";
import type {
  CreatePurchaseBillInput,
  ListPurchasesQuery,
  UpdatePurchaseBillInput,
  VoidPurchaseDocumentInput,
} from "@/modules/purchases/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  debitNotes,
  parties,
  purchaseBillLines,
  purchaseBills,
  stockLedgerEntries,
  warehouses,
} from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import { recordStockMovement } from "@/server/finance/inventory";
import {
  postJournalEntry,
  postReversingJournalForEntry,
  resolveSystemGlAccounts,
  type JournalLineInput,
} from "@/server/finance/ledger";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

function assertRegisteredVendorForInputGst(
  vendorGstin: string | null | undefined,
  resolvedLines: Array<{
    taxType: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    cessAmount: string;
    cgstPercent: string;
    sgstPercent: string;
    igstPercent: string;
    cessPercent: string;
  }>,
) {
  const hasGstin = Boolean(vendorGstin && vendorGstin.trim().length > 0);
  if (hasGstin) return;
  const chargesGst = resolvedLines.some((l) => {
    if (l.taxType !== "GST") return false;
    const taxSum = toDecimal(l.cgstAmount).plus(l.sgstAmount).plus(l.igstAmount).plus(l.cessAmount);
    const rateSum = toDecimal(l.cgstPercent)
      .plus(l.sgstPercent)
      .plus(l.igstPercent)
      .plus(l.cessPercent);
    return taxSum.gt(0) || rateSum.gt(0);
  });
  if (chargesGst) {
    throw new ValidationError(
      "UNREGISTERED_VENDOR_ITC_NOT_ALLOWED: Cannot charge or claim Input GST on a purchase bill from an unregistered vendor without a GSTIN. Select an Exempt, Nil-Rated, or Non-GST tax rate instead.",
    );
  }
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export async function listPurchaseBills(ctx: TenantContext, query: ListPurchasesQuery = {}) {
  authorize(ctx, "purchase:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(purchaseBills.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(purchaseBills.companyId, query.companyId));
    if (query.vendorId) conditions.push(eq(purchaseBills.vendorId, query.vendorId));
    if (query.status) conditions.push(eq(purchaseBills.status, query.status));
    return tx
      .select()
      .from(purchaseBills)
      .where(and(...conditions))
      .orderBy(desc(purchaseBills.billDate), desc(purchaseBills.createdAt), desc(purchaseBills.id));
  });
}

export async function listPurchaseBillsPaginated(
  ctx: TenantContext,
  query: ListPurchasesQuery & {
    limit?: number;
    cursor?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
  } = {},
): Promise<PaginatedResult<typeof purchaseBills.$inferSelect>> {
  authorize(ctx, "purchase:read");
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(purchaseBills.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(purchaseBills.companyId, query.companyId));
    if (query.vendorId) conditions.push(eq(purchaseBills.vendorId, query.vendorId));
    if (query.status) conditions.push(eq(purchaseBills.status, query.status));
    if (query.fromDate) conditions.push(gte(purchaseBills.billDate, query.fromDate));
    if (query.toDate) conditions.push(lte(purchaseBills.billDate, query.toDate));
    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(
          ilike(purchaseBills.billNumber, pattern),
          ilike(purchaseBills.vendorBillNumber, pattern),
          ilike(purchaseBills.vendorName, pattern),
        )!,
      );
    }
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c.billDate || !c.createdAt || !c.id) {
        throw new ValidationError("INVALID_CURSOR: Missing bill cursor fields");
      }
      const cCreated = new Date(c.createdAt);
      if (Number.isNaN(cCreated.getTime())) {
        throw new ValidationError("INVALID_CURSOR: Invalid createdAt");
      }
      conditions.push(
        or(
          lt(purchaseBills.billDate, c.billDate),
          and(eq(purchaseBills.billDate, c.billDate), lt(purchaseBills.createdAt, cCreated)),
          and(
            eq(purchaseBills.billDate, c.billDate),
            eq(purchaseBills.createdAt, cCreated),
            lt(purchaseBills.id, c.id),
          ),
        )!,
      );
    }

    const rows = await tx
      .select()
      .from(purchaseBills)
      .where(and(...conditions))
      .orderBy(desc(purchaseBills.billDate), desc(purchaseBills.createdAt), desc(purchaseBills.id))
      .limit(limit + 1);

    return buildPaginatedResult(rows, limit, (last) => ({
      billDate: last.billDate,
      createdAt: last.createdAt.toISOString(),
      id: last.id,
    }));
  });
}

export async function getPurchaseBillById(ctx: TenantContext, billId: string) {
  authorize(ctx, "purchase:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [bill] = await tx
      .select()
      .from(purchaseBills)
      .where(
        and(eq(purchaseBills.organizationId, ctx.organizationId), eq(purchaseBills.id, billId)),
      )
      .limit(1);
    if (!bill) throw new NotFoundError("Purchase bill not found");

    const lines = await tx
      .select()
      .from(purchaseBillLines)
      .where(
        and(
          eq(purchaseBillLines.organizationId, ctx.organizationId),
          eq(purchaseBillLines.purchaseBillId, billId),
        ),
      );
    return { ...bill, lines };
  });
}

export async function createDraftPurchaseBill(
  ctx: TenantContext,
  input: CreatePurchaseBillInput,
  requestId?: string,
  purchaseOrderId?: string | null,
) {
  authorize(ctx, "purchase:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const { company, branch, vendor } = await resolveVendorBranchCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      branchId: input.branchId,
      vendorId: input.vendorId,
    });

    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      warehouseIds: [input.warehouseId, ...input.lines.map((l) => l.warehouseId)],
    });

    const placeOfSupplyStateCode = input.placeOfSupplyStateCode ?? branch.stateCode;
    const roundingMode = company.roundingMode as RoundingMode;
    const { resolvedLines, totals } = await resolveAndCalculatePurchaseLines(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      vendorStateCode: vendor.stateCode,
      placeOfSupplyStateCode,
      documentDate: input.billDate,
      roundingMode,
      lines: input.lines,
    });
    assertRegisteredVendorForInputGst(vendor.gstin, resolvedLines);

    const tdsAmount = toDecimal(input.tdsAmount ?? "0").toDecimalPlaces(
      MONEY_SCALE,
      Decimal.ROUND_HALF_UP,
    );
    const grandTotal = toDecimal(totals.grandTotal);
    if (tdsAmount.gt(grandTotal)) {
      throw new ValidationError("Bill TDS amount cannot exceed grand total");
    }
    const netPayable = grandTotal.minus(tdsAmount);

    const financialYear = getIndianFinancialYearLabel(
      input.billDate,
      company.financialYearStartMonth,
    );
    const dueDate = input.dueDate ?? input.billDate;

    const [created] = await tx
      .insert(purchaseBills)
      .values({
        organizationId: ctx.organizationId,
        companyId: input.companyId,
        branchId: input.branchId,
        warehouseId: input.warehouseId ?? null,
        vendorId: input.vendorId,
        purchaseOrderId: purchaseOrderId ?? null,
        vendorBillNumber: input.vendorBillNumber ?? null,
        vendorBillDate: input.vendorBillDate ?? null,
        billDate: input.billDate,
        dueDate,
        financialYear,
        status: "DRAFT",
        paymentStatus: "UNPAID",
        placeOfSupplyStateCode,
        supplyType: totals.supplyType,
        roundingMode,
        vendorName: vendor.name,
        vendorGstin: vendor.gstin ?? null,
        vendorStateCode: vendor.stateCode,
        branchGstin: branch.gstin ?? null,
        branchStateCode: branch.stateCode,
        vendorBillingAddress: vendor.billingAddress ?? null,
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
        tdsSection: input.tdsSection ?? null,
        tdsAmount: tdsAmount.toFixed(MONEY_SCALE),
        netPayable: netPayable.toFixed(MONEY_SCALE),
        balanceDue: netPayable.toFixed(MONEY_SCALE),
        notes: input.notes ?? null,
        terms: input.terms ?? null,
      })
      .returning();

    const lines = await tx
      .insert(purchaseBillLines)
      .values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          purchaseBillId: created!.id,
          ...l,
        })),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "purchase_bill.draft_created",
      entityType: "purchase_bill",
      entityId: created!.id,
      requestId,
      metadata: {
        grandTotal: created!.grandTotal,
        tdsAmount: created!.tdsAmount,
        netPayable: created!.netPayable,
      },
    });

    return { ...created!, lines };
  });
}

export async function updateDraftPurchaseBill(
  ctx: TenantContext,
  billId: string,
  input: UpdatePurchaseBillInput,
  requestId?: string,
) {
  authorize(ctx, "purchase:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(purchaseBills)
      .where(
        and(eq(purchaseBills.organizationId, ctx.organizationId), eq(purchaseBills.id, billId)),
      )
      .for("update")
      .limit(1);

    if (!existing) throw new NotFoundError("Purchase bill not found");
    if (existing.status === "POSTED") {
      throw new ConflictError("Posted purchase bill is immutable. Issue a Debit Note instead.");
    }

    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: existing.companyId,
      warehouseIds: [input.warehouseId, ...(input.lines?.map((l) => l.warehouseId) ?? [])],
    });

    let totalsUpdate: Partial<typeof purchaseBills.$inferInsert> = {};
    let nextGrandTotal = toDecimal(existing.grandTotal);
    const posChanged =
      input.placeOfSupplyStateCode !== undefined &&
      input.placeOfSupplyStateCode !== existing.placeOfSupplyStateCode;

    if (input.lines || posChanged) {
      const pos = input.placeOfSupplyStateCode ?? existing.placeOfSupplyStateCode;
      const linesToCalculate =
        input.lines ??
        (
          await tx
            .select()
            .from(purchaseBillLines)
            .where(
              and(
                eq(purchaseBillLines.organizationId, ctx.organizationId),
                eq(purchaseBillLines.purchaseBillId, billId),
              ),
            )
            .orderBy(asc(purchaseBillLines.lineNumber))
        ).map((l) => ({
          itemId: l.itemId,
          itemType: l.itemType as "GOODS" | "SERVICE",
          warehouseId: l.warehouseId,
          description: l.description,
          hsnSacCode: l.hsnSacCode,
          unitOfMeasure: l.unitOfMeasure,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountAmount: l.discountAmount,
          taxRateId: l.taxRateId,
          itcEligibility: (l.itcEligibility === "INELIGIBLE" ? "INELIGIBLE" : "ELIGIBLE") as
            "ELIGIBLE" | "INELIGIBLE",
        }));
      const { resolvedLines, totals } = await resolveAndCalculatePurchaseLines(tx, {
        organizationId: ctx.organizationId,
        companyId: existing.companyId,
        vendorStateCode: existing.vendorStateCode,
        placeOfSupplyStateCode: pos,
        documentDate: input.billDate ?? existing.billDate,
        roundingMode: existing.roundingMode as RoundingMode,
        lines: linesToCalculate,
      });
      const [liveVendor] = await tx
        .select({ gstin: parties.gstin })
        .from(parties)
        .where(
          and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, existing.vendorId)),
        )
        .limit(1);
      assertRegisteredVendorForInputGst(liveVendor?.gstin ?? existing.vendorGstin, resolvedLines);

      await tx
        .delete(purchaseBillLines)
        .where(
          and(
            eq(purchaseBillLines.organizationId, ctx.organizationId),
            eq(purchaseBillLines.purchaseBillId, billId),
          ),
        );
      await tx.insert(purchaseBillLines).values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          purchaseBillId: billId,
          ...l,
        })),
      );
      nextGrandTotal = toDecimal(totals.grandTotal);
      totalsUpdate = {
        placeOfSupplyStateCode: pos,
        supplyType: totals.supplyType,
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
      };
    }

    const nextTdsAmount = (
      input.tdsAmount !== undefined ? toDecimal(input.tdsAmount) : toDecimal(existing.tdsAmount)
    ).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
    if (nextTdsAmount.gt(nextGrandTotal)) {
      throw new ValidationError("Bill TDS amount cannot exceed grand total");
    }
    const nextNetPayable = nextGrandTotal.minus(nextTdsAmount);

    let nextFinancialYear: string | undefined;
    if (input.billDate !== undefined) {
      const [company] = await tx
        .select({ financialYearStartMonth: companies.financialYearStartMonth })
        .from(companies)
        .where(
          and(
            eq(companies.organizationId, ctx.organizationId),
            eq(companies.id, existing.companyId),
          ),
        )
        .limit(1);
      nextFinancialYear = getIndianFinancialYearLabel(
        input.billDate,
        company?.financialYearStartMonth ?? 4,
      );
    }

    const [updated] = await tx
      .update(purchaseBills)
      .set({
        ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
        ...(input.vendorBillNumber !== undefined
          ? { vendorBillNumber: input.vendorBillNumber }
          : {}),
        ...(input.vendorBillDate !== undefined ? { vendorBillDate: input.vendorBillDate } : {}),
        ...(input.billDate !== undefined
          ? {
              billDate: input.billDate,
              financialYear: nextFinancialYear,
            }
          : {}),
        ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
        ...(input.tdsSection !== undefined ? { tdsSection: input.tdsSection } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.terms !== undefined ? { terms: input.terms } : {}),
        ...totalsUpdate,
        tdsAmount: nextTdsAmount.toFixed(MONEY_SCALE),
        netPayable: nextNetPayable.toFixed(MONEY_SCALE),
        balanceDue: nextNetPayable.toFixed(MONEY_SCALE),
        updatedAt: new Date(),
      })
      .where(
        and(eq(purchaseBills.organizationId, ctx.organizationId), eq(purchaseBills.id, billId)),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "purchase_bill.draft_updated",
      entityType: "purchase_bill",
      entityId: billId,
      requestId,
      metadata: { changedFields: Object.keys(input) },
    });

    return updated!;
  });
}

export async function postPurchaseBill(
  ctx: TenantContext,
  billId: string,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "purchase:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "purchase_bill.post",
      idempotencyKey,
      payload: { billId },
      responseStatus: 200,
      execute: async () => {
        const [bill] = await tx
          .select()
          .from(purchaseBills)
          .where(
            and(eq(purchaseBills.organizationId, ctx.organizationId), eq(purchaseBills.id, billId)),
          )
          .for("update")
          .limit(1);

        if (!bill) throw new NotFoundError("Purchase bill not found");
        if (bill.status === "POSTED") {
          throw new ConflictError("Purchase bill is already posted");
        }

        if (bill.vendorBillNumber) {
          const [dup] = await tx
            .select({ id: purchaseBills.id })
            .from(purchaseBills)
            .where(
              and(
                eq(purchaseBills.organizationId, ctx.organizationId),
                eq(purchaseBills.companyId, bill.companyId),
                eq(purchaseBills.vendorId, bill.vendorId),
                eq(purchaseBills.vendorBillNumber, bill.vendorBillNumber),
                eq(purchaseBills.status, "POSTED"),
                ne(purchaseBills.id, bill.id),
              ),
            )
            .limit(1);
          if (dup) {
            throw new ConflictError("DUPLICATE_VENDOR_BILL_NUMBER", {
              vendorBillNumber: bill.vendorBillNumber,
            });
          }
        }

        const [company] = await tx
          .select()
          .from(companies)
          .where(
            and(eq(companies.organizationId, ctx.organizationId), eq(companies.id, bill.companyId)),
          )
          .limit(1);
        if (!company) throw new NotFoundError("Company not found");

        const [branch] = await tx
          .select()
          .from(branches)
          .where(
            and(eq(branches.organizationId, ctx.organizationId), eq(branches.id, bill.branchId)),
          )
          .limit(1);
        if (!branch) throw new NotFoundError("Branch not found");

        const lines = await tx
          .select()
          .from(purchaseBillLines)
          .where(
            and(
              eq(purchaseBillLines.organizationId, ctx.organizationId),
              eq(purchaseBillLines.purchaseBillId, billId),
            ),
          );

        if (lines.length === 0) {
          throw new ConflictError("Cannot post a purchase bill with no line items");
        }

        // Check live vendor GSTIN at post time
        const [liveVendor] = await tx
          .select({ name: parties.name, gstin: parties.gstin, stateCode: parties.stateCode })
          .from(parties)
          .where(and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, bill.vendorId)))
          .limit(1);

        // Re-validate and recalculate Input GST & totals server-side
        const { resolvedLines, totals } = await resolveAndCalculatePurchaseLines(tx, {
          organizationId: ctx.organizationId,
          companyId: bill.companyId,
          vendorStateCode: bill.vendorStateCode,
          placeOfSupplyStateCode: bill.placeOfSupplyStateCode,
          documentDate: bill.billDate,
          roundingMode: bill.roundingMode as RoundingMode,
          lines: lines.map((l) => ({
            itemId: l.itemId,
            itemType: l.itemType as "GOODS" | "SERVICE",
            warehouseId: l.warehouseId,
            description: l.description,
            hsnSacCode: l.hsnSacCode,
            unitOfMeasure: l.unitOfMeasure,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            discountAmount: l.discountAmount,
            taxRateId: l.taxRateId,
            itcEligibility: (l.itcEligibility === "INELIGIBLE" ? "INELIGIBLE" : "ELIGIBLE") as
              "ELIGIBLE" | "INELIGIBLE",
          })),
        });
        assertRegisteredVendorForInputGst(liveVendor?.gstin, resolvedLines);

        const grandTotal = toDecimal(totals.grandTotal);
        const tdsAmount = toDecimal(bill.tdsAmount).toDecimalPlaces(
          MONEY_SCALE,
          Decimal.ROUND_HALF_UP,
        );
        if (tdsAmount.gt(grandTotal)) {
          throw new ValidationError("Bill TDS amount cannot exceed grand total");
        }
        const netPayable = grandTotal.minus(tdsAmount);

        const seq = await allocateDocumentNumber(tx, {
          organizationId: ctx.organizationId,
          companyId: bill.companyId,
          branchId: bill.branchId,
          documentType: "PURCHASE_BILL",
          documentDate: bill.billDate,
          customPrefix: "PB",
        });

        let defaultWarehouseId = bill.warehouseId;
        if (!defaultWarehouseId && company.moduleFlags?.inventory) {
          const [wh] = await tx
            .select({ id: warehouses.id })
            .from(warehouses)
            .where(
              and(
                eq(warehouses.organizationId, ctx.organizationId),
                eq(warehouses.companyId, bill.companyId),
                eq(warehouses.isDefault, true),
              ),
            )
            .limit(1);
          defaultWarehouseId = wh?.id ?? null;
        }

        let inventoryTotal = new Decimal(0);
        let expenseTotal = new Decimal(0);
        let eligibleCgst = new Decimal(0);
        let eligibleSgst = new Decimal(0);
        let eligibleIgst = new Decimal(0);
        let eligibleCess = new Decimal(0);

        for (let i = 0; i < lines.length; i++) {
          const existingLine = lines[i]!;
          const calcLine = resolvedLines[i]!;
          const taxable = toDecimal(calcLine.taxableAmount);
          const isIneligible = calcLine.itcEligibility === "INELIGIBLE";
          const lineCgst = toDecimal(calcLine.cgstAmount);
          const lineSgst = toDecimal(calcLine.sgstAmount);
          const lineIgst = toDecimal(calcLine.igstAmount);
          const lineCess = toDecimal(calcLine.cessAmount);
          const lineTaxSum = lineCgst.plus(lineSgst).plus(lineIgst).plus(lineCess);

          if (!isIneligible) {
            eligibleCgst = eligibleCgst.plus(lineCgst);
            eligibleSgst = eligibleSgst.plus(lineSgst);
            eligibleIgst = eligibleIgst.plus(lineIgst);
            eligibleCess = eligibleCess.plus(lineCess);
          }

          // Section 17(5) blocked credit is capitalized into inventory landed cost (goods)
          // or expensed directly into PURCHASE_EXPENSE (services / non-tracked goods).
          const lineCostBase = isIneligible ? taxable.plus(lineTaxSum) : taxable;

          const isTrackedInventory =
            Boolean(company.moduleFlags?.inventory) &&
            calcLine.itemType === "GOODS" &&
            calcLine.trackInventorySnapshot &&
            Boolean(calcLine.itemId);

          if (isTrackedInventory) {
            const targetWhId = existingLine.warehouseId ?? defaultWarehouseId;
            if (!targetWhId) {
              throw new ConflictError("No warehouse configured for inventory-tracked line item");
            }
            const qty = toDecimal(calcLine.quantity);
            const effectiveUnitCost = lineCostBase
              .dividedBy(qty)
              .toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);

            const movement = await recordStockMovement(tx, {
              organizationId: ctx.organizationId,
              companyId: bill.companyId,
              warehouseId: targetWhId,
              itemId: calcLine.itemId!,
              movementDate: bill.billDate,
              sourceDocType: "PURCHASE_BILL",
              sourceDocId: bill.id,
              sourceLineId: existingLine.id,
              qtyDelta: qty.toFixed(MONEY_SCALE),
              unitCost: effectiveUnitCost.toFixed(MONEY_SCALE),
              createdByUserId: ctx.user.id,
            });
            const actualValueIn = toDecimal(movement.valueDelta);
            inventoryTotal = inventoryTotal.plus(actualValueIn);

            // Any sub-paisa rounding difference between lineCostBase & qty*effectiveUnitCost goes to PURCHASE_EXPENSE
            const diff = lineCostBase.minus(actualValueIn);
            if (!diff.isZero()) {
              expenseTotal = expenseTotal.plus(diff);
            }

            await tx
              .update(purchaseBillLines)
              .set({
                landedUnitCost: movement.unitCost,
                itcEligibility: calcLine.itcEligibility,
                taxableAmount: calcLine.taxableAmount,
                cgstAmount: calcLine.cgstAmount,
                sgstAmount: calcLine.sgstAmount,
                igstAmount: calcLine.igstAmount,
                cessAmount: calcLine.cessAmount,
                lineTotal: calcLine.lineTotal,
              })
              .where(
                and(
                  eq(purchaseBillLines.organizationId, ctx.organizationId),
                  eq(purchaseBillLines.id, existingLine.id),
                ),
              );
          } else {
            expenseTotal = expenseTotal.plus(lineCostBase);
            await tx
              .update(purchaseBillLines)
              .set({
                itcEligibility: calcLine.itcEligibility,
                taxableAmount: calcLine.taxableAmount,
                cgstAmount: calcLine.cgstAmount,
                sgstAmount: calcLine.sgstAmount,
                igstAmount: calcLine.igstAmount,
                cessAmount: calcLine.cessAmount,
                lineTotal: calcLine.lineTotal,
              })
              .where(
                and(
                  eq(purchaseBillLines.organizationId, ctx.organizationId),
                  eq(purchaseBillLines.id, existingLine.id),
                ),
              );
          }
        }

        const requiredRoles: string[] = [];
        if (inventoryTotal.gt(0)) requiredRoles.push("INVENTORY");
        if (!expenseTotal.isZero()) requiredRoles.push("PURCHASE_EXPENSE");
        if (eligibleCgst.gt(0)) requiredRoles.push("CGST_INPUT");
        if (eligibleSgst.gt(0)) requiredRoles.push("SGST_INPUT");
        if (eligibleIgst.gt(0)) requiredRoles.push("IGST_INPUT");
        if (eligibleCess.gt(0)) requiredRoles.push("CESS_INPUT");
        if (!toDecimal(totals.roundOff).isZero()) requiredRoles.push("ROUNDING_ADJUSTMENT");
        if (tdsAmount.gt(0)) requiredRoles.push("TDS_PAYABLE");
        if (netPayable.gt(0)) requiredRoles.push("AP");

        const glMap = await resolveSystemGlAccounts(tx, {
          organizationId: ctx.organizationId,
          companyId: bill.companyId,
          roles: requiredRoles,
        });

        const journalLinesInput: JournalLineInput[] = [];
        if (inventoryTotal.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("INVENTORY")!,
            debit: inventoryTotal.toFixed(MONEY_SCALE),
            description: `Inventory stock-in - ${seq.documentNumber}`,
          });
        }
        if (expenseTotal.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("PURCHASE_EXPENSE")!,
            debit: expenseTotal.toFixed(MONEY_SCALE),
            description: `Purchase / service expense - ${seq.documentNumber}`,
          });
        } else if (expenseTotal.lt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("PURCHASE_EXPENSE")!,
            credit: expenseTotal.abs().toFixed(MONEY_SCALE),
            description: `Cost rounding adj - ${seq.documentNumber}`,
          });
        }
        if (eligibleCgst.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CGST_INPUT")!,
            debit: eligibleCgst.toFixed(MONEY_SCALE),
            description: `Input CGST - ${seq.documentNumber}`,
          });
        }
        if (eligibleSgst.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SGST_INPUT")!,
            debit: eligibleSgst.toFixed(MONEY_SCALE),
            description: `Input SGST - ${seq.documentNumber}`,
          });
        }
        if (eligibleIgst.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("IGST_INPUT")!,
            debit: eligibleIgst.toFixed(MONEY_SCALE),
            description: `Input IGST - ${seq.documentNumber}`,
          });
        }
        if (eligibleCess.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CESS_INPUT")!,
            debit: eligibleCess.toFixed(MONEY_SCALE),
            description: `Input GST Cess - ${seq.documentNumber}`,
          });
        }
        const roundOff = toDecimal(totals.roundOff);
        if (roundOff.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("ROUNDING_ADJUSTMENT")!,
            debit: roundOff.toFixed(MONEY_SCALE),
            description: `Round off - ${seq.documentNumber}`,
          });
        } else if (roundOff.lt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("ROUNDING_ADJUSTMENT")!,
            credit: roundOff.abs().toFixed(MONEY_SCALE),
            description: `Round off - ${seq.documentNumber}`,
          });
        }
        if (tdsAmount.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("TDS_PAYABLE")!,
            partyId: bill.vendorId,
            credit: tdsAmount.toFixed(MONEY_SCALE),
            description: `TDS ${bill.tdsSection ?? ""} - ${seq.documentNumber}`.trim(),
          });
        }
        if (netPayable.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("AP")!,
            partyId: bill.vendorId,
            credit: netPayable.toFixed(MONEY_SCALE),
            description: `Bill ${seq.documentNumber}`,
          });
        }

        const journal = await postJournalEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: bill.companyId,
          branchId: bill.branchId,
          entryDate: bill.billDate,
          sourceDocType: "PURCHASE_BILL",
          sourceDocId: bill.id,
          narration: `Posted Purchase Bill ${seq.documentNumber}`,
          createdByUserId: ctx.user.id,
          lines: journalLinesInput,
        });

        try {
          const [posted] = await tx
            .update(purchaseBills)
            .set({
              billNumber: seq.documentNumber,
              financialYear: seq.financialYear,
              status: "POSTED",
              paymentStatus: netPayable.isZero() ? "PAID" : "UNPAID",
              branchGstin: branch.gstin ?? null,
              branchStateCode: branch.stateCode,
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
              netPayable: netPayable.toFixed(MONEY_SCALE),
              balanceDue: netPayable.toFixed(MONEY_SCALE),
              journalEntryId: journal.journalEntryId,
              postedAt: sql`NOW()`,
              postedByUserId: ctx.user.id,
              updatedAt: sql`NOW()`,
            })
            .where(
              and(
                eq(purchaseBills.organizationId, ctx.organizationId),
                eq(purchaseBills.id, bill.id),
              ),
            )
            .returning();

          await recordAuditLog(tx, {
            organizationId: ctx.organizationId,
            actorUserId: ctx.user.id,
            action: "purchase_bill.posted",
            entityType: "purchase_bill",
            entityId: bill.id,
            requestId,
            metadata: {
              billNumber: seq.documentNumber,
              grandTotal: posted!.grandTotal,
              tdsAmount: posted!.tdsAmount,
              netPayable: posted!.netPayable,
              journalEntryId: journal.journalEntryId,
            },
          });

          return {
            resourceId: bill.id,
            result: {
              billId: posted!.id,
              billNumber: posted!.billNumber!,
              journalEntryId: journal.journalEntryId,
              grandTotal: posted!.grandTotal,
              tdsAmount: posted!.tdsAmount,
              netPayable: posted!.netPayable,
              status: posted!.status,
            },
          };
        } catch (err) {
          if (isUniqueViolation(err)) {
            throw new ConflictError("DUPLICATE_VENDOR_BILL_NUMBER", {
              vendorBillNumber: bill.vendorBillNumber,
            });
          }
          throw err;
        }
      },
    }),
  );
}

export async function voidPurchaseBill(
  ctx: TenantContext,
  billId: string,
  input: VoidPurchaseDocumentInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "purchase:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "purchase_bill.void",
      idempotencyKey,
      payload: { billId, ...input },
      responseStatus: 200,
      execute: async () => {
        const [bill] = await tx
          .select()
          .from(purchaseBills)
          .where(
            and(eq(purchaseBills.organizationId, ctx.organizationId), eq(purchaseBills.id, billId)),
          )
          .for("update")
          .limit(1);

        if (!bill) throw new NotFoundError("Purchase bill not found");
        if (bill.status !== "POSTED") {
          throw new ConflictError("Only POSTED purchase bills can be voided");
        }
        if (input.voidDate < bill.billDate) {
          throw new ValidationError(
            `Void date (${input.voidDate}) cannot be earlier than bill date (${bill.billDate})`,
          );
        }
        if (toDecimal(bill.paidAmount).gt(0) || toDecimal(bill.debitedAmount).gt(0)) {
          throw new ConflictError(
            "BILL_HAS_SETTLEMENTS: Void payments or reverse debit notes before voiding this bill",
          );
        }

        const [linkedDn] = await tx
          .select({ id: debitNotes.id })
          .from(debitNotes)
          .where(
            and(
              eq(debitNotes.organizationId, ctx.organizationId),
              eq(debitNotes.purchaseBillId, bill.id),
            ),
          )
          .limit(1);
        if (linkedDn) {
          throw new ConflictError(
            "BILL_HAS_DEBIT_NOTES: Cannot void a purchase bill that has linked debit notes",
          );
        }

        if (!bill.journalEntryId) {
          throw new ConflictError("Posted purchase bill is missing its journal entry reference");
        }

        // Reverse stock-in movements (blocks if stock was already consumed/sold).
        const stockIns = await tx
          .select()
          .from(stockLedgerEntries)
          .where(
            and(
              eq(stockLedgerEntries.organizationId, ctx.organizationId),
              eq(stockLedgerEntries.sourceDocType, "PURCHASE_BILL"),
              eq(stockLedgerEntries.sourceDocId, bill.id),
            ),
          );
        for (const row of stockIns) {
          await recordStockMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: bill.companyId,
            warehouseId: row.warehouseId,
            itemId: row.itemId,
            movementDate: input.voidDate,
            sourceDocType: "REVERSAL",
            sourceDocId: bill.id,
            sourceLineId: row.id,
            qtyDelta: toDecimal(row.qtyDelta).negated(),
            unitCost: toDecimal(row.unitCost),
            allowNegativeStock: false,
            createdByUserId: ctx.user.id,
          });
        }

        const reversal = await postReversingJournalForEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: bill.companyId,
          branchId: bill.branchId,
          originalJournalEntryId: bill.journalEntryId,
          reversalDate: input.voidDate,
          reason: input.reason,
          sourceDocId: bill.id,
          createdByUserId: ctx.user.id,
        });

        const [voided] = await tx
          .update(purchaseBills)
          .set({
            status: "VOIDED",
            balanceDue: "0.0000",
            voidedAt: sql`NOW()`,
            voidedByUserId: ctx.user.id,
            voidReason: input.reason,
            reversalJournalEntryId: reversal.journalEntryId,
            updatedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(purchaseBills.organizationId, ctx.organizationId),
              eq(purchaseBills.id, bill.id),
            ),
          )
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "purchase_bill.voided",
          entityType: "purchase_bill",
          entityId: bill.id,
          requestId,
          metadata: {
            billNumber: bill.billNumber,
            reversalJournalEntryId: reversal.journalEntryId,
            reversalEntryNumber: reversal.entryNumber,
            voidDate: input.voidDate,
            reason: input.reason,
          },
        });

        return {
          resourceId: bill.id,
          result: {
            billId: voided!.id,
            billNumber: voided!.billNumber,
            status: voided!.status,
            reversalJournalEntryId: reversal.journalEntryId,
            reversalEntryNumber: reversal.entryNumber,
          },
        };
      },
    }),
  );
}
