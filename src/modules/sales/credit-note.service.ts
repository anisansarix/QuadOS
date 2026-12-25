import Decimal from "decimal.js";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";

import { calculateDocumentTaxes, type RoundingMode, type TaxType } from "@/lib/gst";
import { MONEY_SCALE, toDecimal } from "@/lib/money";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  assertWarehousesInCompany,
  resolvePartyBranchCompany,
} from "@/modules/sales/document-calc";
import type {
  ApplyCreditNoteInput,
  CreateCreditNoteInput,
  ListSalesQuery,
  RefundCreditNoteInput,
} from "@/modules/sales/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  creditNoteApplications,
  creditNoteLines,
  creditNotes,
  glAccounts,
  parties,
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
import { assertPostingDateAllowed } from "@/server/finance/period-lock";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import type { TenantTransaction } from "@/server/db/tenant";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

async function loadPostedCreditStats(
  tx: TenantTransaction,
  organizationId: string,
  salesInvoiceId: string,
) {
  const postedNotes = await tx
    .select({
      id: creditNotes.id,
      grandTotal: creditNotes.grandTotal,
    })
    .from(creditNotes)
    .where(
      and(
        eq(creditNotes.organizationId, organizationId),
        eq(creditNotes.salesInvoiceId, salesInvoiceId),
        eq(creditNotes.status, "POSTED"),
      ),
    );

  const creditedGrandTotal = postedNotes.reduce(
    (sum, n) => sum.plus(toDecimal(n.grandTotal)),
    new Decimal(0),
  );
  const creditedQtyByLine = new Map<string, Decimal>();
  const creditedTaxableByLine = new Map<string, Decimal>();

  if (postedNotes.length > 0) {
    const postedLines = await tx
      .select({
        salesInvoiceLineId: creditNoteLines.salesInvoiceLineId,
        quantity: creditNoteLines.quantity,
        taxableAmount: creditNoteLines.taxableAmount,
      })
      .from(creditNoteLines)
      .where(
        and(
          eq(creditNoteLines.organizationId, organizationId),
          inArray(
            creditNoteLines.creditNoteId,
            postedNotes.map((n) => n.id),
          ),
        ),
      );

    for (const pl of postedLines) {
      if (!pl.salesInvoiceLineId) continue;
      creditedQtyByLine.set(
        pl.salesInvoiceLineId,
        (creditedQtyByLine.get(pl.salesInvoiceLineId) ?? new Decimal(0)).plus(
          toDecimal(pl.quantity),
        ),
      );
      creditedTaxableByLine.set(
        pl.salesInvoiceLineId,
        (creditedTaxableByLine.get(pl.salesInvoiceLineId) ?? new Decimal(0)).plus(
          toDecimal(pl.taxableAmount),
        ),
      );
    }
  }

  return { creditedGrandTotal, creditedQtyByLine, creditedTaxableByLine };
}

export async function listCreditNotes(ctx: TenantContext, query: ListSalesQuery = {}) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(creditNotes.organizationId, ctx.organizationId)];
    if (query.companyId) conditions.push(eq(creditNotes.companyId, query.companyId));
    if (query.customerId) conditions.push(eq(creditNotes.customerId, query.customerId));
    if (query.status) conditions.push(eq(creditNotes.status, query.status));
    return tx
      .select()
      .from(creditNotes)
      .where(and(...conditions))
      .orderBy(desc(creditNotes.creditNoteDate), desc(creditNotes.createdAt));
  });
}

export async function getCreditNoteById(ctx: TenantContext, creditNoteId: string) {
  authorize(ctx, "sales:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [note] = await tx
      .select()
      .from(creditNotes)
      .where(
        and(eq(creditNotes.organizationId, ctx.organizationId), eq(creditNotes.id, creditNoteId)),
      )
      .limit(1);
    if (!note) throw new NotFoundError("Credit note not found");

    const [lines, applications, parentRows] = await Promise.all([
      tx
        .select()
        .from(creditNoteLines)
        .where(
          and(
            eq(creditNoteLines.organizationId, ctx.organizationId),
            eq(creditNoteLines.creditNoteId, creditNoteId),
          ),
        )
        .orderBy(asc(creditNoteLines.lineNumber)),
      tx
        .select()
        .from(creditNoteApplications)
        .where(
          and(
            eq(creditNoteApplications.organizationId, ctx.organizationId),
            eq(creditNoteApplications.creditNoteId, creditNoteId),
          ),
        )
        .orderBy(
          desc(creditNoteApplications.applicationDate),
          desc(creditNoteApplications.createdAt),
        ),
      tx
        .select({
          id: salesInvoices.id,
          invoiceNumber: salesInvoices.invoiceNumber,
          invoiceDate: salesInvoices.invoiceDate,
          grandTotal: salesInvoices.grandTotal,
          balanceDue: salesInvoices.balanceDue,
          paymentStatus: salesInvoices.paymentStatus,
        })
        .from(salesInvoices)
        .where(
          and(
            eq(salesInvoices.organizationId, ctx.organizationId),
            eq(salesInvoices.id, note.salesInvoiceId),
          ),
        )
        .limit(1),
    ]);
    return { ...note, lines, applications, parentInvoice: parentRows[0] ?? null };
  });
}

export async function createDraftCreditNote(
  ctx: TenantContext,
  input: CreateCreditNoteInput,
  requestId?: string,
) {
  authorize(ctx, "sales:write");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [invoice] = await tx
      .select()
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.organizationId, ctx.organizationId),
          eq(salesInvoices.id, input.salesInvoiceId),
        ),
      )
      .limit(1);

    if (!invoice) throw new NotFoundError("Parent sales invoice not found");
    if (invoice.status !== "POSTED") {
      throw new ConflictError("Credit notes can only be issued against POSTED invoices");
    }
    if (input.creditNoteDate < invoice.invoiceDate) {
      throw new ValidationError(
        "Credit note date cannot be earlier than the original invoice date",
      );
    }

    const seenLineIds = new Set<string>();
    for (const line of input.lines) {
      if (seenLineIds.has(line.salesInvoiceLineId)) {
        throw new ValidationError(
          `Duplicate salesInvoiceLineId in credit note: ${line.salesInvoiceLineId}`,
        );
      }
      seenLineIds.add(line.salesInvoiceLineId);
    }

    const { company, branch, customer } = await resolvePartyBranchCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: invoice.companyId,
      branchId: invoice.branchId,
      customerId: invoice.customerId,
    });

    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: invoice.companyId,
      warehouseIds: [input.warehouseId],
    });

    const originalLines = await tx
      .select()
      .from(salesInvoiceLines)
      .where(
        and(
          eq(salesInvoiceLines.organizationId, ctx.organizationId),
          eq(salesInvoiceLines.salesInvoiceId, invoice.id),
        ),
      );
    const originalById = new Map(originalLines.map((l) => [l.id, l]));

    const { creditedGrandTotal, creditedQtyByLine, creditedTaxableByLine } =
      await loadPostedCreditStats(tx, ctx.organizationId, invoice.id);

    const preparedMeta = input.lines.map((lineInput, index) => {
      const original = originalById.get(lineInput.salesInvoiceLineId);
      if (!original) {
        throw new NotFoundError(
          `Sales invoice line not found on invoice ${invoice.invoiceNumber}: ${lineInput.salesInvoiceLineId}`,
        );
      }

      const qty = toDecimal(lineInput.quantity).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
      const originalQty = toDecimal(original.quantity);
      const alreadyQty = creditedQtyByLine.get(original.id) ?? new Decimal(0);
      const remainingQty = originalQty.minus(alreadyQty);
      if (qty.gt(remainingQty)) {
        throw new ConflictError("CREDIT_NOTE_QTY_EXCEEDS_INVOICE_LINE", {
          salesInvoiceLineId: original.id,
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

      if (input.restockItems) {
        if (
          lineInput.unitPrice !== undefined &&
          !toDecimal(lineInput.unitPrice).equals(originalUnitPrice)
        ) {
          throw new ValidationError(
            "Unit price must match the original invoice line when restocking returned goods",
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
            "Credit note unit price cannot exceed the original invoice line unit price",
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
        salesInvoiceLineId: original.id,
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
        originalTaxable: toDecimal(original.taxableAmount),
        alreadyTaxable: creditedTaxableByLine.get(original.id) ?? new Decimal(0),
      };
    });

    const roundingMode = invoice.roundingMode as RoundingMode;
    const supplierStateCode = invoice.supplierStateCode ?? branch.stateCode;
    const totals = calculateDocumentTaxes({
      supplierStateCode,
      placeOfSupplyStateCode: invoice.placeOfSupplyStateCode,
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
        throw new ConflictError("CREDIT_NOTE_VALUE_EXCEEDS_INVOICE_LINE", {
          salesInvoiceLineId: m.salesInvoiceLineId,
          requestedTaxable: calc.taxableAmount,
          remainingTaxable: remainingTaxable.toFixed(MONEY_SCALE),
        });
      }
    }

    if (creditedGrandTotal.plus(toDecimal(totals.grandTotal)).gt(toDecimal(invoice.grandTotal))) {
      throw new ConflictError("CREDIT_NOTE_EXCEEDS_INVOICE_TOTAL", {
        invoiceGrandTotal: invoice.grandTotal,
        previouslyCreditedTotal: creditedGrandTotal.toFixed(MONEY_SCALE),
        requestedTotal: totals.grandTotal,
      });
    }

    const financialYear = getIndianFinancialYearLabel(
      input.creditNoteDate,
      company.financialYearStartMonth,
    );

    const [created] = await tx
      .insert(creditNotes)
      .values({
        organizationId: ctx.organizationId,
        companyId: invoice.companyId,
        branchId: invoice.branchId,
        salesInvoiceId: invoice.id,
        customerId: invoice.customerId,
        warehouseId: input.warehouseId ?? invoice.warehouseId ?? null,
        creditNoteDate: input.creditNoteDate,
        financialYear,
        reason: input.reason,
        status: "DRAFT",
        restockItems: input.restockItems,
        placeOfSupplyStateCode: invoice.placeOfSupplyStateCode,
        supplyType: totals.supplyType,
        roundingMode,
        supplierGstin: invoice.supplierGstin ?? branch.gstin ?? null,
        supplierStateCode,
        customerName: invoice.customerName ?? customer.name,
        customerGstin: invoice.customerGstin ?? customer.gstin ?? null,
        customerStateCode: invoice.customerStateCode ?? customer.stateCode,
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
      .insert(creditNoteLines)
      .values(
        preparedMeta.map((m, idx) => {
          const calc = totals.lines[idx]!;
          return {
            organizationId: ctx.organizationId,
            creditNoteId: created!.id,
            salesInvoiceLineId: m.salesInvoiceLineId,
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
          };
        }),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "credit_note.draft_created",
      entityType: "credit_note",
      entityId: created!.id,
      requestId,
      metadata: {
        salesInvoiceId: invoice.id,
        restockItems: input.restockItems,
        grandTotal: created!.grandTotal,
      },
    });

    return { ...created!, lines };
  });
}

export async function postCreditNote(
  ctx: TenantContext,
  creditNoteId: string,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "credit_note.post",
      idempotencyKey,
      payload: { creditNoteId },
      responseStatus: 200,
      execute: async () => {
        const [note] = await tx
          .select()
          .from(creditNotes)
          .where(
            and(
              eq(creditNotes.organizationId, ctx.organizationId),
              eq(creditNotes.id, creditNoteId),
            ),
          )
          .for("update")
          .limit(1);

        if (!note) throw new NotFoundError("Credit note not found");
        if (note.status === "POSTED") {
          throw new ConflictError("Credit note is already posted");
        }

        const [invoice] = await tx
          .select()
          .from(salesInvoices)
          .where(
            and(
              eq(salesInvoices.organizationId, ctx.organizationId),
              eq(salesInvoices.id, note.salesInvoiceId),
            ),
          )
          .for("update")
          .limit(1);

        if (!invoice || invoice.status !== "POSTED") {
          throw new ConflictError("Parent sales invoice must be POSTED");
        }
        if (note.creditNoteDate < invoice.invoiceDate) {
          throw new ValidationError(
            "Credit note date cannot be earlier than the original invoice date",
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
          .from(creditNoteLines)
          .where(
            and(
              eq(creditNoteLines.organizationId, ctx.organizationId),
              eq(creditNoteLines.creditNoteId, note.id),
            ),
          );

        const invoiceLineRows = await tx
          .select()
          .from(salesInvoiceLines)
          .where(
            and(
              eq(salesInvoiceLines.organizationId, ctx.organizationId),
              eq(salesInvoiceLines.salesInvoiceId, invoice.id),
            ),
          );
        const invoiceLineById = new Map(invoiceLineRows.map((r) => [r.id, r]));

        // Re-validate cumulative line caps under lock to block concurrent draft-then-post bypass
        const { creditedGrandTotal, creditedQtyByLine, creditedTaxableByLine } =
          await loadPostedCreditStats(tx, ctx.organizationId, invoice.id);

        for (const line of lines) {
          if (!line.salesInvoiceLineId) {
            throw new ConflictError(
              "Credit note line is missing required link to original sales invoice line",
            );
          }
          const orig = invoiceLineById.get(line.salesInvoiceLineId);
          if (!orig) {
            throw new ConflictError("Linked sales invoice line no longer exists on parent invoice");
          }
          const nextQty = (creditedQtyByLine.get(orig.id) ?? new Decimal(0)).plus(
            toDecimal(line.quantity),
          );
          if (nextQty.gt(toDecimal(orig.quantity))) {
            throw new ConflictError("CREDIT_NOTE_QTY_EXCEEDS_INVOICE_LINE", {
              salesInvoiceLineId: orig.id,
              originalQty: orig.quantity,
              cumulativeQty: nextQty.toFixed(MONEY_SCALE),
            });
          }
          const nextTaxable = (creditedTaxableByLine.get(orig.id) ?? new Decimal(0)).plus(
            toDecimal(line.taxableAmount),
          );
          if (nextTaxable.gt(toDecimal(orig.taxableAmount))) {
            throw new ConflictError("CREDIT_NOTE_VALUE_EXCEEDS_INVOICE_LINE", {
              salesInvoiceLineId: orig.id,
              originalTaxable: orig.taxableAmount,
              cumulativeTaxable: nextTaxable.toFixed(MONEY_SCALE),
            });
          }
        }

        const noteGrand = toDecimal(note.grandTotal);
        if (creditedGrandTotal.plus(noteGrand).gt(toDecimal(invoice.grandTotal))) {
          throw new ConflictError("CREDIT_NOTE_EXCEEDS_INVOICE_TOTAL", {
            invoiceGrandTotal: invoice.grandTotal,
            previouslyCreditedTotal: creditedGrandTotal.toFixed(MONEY_SCALE),
            requestedTotal: note.grandTotal,
          });
        }

        const seq = await allocateDocumentNumber(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          branchId: note.branchId,
          documentType: "CREDIT_NOTE",
          documentDate: note.creditNoteDate,
        });

        let targetWarehouseId = note.warehouseId ?? invoice.warehouseId;
        if (!targetWarehouseId && note.restockItems && company.moduleFlags?.inventory) {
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

        let goodsTaxable = new Decimal(0);
        let serviceTaxable = new Decimal(0);
        let totalRestockCost = new Decimal(0);

        for (const line of lines) {
          if (line.itemType === "SERVICE") {
            serviceTaxable = serviceTaxable.plus(toDecimal(line.taxableAmount));
          } else {
            goodsTaxable = goodsTaxable.plus(toDecimal(line.taxableAmount));
          }

          if (
            note.restockItems &&
            company.moduleFlags?.inventory &&
            line.itemType === "GOODS" &&
            line.trackInventorySnapshot &&
            line.itemId
          ) {
            if (!targetWarehouseId) {
              throw new ConflictError("Warehouse is required when restockItems is enabled");
            }
            const linkedInvLine = line.salesInvoiceLineId
              ? invoiceLineById.get(line.salesInvoiceLineId)
              : undefined;
            const unitCost = linkedInvLine?.cogsUnitCost ?? "0.0000";

            const movement = await recordStockMovement(tx, {
              organizationId: ctx.organizationId,
              companyId: note.companyId,
              warehouseId: targetWarehouseId,
              itemId: line.itemId,
              movementDate: note.creditNoteDate,
              sourceDocType: "CREDIT_NOTE",
              sourceDocId: note.id,
              sourceLineId: line.id,
              qtyDelta: line.quantity,
              unitCost,
              createdByUserId: ctx.user.id,
            });
            totalRestockCost = totalRestockCost.plus(toDecimal(movement.valueDelta).abs());
            await tx
              .update(creditNoteLines)
              .set({ restockUnitCost: movement.unitCost })
              .where(
                and(
                  eq(creditNoteLines.organizationId, ctx.organizationId),
                  eq(creditNoteLines.id, line.id),
                ),
              );
          }
        }

        const requiredRoles = ["AR"];
        if (goodsTaxable.gt(0)) requiredRoles.push("SALES");
        if (serviceTaxable.gt(0)) requiredRoles.push("SERVICE_REVENUE");
        if (toDecimal(note.totalCgst).gt(0)) requiredRoles.push("CGST_OUTPUT");
        if (toDecimal(note.totalSgst).gt(0)) requiredRoles.push("SGST_OUTPUT");
        if (toDecimal(note.totalIgst).gt(0)) requiredRoles.push("IGST_OUTPUT");
        if (toDecimal(note.totalCess).gt(0)) requiredRoles.push("CESS_OUTPUT");
        if (!toDecimal(note.roundOff).isZero()) requiredRoles.push("ROUNDING_ADJUSTMENT");
        if (totalRestockCost.gt(0)) requiredRoles.push("INVENTORY", "COGS");

        const glMap = await resolveSystemGlAccounts(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          roles: requiredRoles,
        });

        const journalLinesInput: JournalLineInput[] = [
          {
            glAccountId: glMap.get("AR")!,
            partyId: note.customerId,
            credit: note.grandTotal,
            description: `Credit Note ${seq.documentNumber}`,
          },
        ];

        if (goodsTaxable.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SALES")!,
            debit: goodsTaxable.toFixed(MONEY_SCALE),
            description: `Sales reversal - ${seq.documentNumber}`,
          });
        }
        if (serviceTaxable.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SERVICE_REVENUE")!,
            debit: serviceTaxable.toFixed(MONEY_SCALE),
            description: `Service reversal - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(note.totalCgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CGST_OUTPUT")!,
            debit: note.totalCgst,
            description: `Output CGST reversal - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(note.totalSgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("SGST_OUTPUT")!,
            debit: note.totalSgst,
            description: `Output SGST reversal - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(note.totalIgst).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("IGST_OUTPUT")!,
            debit: note.totalIgst,
            description: `Output IGST reversal - ${seq.documentNumber}`,
          });
        }
        if (toDecimal(note.totalCess).gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("CESS_OUTPUT")!,
            debit: note.totalCess,
            description: `Output GST Cess reversal - ${seq.documentNumber}`,
          });
        }
        const roundOff = toDecimal(note.roundOff);
        if (roundOff.gt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("ROUNDING_ADJUSTMENT")!,
            debit: roundOff.toFixed(MONEY_SCALE),
            description: `Round off reversal - ${seq.documentNumber}`,
          });
        } else if (roundOff.lt(0)) {
          journalLinesInput.push({
            glAccountId: glMap.get("ROUNDING_ADJUSTMENT")!,
            credit: roundOff.abs().toFixed(MONEY_SCALE),
            description: `Round off reversal - ${seq.documentNumber}`,
          });
        }
        if (totalRestockCost.gt(0)) {
          journalLinesInput.push(
            {
              glAccountId: glMap.get("INVENTORY")!,
              debit: totalRestockCost.toFixed(MONEY_SCALE),
              description: `Inventory restock - ${seq.documentNumber}`,
            },
            {
              glAccountId: glMap.get("COGS")!,
              credit: totalRestockCost.toFixed(MONEY_SCALE),
              description: `COGS reversal - ${seq.documentNumber}`,
            },
          );
        }

        const journal = await postJournalEntry(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          branchId: note.branchId,
          entryDate: note.creditNoteDate,
          sourceDocType: "CREDIT_NOTE",
          sourceDocId: note.id,
          narration: `Posted Credit Note ${seq.documentNumber} against ${invoice.invoiceNumber}`,
          createdByUserId: ctx.user.id,
          lines: journalLinesInput,
        });

        // B3: Apply up to parent invoice balanceDue; remainder becomes customer credit balance
        const currentBalance = toDecimal(invoice.balanceDue);
        const appliedAmount = Decimal.min(noteGrand, currentBalance);
        const availableCreditAmount = noteGrand.minus(appliedAmount);
        const nextCredited = toDecimal(invoice.creditedAmount).plus(appliedAmount);
        const nextBalance = currentBalance.minus(appliedAmount);
        const nextPaymentStatus = nextBalance.isZero()
          ? "PAID"
          : nextCredited.gt(0) || toDecimal(invoice.paidAmount).gt(0)
            ? "PARTIALLY_PAID"
            : "UNPAID";

        await tx
          .update(salesInvoices)
          .set({
            creditedAmount: nextCredited.toFixed(MONEY_SCALE),
            balanceDue: nextBalance.toFixed(MONEY_SCALE),
            paymentStatus: nextPaymentStatus,
            updatedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(salesInvoices.organizationId, ctx.organizationId),
              eq(salesInvoices.id, invoice.id),
            ),
          );

        let snapCustomerName = note.customerName ?? invoice.customerName;
        let snapCustomerGstin =
          note.customerName !== null ? note.customerGstin : invoice.customerGstin;
        let snapCustomerStateCode = note.customerStateCode ?? invoice.customerStateCode;
        let snapSupplierGstin = note.supplierGstin ?? invoice.supplierGstin;
        let snapSupplierStateCode = note.supplierStateCode ?? invoice.supplierStateCode;

        if (!snapCustomerName || !snapSupplierStateCode) {
          const [cust] = await tx
            .select({ name: parties.name, gstin: parties.gstin, stateCode: parties.stateCode })
            .from(parties)
            .where(
              and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, note.customerId)),
            )
            .limit(1);
          const [br] = await tx
            .select({ gstin: branches.gstin, stateCode: branches.stateCode })
            .from(branches)
            .where(
              and(eq(branches.organizationId, ctx.organizationId), eq(branches.id, note.branchId)),
            )
            .limit(1);
          snapCustomerName = snapCustomerName ?? cust?.name ?? "";
          snapCustomerGstin = snapCustomerGstin ?? cust?.gstin ?? null;
          snapCustomerStateCode = snapCustomerStateCode ?? cust?.stateCode ?? null;
          snapSupplierGstin = snapSupplierGstin ?? br?.gstin ?? null;
          snapSupplierStateCode = snapSupplierStateCode ?? br?.stateCode ?? null;
        }

        const [posted] = await tx
          .update(creditNotes)
          .set({
            creditNoteNumber: seq.documentNumber,
            financialYear: seq.financialYear,
            status: "POSTED",
            appliedAmount: appliedAmount.toFixed(MONEY_SCALE),
            availableCreditAmount: availableCreditAmount.toFixed(MONEY_SCALE),
            customerName: snapCustomerName,
            customerGstin: snapCustomerGstin,
            customerStateCode: snapCustomerStateCode,
            supplierGstin: snapSupplierGstin,
            supplierStateCode: snapSupplierStateCode,
            journalEntryId: journal.journalEntryId,
            postedAt: sql`NOW()`,
            postedByUserId: ctx.user.id,
            updatedAt: sql`NOW()`,
          })
          .where(
            and(eq(creditNotes.organizationId, ctx.organizationId), eq(creditNotes.id, note.id)),
          )
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "credit_note.posted",
          entityType: "credit_note",
          entityId: note.id,
          requestId,
          metadata: {
            creditNoteNumber: seq.documentNumber,
            salesInvoiceId: invoice.id,
            restockItems: note.restockItems,
            grandTotal: posted!.grandTotal,
            appliedAmount: appliedAmount.toFixed(MONEY_SCALE),
            availableCreditAmount: availableCreditAmount.toFixed(MONEY_SCALE),
          },
        });

        return {
          resourceId: note.id,
          result: {
            creditNoteId: posted!.id,
            creditNoteNumber: posted!.creditNoteNumber!,
            journalEntryId: journal.journalEntryId,
            grandTotal: posted!.grandTotal,
            appliedAmount: appliedAmount.toFixed(MONEY_SCALE),
            availableCreditAmount: availableCreditAmount.toFixed(MONEY_SCALE),
            restockItems: posted!.restockItems,
            invoiceBalanceDue: nextBalance.toFixed(MONEY_SCALE),
          },
        };
      },
    }),
  );
}

export async function applyCreditNoteToInvoice(
  ctx: TenantContext,
  creditNoteId: string,
  input: ApplyCreditNoteInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "credit_note.apply",
      idempotencyKey,
      payload: { creditNoteId, ...input },
      responseStatus: 200,
      execute: async () => {
        const amount = toDecimal(input.amount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
        if (amount.lte(0)) {
          throw new ValidationError("Application amount must be greater than zero");
        }

        const [note] = await tx
          .select()
          .from(creditNotes)
          .where(
            and(
              eq(creditNotes.organizationId, ctx.organizationId),
              eq(creditNotes.id, creditNoteId),
            ),
          )
          .for("update")
          .limit(1);
        if (!note) throw new NotFoundError("Credit note not found");
        if (note.status !== "POSTED") {
          throw new ConflictError("Only POSTED credit notes can be applied to invoices");
        }

        const available = toDecimal(note.availableCreditAmount);
        if (amount.gt(available)) {
          throw new ConflictError(
            `Application amount (${amount.toFixed(MONEY_SCALE)}) exceeds available credit (${available.toFixed(MONEY_SCALE)})`,
          );
        }

        const [targetInvoice] = await tx
          .select()
          .from(salesInvoices)
          .where(
            and(
              eq(salesInvoices.organizationId, ctx.organizationId),
              eq(salesInvoices.id, input.targetSalesInvoiceId),
            ),
          )
          .for("update")
          .limit(1);
        if (!targetInvoice) throw new NotFoundError("Target sales invoice not found");
        if (targetInvoice.status !== "POSTED") {
          throw new ConflictError("Target sales invoice must be POSTED");
        }
        if (
          targetInvoice.companyId !== note.companyId ||
          targetInvoice.customerId !== note.customerId
        ) {
          throw new ValidationError(
            "Target invoice must belong to the same company and customer as the credit note",
          );
        }
        if (input.applicationDate < note.creditNoteDate) {
          throw new ValidationError("Application date cannot be earlier than the credit note date");
        }
        if (input.applicationDate < targetInvoice.invoiceDate) {
          throw new ValidationError(
            "Application date cannot be earlier than the target invoice date",
          );
        }

        await assertPostingDateAllowed(tx, {
          organizationId: ctx.organizationId,
          companyId: note.companyId,
          documentDate: input.applicationDate,
        });

        const targetBalance = toDecimal(targetInvoice.balanceDue);
        if (amount.gt(targetBalance)) {
          throw new ConflictError(
            `Application amount (${amount.toFixed(MONEY_SCALE)}) exceeds target invoice balance due (${targetBalance.toFixed(MONEY_SCALE)})`,
          );
        }

        const nextApplied = toDecimal(note.appliedAmount).plus(amount);
        const nextAvailable = available.minus(amount);
        const nextInvoiceCredited = toDecimal(targetInvoice.creditedAmount).plus(amount);
        const nextInvoiceBalance = targetBalance.minus(amount);
        const nextPaymentStatus = nextInvoiceBalance.isZero()
          ? "PAID"
          : nextInvoiceCredited.gt(0) || toDecimal(targetInvoice.paidAmount).gt(0)
            ? "PARTIALLY_PAID"
            : "UNPAID";

        await tx
          .update(creditNotes)
          .set({
            appliedAmount: nextApplied.toFixed(MONEY_SCALE),
            availableCreditAmount: nextAvailable.toFixed(MONEY_SCALE),
            updatedAt: sql`NOW()`,
          })
          .where(
            and(eq(creditNotes.organizationId, ctx.organizationId), eq(creditNotes.id, note.id)),
          );

        await tx
          .update(salesInvoices)
          .set({
            creditedAmount: nextInvoiceCredited.toFixed(MONEY_SCALE),
            balanceDue: nextInvoiceBalance.toFixed(MONEY_SCALE),
            paymentStatus: nextPaymentStatus,
            updatedAt: sql`NOW()`,
          })
          .where(
            and(
              eq(salesInvoices.organizationId, ctx.organizationId),
              eq(salesInvoices.id, targetInvoice.id),
            ),
          );

        const [app] = await tx
          .insert(creditNoteApplications)
          .values({
            organizationId: ctx.organizationId,
            companyId: note.companyId,
            branchId: targetInvoice.branchId,
            creditNoteId: note.id,
            applicationType: "INVOICE_OFFSET",
            targetSalesInvoiceId: targetInvoice.id,
            applicationDate: input.applicationDate,
            amount: amount.toFixed(MONEY_SCALE),
            notes: input.notes ?? null,
            createdByUserId: ctx.user.id,
          })
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          action: "credit_note.applied",
          entityType: "credit_note",
          entityId: note.id,
          requestId,
          metadata: {
            applicationId: app!.id,
            targetSalesInvoiceId: targetInvoice.id,
            amount: amount.toFixed(MONEY_SCALE),
            availableCreditRemaining: nextAvailable.toFixed(MONEY_SCALE),
          },
        });

        return {
          resourceId: app!.id,
          result: {
            applicationId: app!.id,
            creditNoteId: note.id,
            targetSalesInvoiceId: targetInvoice.id,
            amount: amount.toFixed(MONEY_SCALE),
            appliedAmount: nextApplied.toFixed(MONEY_SCALE),
            availableCreditAmount: nextAvailable.toFixed(MONEY_SCALE),
            targetInvoiceBalanceDue: nextInvoiceBalance.toFixed(MONEY_SCALE),
          },
        };
      },
    }),
  );
}

export async function refundCreditNote(
  ctx: TenantContext,
  creditNoteId: string,
  input: RefundCreditNoteInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "credit_note.refund",
      idempotencyKey,
      payload: { creditNoteId, ...input },
      responseStatus: 200,
      execute: async () => {
        const amount = toDecimal(input.amount).toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
        if (amount.lte(0)) {
          throw new ValidationError("Refund amount must be greater than zero");
        }

        const [note] = await tx
          .select()
          .from(creditNotes)
          .where(
            and(
              eq(creditNotes.organizationId, ctx.organizationId),
              eq(creditNotes.id, creditNoteId),
            ),
          )
          .for("update")
          .limit(1);
        if (!note) throw new NotFoundError("Credit note not found");
        if (note.status !== "POSTED") {
          throw new ConflictError("Only POSTED credit notes can be refunded");
        }
        if (input.refundDate < note.creditNoteDate) {
          throw new ValidationError("Refund date cannot be earlier than the credit note date");
        }

        const available = toDecimal(note.availableCreditAmount);
        if (amount.gt(available)) {
          throw new ConflictError(
            `Refund amount (${amount.toFixed(MONEY_SCALE)}) exceeds available credit (${available.toFixed(MONEY_SCALE)})`,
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

        const requiredRoles = ["AR"];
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
          sourceDocType: "CREDIT_NOTE",
          sourceDocId: note.id,
          narration: `Customer refund for Credit Note ${note.creditNoteNumber}`,
          createdByUserId: ctx.user.id,
          lines: [
            {
              glAccountId: glMap.get("AR")!,
              partyId: note.customerId,
              debit: amount.toFixed(MONEY_SCALE),
              description: `Refund for ${note.creditNoteNumber}`,
            },
            {
              glAccountId: refundAccountId,
              credit: amount.toFixed(MONEY_SCALE),
              description: `Refund payout for ${note.creditNoteNumber}`,
            },
          ],
        });

        const nextAvailable = available.minus(amount);
        await tx
          .update(creditNotes)
          .set({
            availableCreditAmount: nextAvailable.toFixed(MONEY_SCALE),
            updatedAt: sql`NOW()`,
          })
          .where(
            and(eq(creditNotes.organizationId, ctx.organizationId), eq(creditNotes.id, note.id)),
          );

        const [app] = await tx
          .insert(creditNoteApplications)
          .values({
            organizationId: ctx.organizationId,
            companyId: note.companyId,
            branchId: targetBranchId,
            creditNoteId: note.id,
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
          action: "credit_note.refunded",
          entityType: "credit_note",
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
            creditNoteId: note.id,
            journalEntryId: journal.journalEntryId,
            amount: amount.toFixed(MONEY_SCALE),
            availableCreditAmount: nextAvailable.toFixed(MONEY_SCALE),
          },
        };
      },
    }),
  );
}
