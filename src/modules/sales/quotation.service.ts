import { and, asc, desc, eq } from "drizzle-orm";

import type { RoundingMode } from "@/lib/gst";
import type { IndianStateCode } from "@/lib/india";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  resolveAndCalculateSalesLines,
  resolvePartyBranchCompany,
} from "@/modules/sales/document-calc";
import type {
  ConvertQuotationInput,
  CreateQuotationInput,
  ListSalesQuery,
  UpdateQuotationInput,
} from "@/modules/sales/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  quotationLines,
  quotations,
  salesInvoiceLines,
  salesInvoices,
  salesOrderLines,
  salesOrders,
} from "@/server/db/schema";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError } from "@/server/http/errors";

export async function listQuotations(ctx: TenantContext, query: ListSalesQuery = {}) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(quotations.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(quotations.companyId, query.companyId));
    if (query.customerId) conditions.push(eq(quotations.customerId, query.customerId));
    if (query.status) conditions.push(eq(quotations.status, query.status));
    return tx
      .select()
      .from(quotations)
      .where(and(...conditions))
      .orderBy(desc(quotations.quotationDate), desc(quotations.createdAt));
  });
}

export async function getQuotationById(ctx: TenantContext, quotationId: string) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [quotation] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.organizationId, ctx.organizationId), eq(quotations.id, quotationId)))
      .limit(1);
    if (!quotation) throw new NotFoundError("Quotation not found");

    const lines = await tx
      .select()
      .from(quotationLines)
      .where(
        and(
          eq(quotationLines.organizationId, ctx.organizationId),
          eq(quotationLines.quotationId, quotationId),
        ),
      );
    return { ...quotation, lines };
  });
}

export async function createQuotation(
  ctx: TenantContext,
  input: CreateQuotationInput,
  requestId?: string,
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
      documentDate: input.quotationDate,
      roundingMode,
      lines: input.lines,
    });

    const seq = await allocateDocumentNumber(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      branchId: input.branchId,
      documentType: "QUOTATION",
      documentDate: input.quotationDate,
    });

    const [created] = await tx
      .insert(quotations)
      .values({
        organizationId: ctx.organizationId,
        companyId: input.companyId,
        branchId: input.branchId,
        customerId: input.customerId,
        quotationNumber: seq.documentNumber,
        quotationDate: input.quotationDate,
        validUntil: input.validUntil ?? null,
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
      .insert(quotationLines)
      .values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          quotationId: created!.id,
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
      action: "quotation.created",
      entityType: "quotation",
      entityId: created!.id,
      requestId,
      metadata: { quotationNumber: created!.quotationNumber, grandTotal: created!.grandTotal },
    });

    return { ...created!, lines };
  });
}

export async function updateQuotation(
  ctx: TenantContext,
  quotationId: string,
  input: UpdateQuotationInput,
  requestId?: string,
) {
  authorize(ctx, "sales:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.organizationId, ctx.organizationId), eq(quotations.id, quotationId)))
      .limit(1);
    if (!existing) throw new NotFoundError("Quotation not found");
    if (existing.status === "CONVERTED") {
      throw new ConflictError("Converted quotation cannot be modified");
    }

    let totalsUpdate: Partial<typeof quotations.$inferInsert> = {};
    const posChanged =
      input.placeOfSupplyStateCode !== undefined &&
      input.placeOfSupplyStateCode !== existing.placeOfSupplyStateCode;
    if (input.lines || posChanged) {
      if (existing.status !== "DRAFT") {
        throw new ConflictError("Only DRAFT quotations can edit line items or place of supply");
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
            .from(quotationLines)
            .where(
              and(
                eq(quotationLines.organizationId, ctx.organizationId),
                eq(quotationLines.quotationId, quotationId),
              ),
            )
            .orderBy(asc(quotationLines.lineNumber))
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
        documentDate: existing.quotationDate,
        roundingMode: existing.roundingMode as RoundingMode,
        lines: linesToCalculate,
      });
      await tx
        .delete(quotationLines)
        .where(
          and(
            eq(quotationLines.organizationId, ctx.organizationId),
            eq(quotationLines.quotationId, quotationId),
          ),
        );
      await tx.insert(quotationLines).values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          quotationId,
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
      .update(quotations)
      .set({
        ...(input.validUntil !== undefined ? { validUntil: input.validUntil } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.terms !== undefined ? { terms: input.terms } : {}),
        ...totalsUpdate,
        updatedAt: new Date(),
      })
      .where(and(eq(quotations.organizationId, ctx.organizationId), eq(quotations.id, quotationId)))
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "quotation.updated",
      entityType: "quotation",
      entityId: quotationId,
      requestId,
      metadata: { status: updated!.status },
    });

    return updated!;
  });
}

export async function convertQuotation(
  ctx: TenantContext,
  quotationId: string,
  input: ConvertQuotationInput,
  requestId?: string,
) {
  authorize(ctx, "sales:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [quotation] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.organizationId, ctx.organizationId), eq(quotations.id, quotationId)))
      .for("update")
      .limit(1);
    if (!quotation) throw new NotFoundError("Quotation not found");
    if (quotation.status === "CONVERTED" || quotation.status === "REJECTED") {
      throw new ConflictError(`Cannot convert quotation in status ${quotation.status}`);
    }

    const qLines = await tx
      .select()
      .from(quotationLines)
      .where(
        and(
          eq(quotationLines.organizationId, ctx.organizationId),
          eq(quotationLines.quotationId, quotationId),
        ),
      );

    const { company, branch, customer } = await resolvePartyBranchCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: quotation.companyId,
      branchId: quotation.branchId,
      customerId: quotation.customerId,
    });

    const targetDate = input.documentDate ?? quotation.quotationDate;
    const placeOfSupplyStateCode = quotation.placeOfSupplyStateCode as IndianStateCode;
    const roundingMode = company.roundingMode as RoundingMode;
    const { resolvedLines, totals } = await resolveAndCalculateSalesLines(tx, {
      organizationId: ctx.organizationId,
      companyId: quotation.companyId,
      supplierStateCode: branch.stateCode,
      placeOfSupplyStateCode,
      documentDate: input.documentDate ?? quotation.quotationDate,
      roundingMode,
      lines: qLines.map((l) => ({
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

    let converted: Record<string, unknown> & { id: string };
    if (input.target === "sales_order") {
      const seq = await allocateDocumentNumber(tx, {
        organizationId: ctx.organizationId,
        companyId: quotation.companyId,
        branchId: quotation.branchId,
        documentType: "SALES_ORDER",
        documentDate: targetDate,
      });

      const [createdOrder] = await tx
        .insert(salesOrders)
        .values({
          organizationId: ctx.organizationId,
          companyId: quotation.companyId,
          branchId: quotation.branchId,
          customerId: quotation.customerId,
          quotationId: quotation.id,
          orderNumber: seq.documentNumber,
          orderDate: targetDate,
          expectedDeliveryDate: null,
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
          notes: quotation.notes,
          terms: quotation.terms,
        })
        .returning();

      const lines = await tx
        .insert(salesOrderLines)
        .values(
          resolvedLines.map((l) => ({
            organizationId: ctx.organizationId,
            salesOrderId: createdOrder!.id,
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
        entityId: createdOrder!.id,
        requestId,
        metadata: {
          orderNumber: createdOrder!.orderNumber,
          grandTotal: createdOrder!.grandTotal,
          quotationId: quotation.id,
        },
      });
      converted = { ...createdOrder!, lines };
    } else {
      const dueDate = input.dueDate ?? targetDate;
      const [createdInvoice] = await tx
        .insert(salesInvoices)
        .values({
          organizationId: ctx.organizationId,
          companyId: quotation.companyId,
          branchId: quotation.branchId,
          warehouseId: input.warehouseId ?? null,
          customerId: quotation.customerId,
          quotationId: quotation.id,
          salesOrderId: null,
          invoiceDate: targetDate,
          dueDate,
          financialYear: getIndianFinancialYearLabel(targetDate, company.financialYearStartMonth),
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
          notes: quotation.notes,
          terms: quotation.terms,
        })
        .returning();

      const lines = await tx
        .insert(salesInvoiceLines)
        .values(
          resolvedLines.map((l) => ({
            organizationId: ctx.organizationId,
            salesInvoiceId: createdInvoice!.id,
            ...l,
          })),
        )
        .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "sales_invoice.draft_created",
        entityType: "sales_invoice",
        entityId: createdInvoice!.id,
        requestId,
        metadata: { grandTotal: createdInvoice!.grandTotal, quotationId: quotation.id },
      });
      converted = { ...createdInvoice!, lines };
    }

    await tx
      .update(quotations)
      .set({ status: "CONVERTED", updatedAt: new Date() })
      .where(
        and(eq(quotations.organizationId, ctx.organizationId), eq(quotations.id, quotationId)),
      );

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "quotation.converted",
      entityType: "quotation",
      entityId: quotationId,
      requestId,
      metadata: { target: input.target, targetId: converted.id },
    });

    return converted;
  });
}
