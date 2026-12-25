import { and, asc, desc, eq } from "drizzle-orm";

import type { RoundingMode } from "@/lib/gst";
import type { IndianStateCode } from "@/lib/india";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  assertWarehousesInCompany,
  resolveAndCalculatePurchaseLines,
  resolveVendorBranchCompany,
} from "@/modules/purchases/document-calc";
import type {
  ConvertPurchaseOrderInput,
  CreatePurchaseOrderInput,
  ListPurchasesQuery,
  UpdatePurchaseOrderInput,
} from "@/modules/purchases/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  purchaseBillLines,
  purchaseBills,
  purchaseOrderLines,
  purchaseOrders,
} from "@/server/db/schema";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError } from "@/server/http/errors";

export async function listPurchaseOrders(ctx: TenantContext, query: ListPurchasesQuery = {}) {
  authorize(ctx, "purchase:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(purchaseOrders.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(purchaseOrders.companyId, query.companyId));
    if (query.vendorId) conditions.push(eq(purchaseOrders.vendorId, query.vendorId));
    if (query.status) conditions.push(eq(purchaseOrders.status, query.status));
    return tx
      .select()
      .from(purchaseOrders)
      .where(and(...conditions))
      .orderBy(desc(purchaseOrders.orderDate), desc(purchaseOrders.createdAt));
  });
}

export async function getPurchaseOrderById(ctx: TenantContext, purchaseOrderId: string) {
  authorize(ctx, "purchase:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [order] = await tx
      .select()
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, ctx.organizationId),
          eq(purchaseOrders.id, purchaseOrderId),
        ),
      )
      .limit(1);
    if (!order) throw new NotFoundError("Purchase order not found");

    const lines = await tx
      .select()
      .from(purchaseOrderLines)
      .where(
        and(
          eq(purchaseOrderLines.organizationId, ctx.organizationId),
          eq(purchaseOrderLines.purchaseOrderId, purchaseOrderId),
        ),
      );
    return { ...order, lines };
  });
}

export async function createPurchaseOrder(
  ctx: TenantContext,
  input: CreatePurchaseOrderInput,
  requestId?: string,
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
      documentDate: input.orderDate,
      roundingMode,
      lines: input.lines,
    });

    const seq = await allocateDocumentNumber(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      branchId: input.branchId,
      documentType: "PURCHASE_ORDER",
      documentDate: input.orderDate,
    });

    const [created] = await tx
      .insert(purchaseOrders)
      .values({
        organizationId: ctx.organizationId,
        companyId: input.companyId,
        branchId: input.branchId,
        warehouseId: input.warehouseId ?? null,
        vendorId: input.vendorId,
        orderNumber: seq.documentNumber,
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate ?? null,
        financialYear: seq.financialYear,
        status: "DRAFT",
        vendorStateCode: vendor.stateCode,
        placeOfSupplyStateCode,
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
        notes: input.notes ?? null,
        terms: input.terms ?? null,
      })
      .returning();

    const lines = await tx
      .insert(purchaseOrderLines)
      .values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          purchaseOrderId: created!.id,
          lineNumber: l.lineNumber,
          itemId: l.itemId,
          itemType: l.itemType,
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
      action: "purchase_order.created",
      entityType: "purchase_order",
      entityId: created!.id,
      requestId,
      metadata: { orderNumber: created!.orderNumber, grandTotal: created!.grandTotal },
    });

    return { ...created!, lines };
  });
}

export async function updatePurchaseOrder(
  ctx: TenantContext,
  purchaseOrderId: string,
  input: UpdatePurchaseOrderInput,
  requestId?: string,
) {
  authorize(ctx, "purchase:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, ctx.organizationId),
          eq(purchaseOrders.id, purchaseOrderId),
        ),
      )
      .for("update")
      .limit(1);
    if (!existing) throw new NotFoundError("Purchase order not found");
    if (existing.status === "BILLED" || existing.status === "CANCELLED") {
      throw new ConflictError(`Cannot modify purchase order in status ${existing.status}`);
    }

    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: existing.companyId,
      warehouseIds: [input.warehouseId, ...(input.lines?.map((l) => l.warehouseId) ?? [])],
    });

    let totalsUpdate: Partial<typeof purchaseOrders.$inferInsert> = {};
    const posChanged =
      input.placeOfSupplyStateCode !== undefined &&
      input.placeOfSupplyStateCode !== existing.placeOfSupplyStateCode;
    if (input.lines || posChanged) {
      if (existing.status !== "DRAFT") {
        throw new ConflictError(
          "Only DRAFT purchase orders can edit line items or place of supply",
        );
      }
      const linesToCalculate =
        input.lines ??
        (
          await tx
            .select()
            .from(purchaseOrderLines)
            .where(
              and(
                eq(purchaseOrderLines.organizationId, ctx.organizationId),
                eq(purchaseOrderLines.purchaseOrderId, purchaseOrderId),
              ),
            )
            .orderBy(asc(purchaseOrderLines.lineNumber))
        ).map((l) => ({
          itemId: l.itemId,
          itemType: l.itemType as "GOODS" | "SERVICE",
          description: l.description,
          hsnSacCode: l.hsnSacCode,
          unitOfMeasure: l.unitOfMeasure,
          quantity: l.quantity,
          unitPrice: l.unitPrice,
          discountAmount: l.discountAmount,
          taxRateId: l.taxRateId,
        }));
      const pos = input.placeOfSupplyStateCode ?? existing.placeOfSupplyStateCode;
      const { resolvedLines, totals } = await resolveAndCalculatePurchaseLines(tx, {
        organizationId: ctx.organizationId,
        companyId: existing.companyId,
        vendorStateCode: existing.vendorStateCode,
        placeOfSupplyStateCode: pos,
        documentDate: existing.orderDate,
        roundingMode: existing.roundingMode as RoundingMode,
        lines: linesToCalculate,
      });

      await tx
        .delete(purchaseOrderLines)
        .where(
          and(
            eq(purchaseOrderLines.organizationId, ctx.organizationId),
            eq(purchaseOrderLines.purchaseOrderId, purchaseOrderId),
          ),
        );
      await tx.insert(purchaseOrderLines).values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          purchaseOrderId,
          lineNumber: l.lineNumber,
          itemId: l.itemId,
          itemType: l.itemType,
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
      );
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
      };
    }

    const [updated] = await tx
      .update(purchaseOrders)
      .set({
        ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
        ...(input.expectedDeliveryDate !== undefined
          ? { expectedDeliveryDate: input.expectedDeliveryDate }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.terms !== undefined ? { terms: input.terms } : {}),
        ...totalsUpdate,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(purchaseOrders.organizationId, ctx.organizationId),
          eq(purchaseOrders.id, purchaseOrderId),
        ),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "purchase_order.updated",
      entityType: "purchase_order",
      entityId: purchaseOrderId,
      requestId,
      metadata: { status: updated!.status },
    });

    return updated!;
  });
}

export async function convertPurchaseOrderToBill(
  ctx: TenantContext,
  purchaseOrderId: string,
  input: ConvertPurchaseOrderInput,
  requestId?: string,
) {
  authorize(ctx, "purchase:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [order] = await tx
      .select()
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.organizationId, ctx.organizationId),
          eq(purchaseOrders.id, purchaseOrderId),
        ),
      )
      .for("update")
      .limit(1);
    if (!order) throw new NotFoundError("Purchase order not found");
    if (order.status === "BILLED" || order.status === "CANCELLED") {
      throw new ConflictError(`Cannot convert purchase order in status ${order.status}`);
    }

    const orderLines = await tx
      .select()
      .from(purchaseOrderLines)
      .where(
        and(
          eq(purchaseOrderLines.organizationId, ctx.organizationId),
          eq(purchaseOrderLines.purchaseOrderId, purchaseOrderId),
        ),
      );

    const { company, branch, vendor } = await resolveVendorBranchCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: order.companyId,
      branchId: order.branchId,
      vendorId: order.vendorId,
    });

    const targetWarehouseId = input.warehouseId ?? order.warehouseId ?? null;
    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: order.companyId,
      warehouseIds: [targetWarehouseId],
    });

    const billDate = input.billDate ?? order.orderDate;
    const dueDate = input.dueDate ?? billDate;
    const placeOfSupplyStateCode = order.placeOfSupplyStateCode as IndianStateCode;
    const roundingMode = company.roundingMode as RoundingMode;
    const { resolvedLines, totals } = await resolveAndCalculatePurchaseLines(tx, {
      organizationId: ctx.organizationId,
      companyId: order.companyId,
      vendorStateCode: vendor.stateCode,
      placeOfSupplyStateCode,
      documentDate: input.billDate ?? order.orderDate,
      roundingMode,
      lines: orderLines.map((l) => ({
        itemId: l.itemId,
        itemType: l.itemType as "GOODS" | "SERVICE",
        description: l.description,
        hsnSacCode: l.hsnSacCode,
        unitOfMeasure: l.unitOfMeasure,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discountAmount: l.discountAmount,
        taxRateId: l.taxRateId,
      })),
    });

    const [createdBill] = await tx
      .insert(purchaseBills)
      .values({
        organizationId: ctx.organizationId,
        companyId: order.companyId,
        branchId: order.branchId,
        warehouseId: targetWarehouseId,
        vendorId: order.vendorId,
        purchaseOrderId: order.id,
        vendorBillNumber: input.vendorBillNumber ?? null,
        vendorBillDate: input.vendorBillDate ?? null,
        billDate,
        dueDate,
        financialYear: getIndianFinancialYearLabel(billDate, company.financialYearStartMonth),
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
        tdsSection: null,
        tdsAmount: "0.0000",
        netPayable: totals.grandTotal,
        balanceDue: totals.grandTotal,
        notes: order.notes,
        terms: order.terms,
      })
      .returning();

    const billLines = await tx
      .insert(purchaseBillLines)
      .values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          purchaseBillId: createdBill!.id,
          ...l,
        })),
      )
      .returning();

    await tx
      .update(purchaseOrders)
      .set({ status: "BILLED", updatedAt: new Date() })
      .where(
        and(
          eq(purchaseOrders.organizationId, ctx.organizationId),
          eq(purchaseOrders.id, purchaseOrderId),
        ),
      );

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "purchase_bill.draft_created",
      entityType: "purchase_bill",
      entityId: createdBill!.id,
      requestId,
      metadata: {
        grandTotal: createdBill!.grandTotal,
        tdsAmount: createdBill!.tdsAmount,
        netPayable: createdBill!.netPayable,
        purchaseOrderId: order.id,
      },
    });

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "purchase_order.converted",
      entityType: "purchase_order",
      entityId: purchaseOrderId,
      requestId,
      metadata: { purchaseBillId: createdBill!.id },
    });

    return { ...createdBill!, lines: billLines };
  });
}
