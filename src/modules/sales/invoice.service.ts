import Decimal from "decimal.js";
import { and, desc, eq, sql } from "drizzle-orm";

import type { RoundingMode } from "@/lib/gst";
import { MONEY_SCALE, toDecimal } from "@/lib/money";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  resolveAndCalculateSalesLines,
  resolvePartyBranchCompany,
} from "@/modules/sales/document-calc";
import type {
  CreateSalesInvoiceInput,
  ListSalesQuery,
  UpdateSalesInvoiceInput,
} from "@/modules/sales/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  salesInvoiceLines,
  salesInvoices,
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

export async function listInvoices(ctx: TenantContext, query: ListSalesQuery = {}) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(salesInvoices.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(salesInvoices.companyId, query.companyId));
    if (query.customerId) conditions.push(eq(salesInvoices.customerId, query.customerId));
    if (query.status) conditions.push(eq(salesInvoices.status, query.status));
    return tx
      .select()
      .from(salesInvoices)
      .where(and(...conditions))
      .orderBy(desc(salesInvoices.invoiceDate), desc(salesInvoices.createdAt));
  });
}

export async function getInvoiceById(ctx: TenantContext, invoiceId: string) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [invoice] = await tx
      .select()
      .from(salesInvoices)
      .where(
        and(eq(salesInvoices.organizationId, ctx.organizationId), eq(salesInvoices.id, invoiceId)),
      )
      .limit(1);
    if (!invoice) throw new NotFoundError("Sales invoice not found");

    const lines = await tx
      .select()
      .from(salesInvoiceLines)
      .where(
        and(
          eq(salesInvoiceLines.organizationId, ctx.organizationId),
          eq(salesInvoiceLines.salesInvoiceId, invoiceId),
        ),
      );
    return { ...invoice, lines };
  });
}

export async function createDraftInvoice(
  ctx: TenantContext,
  input: CreateSalesInvoiceInput,
  requestId?: string,
  links?: { quotationId?: string | null; salesOrderId?: string | null },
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
      roundingMode,
      lines: input.lines,
    });

    const financialYear = getIndianFinancialYearLabel(input.invoiceDate);
    const dueDate = input.dueDate ?? input.invoiceDate;

    const [created] = await tx
      .insert(salesInvoices)
      .values({
        organizationId: ctx.organizationId,
        companyId: input.companyId,
        branchId: input.branchId,
        warehouseId: input.warehouseId ?? null,
        customerId: input.customerId,
        quotationId: links?.quotationId ?? null,
        salesOrderId: links?.salesOrderId ?? null,
        invoiceDate: input.invoiceDate,
        dueDate,
        financialYear,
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
        notes: input.notes ?? null,
        terms: input.terms ?? null,
      })
      .returning();

    const lines = await tx
      .insert(salesInvoiceLines)
      .values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          salesInvoiceId: created!.id,
          ...l,
        })),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "sales_invoice.draft_created",
      entityType: "sales_invoice",
      entityId: created!.id,
      requestId,
      metadata: { grandTotal: created!.grandTotal },
    });

    return { ...created!, lines };
  });
}

export async function updateDraftInvoice(
  ctx: TenantContext,
  invoiceId: string,
  input: UpdateSalesInvoiceInput,
  requestId?: string,
) {
  authorize(ctx, "sales:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(salesInvoices)
      .where(
        and(eq(salesInvoices.organizationId, ctx.organizationId), eq(salesInvoices.id, invoiceId)),
      )
      .for("update")
      .limit(1);

    if (!existing) throw new NotFoundError("Sales invoice not found");
    if (existing.status === "POSTED") {
      throw new ConflictError("Posted sales invoice is immutable. Issue a Credit Note instead.");
    }

    let totalsUpdate: Partial<typeof salesInvoices.$inferInsert> = {};
    if (input.lines) {
      const { branch } = await resolvePartyBranchCompany(tx, {
        organizationId: ctx.organizationId,
        companyId: existing.companyId,
        branchId: existing.branchId,
        customerId: existing.customerId,
      });
      const pos = input.placeOfSupplyStateCode ?? existing.placeOfSupplyStateCode;
      const { resolvedLines, totals } = await resolveAndCalculateSalesLines(tx, {
        organizationId: ctx.organizationId,
        companyId: existing.companyId,
        supplierStateCode: branch.stateCode,
        placeOfSupplyStateCode: pos,
        roundingMode: existing.roundingMode as RoundingMode,
        lines: input.lines,
      });

      await tx
        .delete(salesInvoiceLines)
        .where(
          and(
            eq(salesInvoiceLines.organizationId, ctx.organizationId),
            eq(salesInvoiceLines.salesInvoiceId, invoiceId),
          ),
        );
      await tx.insert(salesInvoiceLines).values(
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          salesInvoiceId: invoiceId,
          ...l,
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
        hsnSummary: totals.hsnSummary,
        balanceDue: totals.grandTotal,
      };
    }

    const [updated] = await tx
      .update(salesInvoices)
      .set({
        ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
        ...(input.invoiceDate !== undefined
          ? {
              invoiceDate: input.invoiceDate,
              financialYear: getIndianFinancialYearLabel(input.invoiceDate),
            }
          : {}),
        ...(input.dueDate !== undefined ? { dueDate: input.dueDate } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.terms !== undefined ? { terms: input.terms } : {}),
        ...totalsUpdate,
        updatedAt: new Date(),
      })
      .where(
        and(eq(salesInvoices.organizationId, ctx.organizationId), eq(salesInvoices.id, invoiceId)),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "sales_invoice.draft_updated",
      entityType: "sales_invoice",
      entityId: invoiceId,
      requestId,
      metadata: { changedFields: Object.keys(input) },
    });

    return updated!;
  });
}

export async function postSalesInvoice(
  ctx: TenantContext,
  invoiceId: string,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "sales_invoice.post",
      idempotencyKey,
      payload: { invoiceId },
      responseStatus: 200,
      execute: async () => {
        const [invoice] = await tx
          .select()
          .from(salesInvoices)
          .where(
            and(
              eq(salesInvoices.organizationId, ctx.organizationId),
              eq(salesInvoices.id, invoiceId),
            ),
          )
          .for("update")
          .limit(1);

        if (!invoice) throw new NotFoundError("Sales invoice not found");
        if (invoice.status === "POSTED") {
          throw new ConflictError("Sales invoice is already posted");
        }

        const [company] = await tx
          .select()
          .from(companies)
          .where(
            and(
              eq(companies.organizationId, ctx.organizationId),
              eq(companies.id, invoice.companyId),
            ),
          )
          .limit(1);
        if (!company) throw new NotFoundError("Company not found");

        const [branch] = await tx
          .select()
          .from(branches)
          .where(
            and(eq(branches.organizationId, ctx.organizationId), eq(branches.id, invoice.branchId)),
          )
          .limit(1);
        if (!branch) throw new NotFoundError("Branch not found");

        const lines = await tx
          .select()
          .from(salesInvoiceLines)
          .where(
            and(
              eq(salesInvoiceLines.organizationId, ctx.organizationId),
              eq(salesInvoiceLines.salesInvoiceId, invoiceId),
            ),
          );

        if (lines.length === 0) {
          throw new ConflictError("Cannot post an invoice with no line items");
        }

        const seq = await allocateDocumentNumber(tx, {
          organizationId: ctx.organizationId,
          companyId: invoice.companyId,
          branchId: invoice.branchId,
          documentType: "SALES_INVOICE",
          documentDate: invoice.invoiceDate,
        });

        let defaultWarehouseId = invoice.warehouseId;
        if (!defaultWarehouseId && company.moduleFlags?.inventory) {
          const [wh] = await tx
            .select({ id: warehouses.id })
            .from(warehouses)
            .where(
              and(
                eq(warehouses.organizationId, ctx.organizationId),
                eq(warehouses.companyId, invoice.companyId),
                eq(warehouses.isDefault, true),
              ),
            )
            .limit(1);
          defaultWarehouseId = wh?.id ?? null;
        }

        let goodsTaxable = new Decimal(0);
        let serviceTaxable = new Decimal(0);
        let totalCogs = new Decimal(0);

        for (const line of lines) {
          if (line.itemType === "SERVICE") {
            serviceTaxable = serviceTaxable.plus(toDecimal(line.taxableAmount));
          } else {
            goodsTaxable = goodsTaxable.plus(toDecimal(line.taxableAmount));
          }

          if (
            company.moduleFlags?.inventory &&
            line.itemType === "GOODS" &&
            line.trackInventorySnapshot &&
            line.itemId
          ) {
            const targetWhId = line.warehouseId ?? defaultWarehouseId;
            if (!targetWhId) {
              throw new ConflictError("No warehouse configured for inventory-tracked line item");
            }
            const movement = await recordStockMovement(tx, {
              organizationId: ctx.organizationId,
              companyId: invoice.companyId,
              warehouseId: targetWhId,
              itemId: line.itemId,
              movementDate: invoice.invoiceDate,
              sourceDocType: "SALES_INVOICE",
              sourceDocId: invoice.id,
              sourceLineId: line.id,
              qtyDelta: toDecimal(line.quantity).negated().toFixed(MONEY_SCALE),
              allowNegativeStock: false,
              createdByUserId: ctx.user.id,
            });
            totalCogs = totalCogs.plus(toDecimal(movement.valueDelta).abs());
            await tx
              .update(salesInvoiceLines)
              .set({ cogsUnitCost: movement.unitCost })
              .where(
                and(
                  eq(salesInvoiceLines.organizationId, ctx.organizationId),
                  eq(salesInvoiceLines.id, line.id),
                ),
              );
          }
        }

        const requiredRoles = ["AR"];
        if (goodsTaxable.gt(0)) requiredRoles.push("SALES");
        if (serviceTaxable.gt(0)) requiredRoles.push("SERVICE_REVENUE");
        if (toDecimal(invoice.totalCgst).gt(0)) requiredRoles.push("CGST_OUTPUT");
        if (toDecimal(invoice.totalSgst).gt(0)) requiredRoles.push("SGST_OUTPUT");
        if (toDecimal(invoice.totalIgst).gt(0)) requiredRoles.push("IGST_OUTPUT");
        if (!toDecimal(invoice.roundOff).isZero()) requiredRoles.push("ROUNDING_ADJUSTMENT");
        if (totalCogs.gt(0)) requiredRoles.push("COGS", "INVENTORY");

        const glMap = await resolveSystemGlAccounts(tx, {
          organizationId: ctx.organizationId,
          companyId: invoice.companyId,
          roles: requiredRoles,
        });

        const journalLinesInput: JournalLineInput[] = [
          {
            glAccountId: glMap.get("AR")!,
            partyId: invoice.customerId,
            debit: invoice.grandTotal,
            description: `Invoice ${seq.documentNumber}`,
          },
        ];

        if (goodsTaxable.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SALES")!,
            credit: goodsTaxable.toFixed(MONEY_SCALE),
            description: `Goods sales - ${seq.documentNumber}`,
          });
        }
        if (serviceTaxable.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SERVICE_REVENUE")!,
            credit: serviceTaxable.toFixed(MONEY_SCALE),
            description: `Service revenue - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(invoice.totalCgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CGST_OUTPUT")!,
            credit: invoice.totalCgst,
            description: `Output CGST - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(invoice.totalSgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SGST_OUTPUT")!,
            credit: invoice.totalSgst,
            description: `Output SGST - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(invoice.totalIgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("IGST_OUTPUT")!,
            credit: invoice.totalIgst,
            description: `Output IGST - ${seq.documentNumber}`,
          });
        }
        const roundOff = toDecimal(invoice.roundOff);
        if (roundOff.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("ROUNDING_ADJUSTMENT")!,
            credit: roundOff.toFixed(MONEY_SCALE),
            description: `Round off - ${seq.documentNumber}`,
          });
        } else if (roundOff.lt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("ROUNDING_ADJUSTMENT")!,
            debit: roundOff.abs().toFixed(MONEY_SCALE),
            description: `Round off - ${seq.documentNumber}`,
          });
        }
        if (totalCogs.gt(0)) {
          journalLinesInput.push(
            {
              glAccountId: glMap.get("COGS")!,
              debit: totalCogs.toFixed(MONEY_SCALE),
              description: `COGS - ${seq.documentNumber}`,
            },
            {
              glAccountId: glMap.get("INVENTORY")!,
              credit: totalCogs.toFixed(MONEY_SCALE),
              description: `Inventory out - ${seq.documentNumber}`,
            },
          );
        }

        const journal = await postJournalEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: invoice.companyId,
          branchId: invoice.branchId,
          entryDate: invoice.invoiceDate,
          sourceDocType: "SALES_INVOICE",
          sourceDocId: invoice.id,
          narration: `Posted GST Tax Invoice ${seq.documentNumber}`,
          createdByUserId: ctx.user.id,
          lines: journalLinesInput,
        });

        const [posted] = await tx
          .update(salesInvoices)
          .set({
            invoiceNumber: seq.documentNumber,
            financialYear: seq.financialYear,
            status: "POSTED",
            paymentStatus: "UNPAID",
            balanceDue: invoice.grandTotal,
            supplierGstin: branch.gstin ?? null,
            supplierStateCode: branch.stateCode,
            journalEntryId: journal.journalEntryId,
            postedAt: sql`NOW()`,
            postedByUserId: ctx.user.id,
            updatedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(salesInvoices.organizationId, ctx.organizationId),
              eq(salesInvoices.id, invoice.id),
            ),
          )
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "sales_invoice.posted",
          entityType: "sales_invoice",
          entityId: invoice.id,
          requestId,
          metadata: {
            invoiceNumber: seq.documentNumber,
            grandTotal: invoice.grandTotal,
            journalEntryId: journal.journalEntryId,
          },
        });

        return {
          resourceId: invoice.id,
          result: {
            invoiceId: posted!.id,
            invoiceNumber: posted!.invoiceNumber!,
            journalEntryId: journal.journalEntryId,
            grandTotal: posted!.grandTotal,
            status: posted!.status,
          },
        };
      },
    }),
  );
}
