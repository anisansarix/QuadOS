import { and, asc, desc, eq } from "drizzle-orm";

import type { RoundingMode } from "@/lib/gst";
import type { IndianStateCode } from "@/lib/india";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  resolveAndCalculateSalesLines,
  resolvePartyBranchCompany,
} from "@/modules/sales/document-calc";
import type {
  ConvertSalesOrderInput,
  CreateSalesOrderInput,
  ListSalesQuery,
  UpdateSalesOrderInput,
} from "@/modules/sales/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { salesInvoiceLines, salesInvoices, salesOrderLines, salesOrders } from "@/server/db/schema";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError } from "@/server/http/errors";

export async function listSalesOrders(ctx: TenantContext, query: ListSalesQuery = {}) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(salesOrders.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(salesOrders.companyId, query.companyId));
    if (query.customerId) conditions.push(eq(salesOrders.customerId, query.customerId));
    if (query.status) conditions.push(eq(salesOrders.status, query.status));
    return tx
      .select()
      .from(salesOrders)
      .where(and(...conditions))
      .orderBy(desc(salesOrders.orderDate), desc(salesOrders.createdAt));
  });
}

export async function getSalesOrderById(ctx: TenantContext, salesOrderId: string) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [order] = await tx
      .select()
      .from(salesOrders)
      .where(
        and(eq(salesOrders.organizationId, ctx.organizationId), eq(salesOrders.id, salesOrderId)),
      )
      .limit(1);
    if (!order) throw new NotFoundError("Sales order not found");

    const lines = await tx
      .select()
      .from(salesOrderLines)
      .where(
        and(
          eq(salesOrderLines.organizationId, ctx.organizationId),
          eq(salesOrderLines.salesOrderId, salesOrderId),
        ),
      );
    return { ...order, lines };
  });
}

export async function createSalesOrder(
  ctx: TenantContext,
  input: CreateSalesOrderInput,
  requestId?: string,
  quotationId?: string | null,
) {
  authorize(ctx, "sales:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const { company, branch, customer } = await resolvePartyBranchCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      branchId: input.branchId,
      customerId: input.customerId,
    });

    const placeOfSupplyStateCode = input.placeOfSupplyStateCode ?? customer.stateCode;
    const roundingMode = company.roundingMode as RoundingMode;
    const { resolvedLines, totals } = await resolveAndCalculateSalesLines(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      supplierStateCode: branch.stateCode,
      placeOfSupplyStateCode,
      documentDate: input.orderDate,
      roundingMode,
      lines: input.lines,
    });

    const seq = await allocateDocumentNumber(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      branchId: input.branchId,
      documentType: "SALES_ORDER",
      documentDate: input.orderDate,
    });

    const [created] = await tx
      .insert(salesOrders)
      .values({
        organizationId: ctx.organizationId,
        companyId: input.companyId,
        branchId: input.branchId,
        customerId: input.customerId,
        quotationId: quotationId ?? null,
        orderNumber: seq.documentNumber,
        orderDate: input.orderDate,
        expectedDeliveryDate: input.expectedDeliveryDate ?? null,
        financialYear: seq.financialYear,
        status: "DRAFT",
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
      .insert(salesOrderLines)
      .values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          salesOrderId: created!.id,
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
      action: "sales_order.created",
      entityType: "sales_order",
      entityId: created!.id,
      requestId,
      metadata: { orderNumber: created!.orderNumber, grandTotal: created!.grandTotal },
    });

    return { ...created!, lines };
  });
}

export async function updateSalesOrder(
  ctx: TenantContext,
  salesOrderId: string,
  input: UpdateSalesOrderInput,
  requestId?: string,
) {
  authorize(ctx, "sales:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(salesOrders)
      .where(
        and(eq(salesOrders.organizationId, ctx.organizationId), eq(salesOrders.id, salesOrderId)),
      )
      .for("update")
      .limit(1);
    if (!existing) throw new NotFoundError("Sales order not found");
    if (existing.status === "INVOICED" || existing.status === "CANCELLED") {
      throw new ConflictError(`Cannot modify sales order in status ${existing.status}`);
    }

    let totalsUpdate: Partial<typeof salesOrders.$inferInsert> = {};
    const posChanged =
      input.placeOfSupplyStateCode !== undefined &&
      input.placeOfSupplyStateCode !== existing.placeOfSupplyStateCode;
    if (input.lines || posChanged) {
      if (existing.status !== "DRAFT") {
        throw new ConflictError("Only DRAFT sales orders can edit line items or place of supply");
      }
      const { branch } = await resolvePartyBranchCompany(tx, {
        organizationId: ctx.organizationId,
        companyId: existing.companyId,
        branchId: existing.branchId,
        customerId: existing.customerId,
      });
      const linesToCalculate =
        input.lines ??
        (
          await tx
            .select()
            .from(salesOrderLines)
            .where(
              and(
                eq(salesOrderLines.organizationId, ctx.organizationId),
                eq(salesOrderLines.salesOrderId, salesOrderId),
              ),
            )
            .orderBy(asc(salesOrderLines.lineNumber))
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
      const { resolvedLines, totals } = await resolveAndCalculateSalesLines(tx, {
        organizationId: ctx.organizationId,
        companyId: existing.companyId,
        supplierStateCode: branch.stateCode,
        placeOfSupplyStateCode: pos,
        documentDate: existing.orderDate,
        roundingMode: existing.roundingMode as RoundingMode,
        lines: linesToCalculate,
      });

      await tx
        .delete(salesOrderLines)
        .where(
          and(
            eq(salesOrderLines.organizationId, ctx.organizationId),
            eq(salesOrderLines.salesOrderId, salesOrderId),
          ),
        );
      await tx.insert(salesOrderLines).values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          salesOrderId,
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
      .update(salesOrders)
      .set({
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
        and(eq(salesOrders.organizationId, ctx.organizationId), eq(salesOrders.id, salesOrderId)),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "sales_order.updated",
      entityType: "sales_order",
      entityId: salesOrderId,
      requestId,
      metadata: { status: updated!.status },
    });

    return updated!;
  });
}

export async function convertSalesOrderToInvoice(
  ctx: TenantContext,
  salesOrderId: string,
  input: ConvertSalesOrderInput,
  requestId?: string,
) {
  authorize(ctx, "sales:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [order] = await tx
      .select()
      .from(salesOrders)
      .where(
        and(eq(salesOrders.organizationId, ctx.organizationId), eq(salesOrders.id, salesOrderId)),
      )
      .for("update")
      .limit(1);
    if (!order) throw new NotFoundError("Sales order not found");
    if (order.status === "INVOICED" || order.status === "CANCELLED") {
      throw new ConflictError(`Cannot convert sales order in status ${order.status}`);
    }

    const orderLines = await tx
      .select()
      .from(salesOrderLines)
      .where(
        and(
          eq(salesOrderLines.organizationId, ctx.organizationId),
          eq(salesOrderLines.salesOrderId, salesOrderId),
        ),
      );

    const { company, branch, customer } = await resolvePartyBranchCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: order.companyId,
      branchId: order.branchId,
      customerId: order.customerId,
    });

    const invoiceDate = input.invoiceDate ?? order.orderDate;
    const dueDate = input.dueDate ?? invoiceDate;
    const placeOfSupplyStateCode = order.placeOfSupplyStateCode as IndianStateCode;
    const roundingMode = company.roundingMode as RoundingMode;
    const { resolvedLines, totals } = await resolveAndCalculateSalesLines(tx, {
      organizationId: ctx.organizationId,
      companyId: order.companyId,
      supplierStateCode: branch.stateCode,
      placeOfSupplyStateCode,
      documentDate: input.invoiceDate ?? order.orderDate,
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

    const [createdInvoice] = await tx
      .insert(salesInvoices)
      .values({
        organizationId: ctx.organizationId,
        companyId: order.companyId,
        branchId: order.branchId,
        warehouseId: input.warehouseId ?? null,
        customerId: order.customerId,
        quotationId: order.quotationId,
        salesOrderId: order.id,
        invoiceDate,
        dueDate,
        financialYear: getIndianFinancialYearLabel(invoiceDate, company.financialYearStartMonth),
        status: "DRAFT",
        paymentStatus: "UNPAID",
        placeOfSupplyStateCode,
        supplyType: totals.supplyType,
        roundingMode,
        supplierGstin: branch.gstin ?? null,
        supplierStateCode: branch.stateCode,
        customerName: customer.name,
        customerGstin: customer.gstin ?? null,
        customerStateCode: customer.stateCode,
        billingAddress: customer.billingAddress ?? null,
        shippingAddress: customer.shippingAddress ?? null,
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
        balanceDue: totals.grandTotal,
        notes: order.notes,
        terms: order.terms,
      })
      .returning();

    const invoiceLines = await tx
      .insert(salesInvoiceLines)
      .values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          salesInvoiceId: createdInvoice!.id,
          ...l,
        })),
      )
      .returning();

    await tx
      .update(salesOrders)
      .set({ status: "INVOICED", updatedAt: new Date() })
      .where(
        and(eq(salesOrders.organizationId, ctx.organizationId), eq(salesOrders.id, salesOrderId)),
      );

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "sales_invoice.draft_created",
      entityType: "sales_invoice",
      entityId: createdInvoice!.id,
      requestId,
      metadata: { grandTotal: createdInvoice!.grandTotal, salesOrderId: order.id },
    });

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "sales_order.converted",
      entityType: "sales_order",
      entityId: salesOrderId,
      requestId,
      metadata: { invoiceId: createdInvoice!.id },
    });

    return { ...createdInvoice!, lines: invoiceLines };
  });
}
