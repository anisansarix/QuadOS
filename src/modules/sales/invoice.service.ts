import Decimal from "decimal.js";
import { and, asc, desc, eq, gte, ilike, lt, lte, or, sql } from "drizzle-orm";

import type { RoundingMode } from "@/lib/gst";
import { MONEY_SCALE, toDecimal } from "@/lib/money";
import { buildPaginatedResult, decodeCursor, type PaginatedResult } from "@/lib/pagination";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  assertWarehousesInCompany,
  resolveAndCalculateSalesLines,
  resolvePartyBranchCompany,
} from "@/modules/sales/document-calc";
import type {
  CreateSalesInvoiceInput,
  ListSalesQuery,
  UpdateSalesInvoiceInput,
  VoidSalesDocumentInput,
} from "@/modules/sales/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  creditNotes,
  gstEinvoiceRecords,
  gstEwayBills,
  parties,
  salesInvoiceLines,
  salesInvoices,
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
import { assertPostingDateAllowed } from "@/server/finance/period-lock";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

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
      .orderBy(
        desc(salesInvoices.invoiceDate),
        desc(salesInvoices.createdAt),
        desc(salesInvoices.id),
      );
  });
}

export async function listInvoicesPaginated(
  ctx: TenantContext,
  query: ListSalesQuery & {
    limit?: number;
    cursor?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
  } = {},
): Promise<PaginatedResult<typeof salesInvoices.$inferSelect>> {
  authorize(ctx, "sales:read");
  const limit = Math.min(100, Math.max(1, query.limit ?? 50));
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(salesInvoices.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(salesInvoices.companyId, query.companyId));
    if (query.customerId) conditions.push(eq(salesInvoices.customerId, query.customerId));
    if (query.status) conditions.push(eq(salesInvoices.status, query.status));
    if (query.fromDate) conditions.push(gte(salesInvoices.invoiceDate, query.fromDate));
    if (query.toDate) conditions.push(lte(salesInvoices.invoiceDate, query.toDate));
    if (query.search) {
      const pattern = `%${query.search}%`;
      conditions.push(
        or(
          ilike(salesInvoices.invoiceNumber, pattern),
          ilike(salesInvoices.customerName, pattern),
        )!,
      );
    }
    if (query.cursor) {
      const c = decodeCursor(query.cursor);
      if (!c.invoiceDate || !c.createdAt || !c.id) {
        throw new ValidationError("INVALID_CURSOR: Missing invoice cursor fields");
      }
      const cCreated = new Date(c.createdAt);
      if (Number.isNaN(cCreated.getTime())) {
        throw new ValidationError("INVALID_CURSOR: Invalid createdAt");
      }
      conditions.push(
        or(
          lt(salesInvoices.invoiceDate, c.invoiceDate),
          and(eq(salesInvoices.invoiceDate, c.invoiceDate), lt(salesInvoices.createdAt, cCreated)),
          and(
            eq(salesInvoices.invoiceDate, c.invoiceDate),
            eq(salesInvoices.createdAt, cCreated),
            lt(salesInvoices.id, c.id),
          ),
        )!,
      );
    }

    const rows = await tx
      .select()
      .from(salesInvoices)
      .where(and(...conditions))
      .orderBy(
        desc(salesInvoices.invoiceDate),
        desc(salesInvoices.createdAt),
        desc(salesInvoices.id),
      )
      .limit(limit + 1);

    return buildPaginatedResult(rows, limit, (last) => ({
      invoiceDate: last.invoiceDate,
      createdAt: last.createdAt.toISOString(),
      id: last.id,
    }));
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

    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      warehouseIds: [input.warehouseId, ...input.lines.map((l) => l.warehouseId)],
    });

    const placeOfSupplyStateCode = input.placeOfSupplyStateCode ?? customer.stateCode;
    const roundingMode = company.roundingMode as RoundingMode;
    const { resolvedLines, totals } = await resolveAndCalculateSalesLines(tx, {
      organizationId: ctx.organizationId,
      companyId: input.companyId,
      supplierStateCode: branch.stateCode,
      placeOfSupplyStateCode,
      documentDate: input.invoiceDate,
      roundingMode,
      lines: input.lines,
    });

    const financialYear = getIndianFinancialYearLabel(
      input.invoiceDate,
      company.financialYearStartMonth,
    );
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

    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: existing.companyId,
      warehouseIds: [input.warehouseId, ...(input.lines?.map((l) => l.warehouseId) ?? [])],
    });

    let totalsUpdate: Partial<typeof salesInvoices.$inferInsert> = {};
    const posChanged =
      input.placeOfSupplyStateCode !== undefined &&
      input.placeOfSupplyStateCode !== existing.placeOfSupplyStateCode;
    if (input.lines || posChanged) {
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
            .from(salesInvoiceLines)
            .where(
              and(
                eq(salesInvoiceLines.organizationId, ctx.organizationId),
                eq(salesInvoiceLines.salesInvoiceId, invoiceId),
              ),
            )
            .orderBy(asc(salesInvoiceLines.lineNumber))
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
        }));
      const pos = input.placeOfSupplyStateCode ?? existing.placeOfSupplyStateCode;
      const { resolvedLines, totals } = await resolveAndCalculateSalesLines(tx, {
        organizationId: ctx.organizationId,
        companyId: existing.companyId,
        supplierStateCode: branch.stateCode,
        placeOfSupplyStateCode: pos,
        documentDate: input.invoiceDate ?? existing.invoiceDate,
        roundingMode: existing.roundingMode as RoundingMode,
        lines: linesToCalculate,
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

    let nextFinancialYear: string | undefined;
    if (input.invoiceDate !== undefined) {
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
        input.invoiceDate,
        company?.financialYearStartMonth ?? 4,
      );
    }

    const [updated] = await tx
      .update(salesInvoices)
      .set({
        ...(input.warehouseId !== undefined ? { warehouseId: input.warehouseId } : {}),
        ...(input.invoiceDate !== undefined
          ? {
              invoiceDate: input.invoiceDate,
              financialYear: nextFinancialYear,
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

        const [customer] = await tx
          .select()
          .from(parties)
          .where(
            and(
              eq(parties.organizationId, ctx.organizationId),
              eq(parties.companyId, invoice.companyId),
              eq(parties.id, invoice.customerId),
            ),
          )
          .limit(1);
        if (!customer) throw new NotFoundError("Customer not found in company");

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

        // Re-validate and recalculate GST & totals server-side from live branch/tax master state
        const { resolvedLines, totals } = await resolveAndCalculateSalesLines(tx, {
          organizationId: ctx.organizationId,
          companyId: invoice.companyId,
          supplierStateCode: branch.stateCode,
          placeOfSupplyStateCode: invoice.placeOfSupplyStateCode,
          documentDate: invoice.invoiceDate,
          roundingMode: invoice.roundingMode as RoundingMode,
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
          })),
        });

        await assertPostingDateAllowed(tx, {
          organizationId: ctx.organizationId,
          companyId: invoice.companyId,
          documentDate: invoice.invoiceDate,
        });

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

        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]!;
          const calcLine = resolvedLines[i]!;
          if (calcLine.itemType === "SERVICE") {
            serviceTaxable = serviceTaxable.plus(toDecimal(calcLine.taxableAmount));
          } else {
            goodsTaxable = goodsTaxable.plus(toDecimal(calcLine.taxableAmount));
          }

          let cogsUnitCost: string | undefined;
          if (
            company.moduleFlags?.inventory &&
            calcLine.itemType === "GOODS" &&
            calcLine.trackInventorySnapshot &&
            calcLine.itemId
          ) {
            const targetWhId = line.warehouseId ?? defaultWarehouseId;
            if (!targetWhId) {
              throw new ConflictError("No warehouse configured for inventory-tracked line item");
            }
            const movement = await recordStockMovement(tx, {
              organizationId: ctx.organizationId,
              companyId: invoice.companyId,
              warehouseId: targetWhId,
              itemId: calcLine.itemId,
              movementDate: invoice.invoiceDate,
              sourceDocType: "SALES_INVOICE",
              sourceDocId: invoice.id,
              sourceLineId: line.id,
              qtyDelta: toDecimal(calcLine.quantity).negated().toFixed(MONEY_SCALE),
              allowNegativeStock: false,
              createdByUserId: ctx.user.id,
            });
            totalCogs = totalCogs.plus(toDecimal(movement.valueDelta).abs());
            cogsUnitCost = movement.unitCost;
          }

          await tx
            .update(salesInvoiceLines)
            .set({
              ...(cogsUnitCost !== undefined ? { cogsUnitCost } : {}),
              taxableAmount: calcLine.taxableAmount,
              cgstAmount: calcLine.cgstAmount,
              sgstAmount: calcLine.sgstAmount,
              igstAmount: calcLine.igstAmount,
              cessAmount: calcLine.cessAmount,
              lineTotal: calcLine.lineTotal,
            })
            .where(
              and(
                eq(salesInvoiceLines.organizationId, ctx.organizationId),
                eq(salesInvoiceLines.id, line.id),
              ),
            );
        }

        const requiredRoles = ["AR"];
        if (goodsTaxable.gt(0)) requiredRoles.push("SALES");
        if (serviceTaxable.gt(0)) requiredRoles.push("SERVICE_REVENUE");
        if (toDecimal(totals.totalCgst).gt(0)) requiredRoles.push("CGST_OUTPUT");
        if (toDecimal(totals.totalSgst).gt(0)) requiredRoles.push("SGST_OUTPUT");
        if (toDecimal(totals.totalIgst).gt(0)) requiredRoles.push("IGST_OUTPUT");
        if (toDecimal(totals.totalCess).gt(0)) requiredRoles.push("CESS_OUTPUT");
        if (!toDecimal(totals.roundOff).isZero()) requiredRoles.push("ROUNDING_ADJUSTMENT");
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
            debit: totals.grandTotal,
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
        if (toDecimal(totals.totalCgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CGST_OUTPUT")!,
            credit: totals.totalCgst,
            description: `Output CGST - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(totals.totalSgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SGST_OUTPUT")!,
            credit: totals.totalSgst,
            description: `Output SGST - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(totals.totalIgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("IGST_OUTPUT")!,
            credit: totals.totalIgst,
            description: `Output IGST - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(totals.totalCess).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CESS_OUTPUT")!,
            credit: totals.totalCess,
            description: `Output GST Cess - ${seq.documentNumber}`,
          });
        }
        const roundOff = toDecimal(totals.roundOff);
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
            supplierGstin: branch.gstin ?? null,
            supplierStateCode: branch.stateCode,
            customerName: customer.name,
            customerGstin: customer.gstin ?? null,
            customerStateCode: customer.stateCode,
            billingAddress: customer.billingAddress ?? null,
            shippingAddress: customer.shippingAddress ?? null,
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
            grandTotal: posted!.grandTotal,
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

export async function voidSalesInvoice(
  ctx: TenantContext,
  invoiceId: string,
  input: VoidSalesDocumentInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "sales_invoice.void",
      idempotencyKey,
      payload: { invoiceId, ...input },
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
        if (invoice.status !== "POSTED") {
          throw new ConflictError("Only POSTED sales invoices can be voided");
        }
        if (input.voidDate < invoice.invoiceDate) {
          throw new ValidationError(
            `Void date (${input.voidDate}) cannot be earlier than invoice date (${invoice.invoiceDate})`,
          );
        }
        if (toDecimal(invoice.paidAmount).gt(0) || toDecimal(invoice.creditedAmount).gt(0)) {
          throw new ConflictError(
            "INVOICE_HAS_SETTLEMENTS: Void receipts or reverse credit notes before voiding this invoice",
          );
        }

        const [linkedCn] = await tx
          .select({ id: creditNotes.id })
          .from(creditNotes)
          .where(
            and(
              eq(creditNotes.organizationId, ctx.organizationId),
              eq(creditNotes.salesInvoiceId, invoice.id),
            ),
          )
          .limit(1);
        if (linkedCn) {
          throw new ConflictError(
            "INVOICE_HAS_CREDIT_NOTES: Cannot void an invoice that has linked credit notes",
          );
        }

        const [activeIrn] = await tx
          .select({ id: gstEinvoiceRecords.id })
          .from(gstEinvoiceRecords)
          .where(
            and(
              eq(gstEinvoiceRecords.organizationId, ctx.organizationId),
              eq(gstEinvoiceRecords.documentType, "SALES_INVOICE"),
              eq(gstEinvoiceRecords.documentId, invoice.id),
              eq(gstEinvoiceRecords.status, "GENERATED"),
            ),
          )
          .limit(1);
        if (activeIrn) {
          throw new ConflictError(
            "INVOICE_HAS_ACTIVE_IRN: Cancel the E-Invoice IRN before voiding this invoice",
          );
        }

        const [activeEwb] = await tx
          .select({ id: gstEwayBills.id })
          .from(gstEwayBills)
          .where(
            and(
              eq(gstEwayBills.organizationId, ctx.organizationId),
              eq(gstEwayBills.documentType, "SALES_INVOICE"),
              eq(gstEwayBills.documentId, invoice.id),
              eq(gstEwayBills.status, "GENERATED"),
            ),
          )
          .limit(1);
        if (activeEwb) {
          throw new ConflictError(
            "INVOICE_HAS_ACTIVE_EWAY_BILL: Cancel the E-Way Bill before voiding this invoice",
          );
        }

        if (!invoice.journalEntryId) {
          throw new ConflictError("Posted sales invoice is missing its journal entry reference");
        }

        // Reverse stock-out movements for inventory-tracked lines.
        const stockOuts = await tx
          .select()
          .from(stockLedgerEntries)
          .where(
            and(
              eq(stockLedgerEntries.organizationId, ctx.organizationId),
              eq(stockLedgerEntries.sourceDocType, "SALES_INVOICE"),
              eq(stockLedgerEntries.sourceDocId, invoice.id),
            ),
          );
        for (const row of stockOuts) {
          await recordStockMovement(tx, {
            organizationId: ctx.organizationId,
            companyId: invoice.companyId,
            warehouseId: row.warehouseId,
            itemId: row.itemId,
            movementDate: input.voidDate,
            sourceDocType: "REVERSAL",
            sourceDocId: invoice.id,
            sourceLineId: row.id,
            qtyDelta: toDecimal(row.qtyDelta).negated(),
            unitCost: toDecimal(row.unitCost),
            createdByUserId: ctx.user.id,
          });
        }

        const reversal = await postReversingJournalForEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: invoice.companyId,
          branchId: invoice.branchId,
          originalJournalEntryId: invoice.journalEntryId,
          reversalDate: input.voidDate,
          reason: input.reason,
          sourceDocId: invoice.id,
          createdByUserId: ctx.user.id,
        });

        const [voided] = await tx
          .update(salesInvoices)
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
              eq(salesInvoices.organizationId, ctx.organizationId),
              eq(salesInvoices.id, invoice.id),
            ),
          )
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "sales_invoice.voided",
          entityType: "sales_invoice",
          entityId: invoice.id,
          requestId,
          metadata: {
            invoiceNumber: invoice.invoiceNumber,
            reversalJournalEntryId: reversal.journalEntryId,
            reversalEntryNumber: reversal.entryNumber,
            voidDate: input.voidDate,
            reason: input.reason,
          },
        });

        return {
          resourceId: invoice.id,
          result: {
            invoiceId: voided!.id,
            invoiceNumber: voided!.invoiceNumber,
            status: voided!.status,
            reversalJournalEntryId: reversal.journalEntryId,
            reversalEntryNumber: reversal.entryNumber,
          },
        };
      },
    }),
  );
}
