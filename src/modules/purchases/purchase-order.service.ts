import { and, desc, eq } from "drizzle-orm";

import type { RoundingMode } from "@/lib/gst";
import type { IndianStateCode } from "@/lib/india";
import {
  resolveAndCalculatePurchaseLines,
  resolveVendorBranchCompany,
} from "@/modules/purchases/document-calc";
import { createDraftPurchaseBill } from "@/modules/purchases/purchase-bill.service";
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
import { purchaseOrderLines, purchaseOrders } from "@/server/db/schema";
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

    const placeOfSupplyStateCode = input.placeOfSupplyStateCode ?? branch.stateCode;
    const roundingMode = company.roundingMode as RoundingMode;
    const { resolvedLines, totals } = await resolveAndCalculatePurchaseLines(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      vendorStateCode: vendor.stateCode,
      placeOfSupplyStateCode,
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
      .limit(1);
    if (!existing) throw new NotFoundError("Purchase order not found");
    if (existing.status === "BILLED" || existing.status === "CANCELLED") {
      throw new ConflictError(`Cannot modify purchase order in status ${existing.status}`);
    }

    let totalsUpdate: Partial<typeof purchaseOrders.$inferInsert> = {};
    if (input.lines) {
      if (existing.status !== "DRAFT") {
        throw new ConflictError("Only DRAFT purchase orders can edit line items");
      }
      const pos = input.placeOfSupplyStateCode ?? existing.placeOfSupplyStateCode;
      const { resolvedLines, totals } = await resolveAndCalculatePurchaseLines(tx, {
        organizationId: ctx.organizationId,
        companyId: existing.companyId,
        vendorStateCode: existing.vendorStateCode,
        placeOfSupplyStateCode: pos,
        roundingMode: existing.roundingMode as RoundingMode,
        lines: input.lines,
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
  const order = await getPurchaseOrderById(ctx, purchaseOrderId);
  if (order.status === "BILLED" || order.status === "CANCELLED") {
    throw new ConflictError(`Cannot convert purchase order in status ${order.status}`);
  }

  const bill = await createDraftPurchaseBill(
    ctx,
    {
      companyId: order.companyId,
      branchId: order.branchId,
      warehouseId: input.warehouseId ?? order.warehouseId ?? null,
      vendorId: order.vendorId,
      vendorBillNumber: input.vendorBillNumber ?? null,
      vendorBillDate: input.vendorBillDate ?? null,
      billDate: input.billDate ?? order.orderDate,
      dueDate: input.dueDate,
      placeOfSupplyStateCode: order.placeOfSupplyStateCode as IndianStateCode,
      tdsAmount: "0.0000",
      notes: order.notes,
      terms: order.terms,
      lines: order.lines.map((l) => ({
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
    },
    requestId,
    order.id,
  );

  await withTenantTx(ctx.organizationId, async (tx) => {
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
      action: "purchase_order.converted",
      entityType: "purchase_order",
      entityId: purchaseOrderId,
      requestId,
      metadata: { purchaseBillId: bill.id },
    });
  });

  return bill;
}
