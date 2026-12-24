import Decimal from "decimal.js";
import { and, desc, eq, sql } from "drizzle-orm";

import type { RoundingMode } from "@/lib/gst";
import { MONEY_SCALE, toDecimal } from "@/lib/money";
import { getIndianFinancialYearLabel } from "@/lib/time";
import {
  assertWarehousesInCompany,
  resolveAndCalculateSalesLines,
  resolvePartyBranchCompany,
} from "@/modules/sales/document-calc";
import type { CreateCreditNoteInput, ListSalesQuery } from "@/modules/sales/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  companies,
  creditNoteLines,
  creditNotes,
  items,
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

    const lines = await tx
      .select()
      .from(creditNoteLines)
      .where(
        and(
          eq(creditNoteLines.organizationId, ctx.organizationId),
          eq(creditNoteLines.creditNoteId, creditNoteId),
        ),
      );
    return { ...note, lines };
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

    const { company, branch } = await resolvePartyBranchCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: invoice.companyId,
      branchId: invoice.branchId,
      customerId: invoice.customerId,
    });

    await assertWarehousesInCompany(tx, {
      organizationId: ctx.organizationId,
      companyId: invoice.companyId,
      warehouseIds: [input.warehouseId, ...input.lines.map((l) => l.warehouseId)],
    });

    const roundingMode = invoice.roundingMode as RoundingMode;
    const { resolvedLines, totals } = await resolveAndCalculateSalesLines(tx, {
      organizationId: ctx.organizationId,
      companyId: invoice.companyId,
      supplierStateCode: branch.stateCode,
      placeOfSupplyStateCode: invoice.placeOfSupplyStateCode,
      roundingMode,
      lines: input.lines,
    });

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
        resolvedLines.map((l) => ({
          organizationId: ctx.organizationId,
          creditNoteId: created!.id,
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

        const noteGrand = toDecimal(note.grandTotal);
        const currentBalance = toDecimal(invoice.balanceDue);
        if (noteGrand.gt(currentBalance)) {
          throw new ConflictError("Credit note amount exceeds invoice balance due");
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

        const invoiceLineRows = await tx
          .select({
            itemId: salesInvoiceLines.itemId,
            cogsUnitCost: salesInvoiceLines.cogsUnitCost,
          })
          .from(salesInvoiceLines)
          .where(
            and(
              eq(salesInvoiceLines.organizationId, ctx.organizationId),
              eq(salesInvoiceLines.salesInvoiceId, invoice.id),
            ),
          );
        const invoiceCostByItem = new Map<string, string>();
        for (const r of invoiceLineRows) {
          if (r.itemId && r.cogsUnitCost) invoiceCostByItem.set(r.itemId, r.cogsUnitCost);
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
            let unitCost = invoiceCostByItem.get(line.itemId);
            if (!unitCost) {
              const [itemRow] = await tx
                .select({ purchasePrice: items.purchasePrice })
                .from(items)
                .where(and(eq(items.organizationId, ctx.organizationId), eq(items.id, line.itemId)))
                .limit(1);
              unitCost = itemRow?.purchasePrice ?? "0.0000";
            }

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

        const nextCredited = toDecimal(invoice.creditedAmount).plus(noteGrand);
        const nextBalance = currentBalance.minus(noteGrand);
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

        const [posted] = await tx
          .update(creditNotes)
          .set({
            creditNoteNumber: seq.documentNumber,
            financialYear: seq.financialYear,
            status: "POSTED",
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
          },
        });

        return {
          resourceId: note.id,
          result: {
            creditNoteId: posted!.id,
            creditNoteNumber: posted!.creditNoteNumber!,
            journalEntryId: journal.journalEntryId,
            grandTotal: posted!.grandTotal,
            restockItems: posted!.restockItems,
            invoiceBalanceDue: nextBalance.toFixed(MONEY_SCALE),
          },
        };
      },
    }),
  );
}
