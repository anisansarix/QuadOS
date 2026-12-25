import { and, asc, eq, ne, sql } from "drizzle-orm";

import {
  buildNicEinvoiceV11Payload,
  buildNicEwayBillPayload,
  evaluateEinvoiceReadiness,
  evaluateEinvoiceReportingWindow,
  evaluateEwayBillAdvisory,
  extractAddressField,
  GST_COMPLIANCE_DISCLAIMER,
  type ComplianceDocumentInput,
  type ComplianceDocumentType,
  type TransportMode,
  type VehicleType,
} from "@/lib/gst-compliance";
import type {
  CancelEinvoiceInput,
  CancelEwayBillInput,
  ComplianceDocumentLookup,
  RecordEinvoiceInput,
  SaveEwayBillInput,
} from "@/modules/compliance/schemas";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { getGspComplianceProvider } from "@/server/compliance/gsp-adapter";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  creditNoteLines,
  creditNotes,
  gstEinvoiceRecords,
  gstEwayBills,
  parties,
  salesInvoiceLines,
  salesInvoices,
} from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";
import { withIdempotency } from "@/server/finance/idempotency";
import { ConflictError, NotFoundError, ValidationError } from "@/server/http/errors";

function sanitizeFilename(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "compliance";
}

function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function parseTimestamp(raw: string | null | undefined): Date | null {
  if (!raw || raw.trim().length === 0) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw new ValidationError(`Invalid timestamp: ${raw}`);
  }
  return d;
}

async function loadComplianceDocumentInput(
  tx: TenantTransaction,
  organizationId: string,
  documentType: ComplianceDocumentType,
  documentId: string,
): Promise<{ companyId: string; input: ComplianceDocumentInput }> {
  if (documentType === "SALES_INVOICE") {
    const [invoice] = await tx
      .select()
      .from(salesInvoices)
      .where(
        and(eq(salesInvoices.organizationId, organizationId), eq(salesInvoices.id, documentId)),
      )
      .limit(1);
    if (!invoice) throw new NotFoundError("Sales invoice not found");

    const [company] = await tx
      .select({ name: companies.name, legalName: companies.legalName })
      .from(companies)
      .where(and(eq(companies.organizationId, organizationId), eq(companies.id, invoice.companyId)))
      .limit(1);
    const [branch] = await tx
      .select()
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.id, invoice.branchId)))
      .limit(1);
    const lines = await tx
      .select()
      .from(salesInvoiceLines)
      .where(
        and(
          eq(salesInvoiceLines.organizationId, organizationId),
          eq(salesInvoiceLines.salesInvoiceId, invoice.id),
        ),
      )
      .orderBy(asc(salesInvoiceLines.lineNumber));

    return {
      companyId: invoice.companyId,
      input: {
        documentType,
        documentNumber: invoice.invoiceNumber,
        documentDate: invoice.invoiceDate,
        status: invoice.status,
        supplyType: invoice.supplyType,
        placeOfSupplyStateCode: invoice.placeOfSupplyStateCode,
        subtotal: invoice.subtotal,
        totalDiscount: invoice.totalDiscount,
        totalTaxable: invoice.totalTaxable,
        totalCgst: invoice.totalCgst,
        totalSgst: invoice.totalSgst,
        totalIgst: invoice.totalIgst,
        totalCess: invoice.totalCess,
        roundOff: invoice.roundOff,
        grandTotal: invoice.grandTotal,
        seller: {
          legalName: company?.legalName ?? company?.name ?? "Supplier",
          tradeName: company?.name ?? null,
          gstin: invoice.supplierGstin ?? branch?.gstin ?? null,
          stateCode: invoice.supplierStateCode ?? branch?.stateCode ?? "24",
          addressLine1: branch?.addressLine1 ?? null,
          addressLine2: branch?.addressLine2 ?? null,
          location: branch?.city ?? null,
          pincode: branch?.pincode ?? null,
        },
        buyer: {
          legalName: invoice.customerName,
          gstin: invoice.customerGstin,
          stateCode: invoice.customerStateCode ?? invoice.placeOfSupplyStateCode,
          addressLine1: extractAddressField(invoice.billingAddress, ["line1", "addressLine1"]),
          addressLine2: extractAddressField(invoice.billingAddress, ["line2", "addressLine2"]),
          location: extractAddressField(invoice.billingAddress, ["city", "location"]),
          pincode: extractAddressField(invoice.billingAddress, ["pincode", "pin", "postalCode"]),
        },
        lines,
      },
    };
  }

  const [cn] = await tx
    .select()
    .from(creditNotes)
    .where(and(eq(creditNotes.organizationId, organizationId), eq(creditNotes.id, documentId)))
    .limit(1);
  if (!cn) throw new NotFoundError("Credit note not found");

  const [company] = await tx
    .select({ name: companies.name, legalName: companies.legalName })
    .from(companies)
    .where(and(eq(companies.organizationId, organizationId), eq(companies.id, cn.companyId)))
    .limit(1);
  const [branch] = await tx
    .select()
    .from(branches)
    .where(and(eq(branches.organizationId, organizationId), eq(branches.id, cn.branchId)))
    .limit(1);
  const [customer] = await tx
    .select()
    .from(parties)
    .where(and(eq(parties.organizationId, organizationId), eq(parties.id, cn.customerId)))
    .limit(1);
  const lines = await tx
    .select()
    .from(creditNoteLines)
    .where(
      and(
        eq(creditNoteLines.organizationId, organizationId),
        eq(creditNoteLines.creditNoteId, cn.id),
      ),
    )
    .orderBy(asc(creditNoteLines.lineNumber));

  return {
    companyId: cn.companyId,
    input: {
      documentType,
      documentNumber: cn.creditNoteNumber,
      documentDate: cn.creditNoteDate,
      status: cn.status,
      supplyType: cn.supplyType,
      placeOfSupplyStateCode: cn.placeOfSupplyStateCode,
      subtotal: cn.subtotal,
      totalDiscount: cn.totalDiscount,
      totalTaxable: cn.totalTaxable,
      totalCgst: cn.totalCgst,
      totalSgst: cn.totalSgst,
      totalIgst: cn.totalIgst,
      totalCess: cn.totalCess,
      roundOff: cn.roundOff,
      grandTotal: cn.grandTotal,
      seller: {
        legalName: company?.legalName ?? company?.name ?? "Supplier",
        tradeName: company?.name ?? null,
        gstin: branch?.gstin ?? null,
        stateCode: branch?.stateCode ?? "24",
        addressLine1: branch?.addressLine1 ?? null,
        addressLine2: branch?.addressLine2 ?? null,
        location: branch?.city ?? null,
        pincode: branch?.pincode ?? null,
      },
      buyer: {
        legalName: customer?.legalName ?? customer?.name ?? "Customer",
        gstin: customer?.gstin ?? null,
        stateCode: customer?.stateCode ?? cn.placeOfSupplyStateCode,
        addressLine1: extractAddressField(customer?.billingAddress, ["line1", "addressLine1"]),
        addressLine2: extractAddressField(customer?.billingAddress, ["line2", "addressLine2"]),
        location: extractAddressField(customer?.billingAddress, ["city", "location"]),
        pincode: extractAddressField(customer?.billingAddress, ["pincode", "pin", "postalCode"]),
      },
      lines,
    },
  };
}

export async function getDocumentComplianceStatus(
  ctx: TenantContext,
  lookup: ComplianceDocumentLookup,
) {
  authorize(ctx, "sales:read");
  const gsp = getGspComplianceProvider();

  return withTenantTx(ctx.organizationId, async (tx) => {
    const { companyId, input } = await loadComplianceDocumentInput(
      tx,
      ctx.organizationId,
      lookup.documentType,
      lookup.documentId,
    );

    const [einvoice] = await tx
      .select()
      .from(gstEinvoiceRecords)
      .where(
        and(
          eq(gstEinvoiceRecords.organizationId, ctx.organizationId),
          eq(gstEinvoiceRecords.companyId, companyId),
          eq(gstEinvoiceRecords.documentType, lookup.documentType),
          eq(gstEinvoiceRecords.documentId, lookup.documentId),
        ),
      )
      .limit(1);

    const [ewayBill] = await tx
      .select()
      .from(gstEwayBills)
      .where(
        and(
          eq(gstEwayBills.organizationId, ctx.organizationId),
          eq(gstEwayBills.companyId, companyId),
          eq(gstEwayBills.documentType, lookup.documentType),
          eq(gstEwayBills.documentId, lookup.documentId),
        ),
      )
      .limit(1);

    return {
      einvoice: einvoice ?? null,
      ewayBill: ewayBill ?? null,
      readiness: evaluateEinvoiceReadiness(input),
      reportingWindow: evaluateEinvoiceReportingWindow(
        input.documentDate,
        einvoice?.status === "GENERATED",
      ),
      ewayBillAdvisory: evaluateEwayBillAdvisory(input),
      gspProvider: {
        providerName: gsp.providerName,
        isLiveConfigured: gsp.isLiveConfigured,
      },
      disclaimer: GST_COMPLIANCE_DISCLAIMER,
    };
  });
}

export async function exportNicEinvoiceJson(ctx: TenantContext, lookup: ComplianceDocumentLookup) {
  authorize(ctx, "sales:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const { input } = await loadComplianceDocumentInput(
      tx,
      ctx.organizationId,
      lookup.documentType,
      lookup.documentId,
    );
    if (input.status !== "POSTED") {
      throw new ConflictError("E-Invoice NIC JSON can only be exported for POSTED documents");
    }
    const readiness = evaluateEinvoiceReadiness(input);
    if (!readiness.eligible) {
      throw new ValidationError("Document is not eligible for NIC v1.1 E-Invoice JSON export", {
        issues: readiness.issues,
      });
    }
    const payload = buildNicEinvoiceV11Payload(input);
    const filename = `nic-einvoice-v11-${sanitizeFilename(input.documentNumber ?? lookup.documentId)}.json`;
    return { payload, filename };
  });
}

export async function recordEinvoiceAcknowledgement(
  ctx: TenantContext,
  input: RecordEinvoiceInput,
  idempotencyKey: string,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  return withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "einvoice.record",
      idempotencyKey,
      payload: input,
      responseStatus: 200,
      execute: async () => {
        const { companyId, input: docInput } = await loadComplianceDocumentInput(
          tx,
          ctx.organizationId,
          input.documentType,
          input.documentId,
        );
        if (docInput.status !== "POSTED") {
          throw new ConflictError("IRN can only be recorded for POSTED documents");
        }

        const ackDate = parseTimestamp(input.ackDate);
        if (!ackDate) throw new ValidationError("Valid ackDate is required");

        const [existing] = await tx
          .select()
          .from(gstEinvoiceRecords)
          .where(
            and(
              eq(gstEinvoiceRecords.organizationId, ctx.organizationId),
              eq(gstEinvoiceRecords.companyId, companyId),
              eq(gstEinvoiceRecords.documentType, input.documentType),
              eq(gstEinvoiceRecords.documentId, input.documentId),
            ),
          )
          .for("update")
          .limit(1);

        if (existing && existing.status === "GENERATED") {
          throw new ConflictError(
            "An active IRN is already recorded for this document. Cancel it first before recording a replacement.",
          );
        }

        const [dupIrn] = await tx
          .select({ id: gstEinvoiceRecords.id })
          .from(gstEinvoiceRecords)
          .where(
            and(
              eq(gstEinvoiceRecords.organizationId, ctx.organizationId),
              eq(gstEinvoiceRecords.companyId, companyId),
              eq(gstEinvoiceRecords.irn, input.irn),
              ...(existing ? [ne(gstEinvoiceRecords.id, existing.id)] : []),
            ),
          )
          .limit(1);
        if (dupIrn) {
          throw new ConflictError(
            "DUPLICATE_IRN: This IRN is already assigned to another document",
          );
        }

        const snapshot = buildNicEinvoiceV11Payload(docInput) as unknown as Record<string, unknown>;

        try {
          const [saved] = existing
            ? await tx
                .update(gstEinvoiceRecords)
                .set({
                  status: "GENERATED",
                  irn: input.irn,
                  ackNumber: input.ackNumber,
                  ackDate,
                  signedQrCode: input.signedQrCode,
                  signedInvoiceJwt: input.signedInvoiceJwt ?? null,
                  irpProvider: input.irpProvider,
                  cancelReasonCode: null,
                  cancelRemarks: null,
                  cancelledAt: null,
                  lastPayloadSnapshot: snapshot,
                  updatedAt: sql`NOW()`,
                })
                .where(
                  and(
                    eq(gstEinvoiceRecords.organizationId, ctx.organizationId),
                    eq(gstEinvoiceRecords.id, existing.id),
                  ),
                )
                .returning()
            : await tx
                .insert(gstEinvoiceRecords)
                .values({
                  organizationId: ctx.organizationId,
                  companyId,
                  documentType: input.documentType,
                  documentId: input.documentId,
                  status: "GENERATED",
                  irn: input.irn,
                  ackNumber: input.ackNumber,
                  ackDate,
                  signedQrCode: input.signedQrCode,
                  signedInvoiceJwt: input.signedInvoiceJwt ?? null,
                  irpProvider: input.irpProvider,
                  lastPayloadSnapshot: snapshot,
                  createdByUserId: ctx.user.id,
                })
                .returning();

          await recordAuditLog(tx, {
            organizationId: ctx.organizationId,
            actorUserId: ctx.user.id,
            action: "einvoice.recorded",
            entityType: "gst_einvoice_record",
            entityId: saved!.id,
            requestId,
            metadata: {
              documentType: input.documentType,
              documentId: input.documentId,
              irn: saved!.irn,
              ackNumber: saved!.ackNumber,
            },
          });

          return { resourceId: saved!.id, result: saved! };
        } catch (err) {
          if (isUniqueViolation(err)) {
            throw new ConflictError("DUPLICATE_IRN");
          }
          throw err;
        }
      },
    }),
  );
}

export async function cancelEinvoiceRecord(
  ctx: TenantContext,
  input: CancelEinvoiceInput,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const { companyId } = await loadComplianceDocumentInput(
      tx,
      ctx.organizationId,
      input.documentType,
      input.documentId,
    );

    const [existing] = await tx
      .select()
      .from(gstEinvoiceRecords)
      .where(
        and(
          eq(gstEinvoiceRecords.organizationId, ctx.organizationId),
          eq(gstEinvoiceRecords.companyId, companyId),
          eq(gstEinvoiceRecords.documentType, input.documentType),
          eq(gstEinvoiceRecords.documentId, input.documentId),
        ),
      )
      .for("update")
      .limit(1);

    if (!existing || existing.status !== "GENERATED") {
      throw new ConflictError("No active GENERATED E-Invoice record found to cancel");
    }

    const [updated] = await tx
      .update(gstEinvoiceRecords)
      .set({
        status: "CANCELLED",
        cancelReasonCode: input.cancelReasonCode,
        cancelRemarks: input.cancelRemarks,
        cancelledAt: sql`NOW()`,
        updatedAt: sql`NOW()`,
      })
      .where(
        and(
          eq(gstEinvoiceRecords.organizationId, ctx.organizationId),
          eq(gstEinvoiceRecords.id, existing.id),
        ),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "einvoice.cancelled",
      entityType: "gst_einvoice_record",
      entityId: updated!.id,
      requestId,
      metadata: {
        documentType: input.documentType,
        documentId: input.documentId,
        cancelReasonCode: input.cancelReasonCode,
      },
    });

    return updated!;
  });
}

export async function saveEwayBillDetails(
  ctx: TenantContext,
  input: SaveEwayBillInput,
  requestId?: string,
) {
  authorize(ctx, "sales:write");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const { companyId, input: docInput } = await loadComplianceDocumentInput(
      tx,
      ctx.organizationId,
      input.documentType,
      input.documentId,
    );
    if (docInput.status !== "POSTED") {
      throw new ConflictError("E-Way Bill details can only be saved for POSTED documents");
    }

    const ewayBillNumber = input.ewayBillNumber?.trim() || null;
    const status = ewayBillNumber ? "GENERATED" : "DRAFT";
    const ewayBillDate = parseTimestamp(input.ewayBillDate);
    const validUntil = parseTimestamp(input.validUntil);

    const [existing] = await tx
      .select()
      .from(gstEwayBills)
      .where(
        and(
          eq(gstEwayBills.organizationId, ctx.organizationId),
          eq(gstEwayBills.companyId, companyId),
          eq(gstEwayBills.documentType, input.documentType),
          eq(gstEwayBills.documentId, input.documentId),
        ),
      )
      .for("update")
      .limit(1);

    if (ewayBillNumber) {
      const [dup] = await tx
        .select({ id: gstEwayBills.id })
        .from(gstEwayBills)
        .where(
          and(
            eq(gstEwayBills.organizationId, ctx.organizationId),
            eq(gstEwayBills.companyId, companyId),
            eq(gstEwayBills.ewayBillNumber, ewayBillNumber),
            ...(existing ? [ne(gstEwayBills.id, existing.id)] : []),
          ),
        )
        .limit(1);
      if (dup) {
        throw new ConflictError("DUPLICATE_EWAY_BILL_NUMBER");
      }
    }

    const { payload } = buildNicEwayBillPayload(docInput, {
      supplyType: input.supplyType,
      subSupplyType: input.subSupplyType,
      transportMode: input.transportMode,
      distanceKm: input.distanceKm,
      transporterId: input.transporterId ?? null,
      transporterName: input.transporterName ?? null,
      transportDocNumber: input.transportDocNumber ?? null,
      transportDocDate: input.transportDocDate ?? null,
      vehicleNumber: input.vehicleNumber ?? null,
      vehicleType: input.vehicleType,
    });

    const values = {
      status,
      ewayBillNumber,
      ewayBillDate,
      validUntil,
      supplyType: input.supplyType,
      subSupplyType: input.subSupplyType,
      transportMode: input.transportMode,
      distanceKm: input.distanceKm,
      transporterId: input.transporterId ?? null,
      transporterName: input.transporterName ?? null,
      transportDocNumber: input.transportDocNumber ?? null,
      transportDocDate: input.transportDocDate ?? null,
      vehicleNumber: input.vehicleNumber ?? null,
      vehicleType: input.vehicleType,
      cancelReasonCode: null,
      cancelRemarks: null,
      cancelledAt: null,
      lastPayloadSnapshot: payload as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    };

    try {
      const [saved] = existing
        ? await tx
            .update(gstEwayBills)
            .set(values)
            .where(
              and(
                eq(gstEwayBills.organizationId, ctx.organizationId),
                eq(gstEwayBills.id, existing.id),
              ),
            )
            .returning()
        : await tx
            .insert(gstEwayBills)
            .values({
              organizationId: ctx.organizationId,
              companyId,
              documentType: input.documentType,
              documentId: input.documentId,
              ...values,
              createdByUserId: ctx.user.id,
            })
            .returning();

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "eway_bill.saved",
        entityType: "gst_eway_bill",
        entityId: saved!.id,
        requestId,
        metadata: {
          documentType: input.documentType,
          documentId: input.documentId,
          status: saved!.status,
          ewayBillNumber: saved!.ewayBillNumber,
        },
      });

      return saved!;
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("DUPLICATE_EWAY_BILL_NUMBER");
      }
      throw err;
    }
  });
}

export async function exportNicEwayBillJson(ctx: TenantContext, lookup: ComplianceDocumentLookup) {
  authorize(ctx, "sales:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const { companyId, input } = await loadComplianceDocumentInput(
      tx,
      ctx.organizationId,
      lookup.documentType,
      lookup.documentId,
    );
    if (input.status !== "POSTED") {
      throw new ConflictError("E-Way Bill JSON can only be exported for POSTED documents");
    }

    const [ewb] = await tx
      .select()
      .from(gstEwayBills)
      .where(
        and(
          eq(gstEwayBills.organizationId, ctx.organizationId),
          eq(gstEwayBills.companyId, companyId),
          eq(gstEwayBills.documentType, lookup.documentType),
          eq(gstEwayBills.documentId, lookup.documentId),
        ),
      )
      .limit(1);
    if (!ewb) {
      throw new NotFoundError("Save E-Way Bill transport details before exporting NIC EWB JSON");
    }

    const { payload } = buildNicEwayBillPayload(input, {
      supplyType: ewb.supplyType,
      subSupplyType: ewb.subSupplyType,
      transportMode: ewb.transportMode as TransportMode,
      distanceKm: ewb.distanceKm,
      transporterId: ewb.transporterId,
      transporterName: ewb.transporterName,
      transportDocNumber: ewb.transportDocNumber,
      transportDocDate: ewb.transportDocDate,
      vehicleNumber: ewb.vehicleNumber,
      vehicleType: ewb.vehicleType as VehicleType,
    });

    const filename = `nic-eway-bill-${sanitizeFilename(input.documentNumber ?? lookup.documentId)}.json`;
    return { payload, filename };
  });
}

export async function cancelEwayBillRecord(
  ctx: TenantContext,
  input: CancelEwayBillInput,
  requestId?: string,
) {
  authorize(ctx, "sales:post");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const { companyId } = await loadComplianceDocumentInput(
      tx,
      ctx.organizationId,
      input.documentType,
      input.documentId,
    );

    const [existing] = await tx
      .select()
      .from(gstEwayBills)
      .where(
        and(
          eq(gstEwayBills.organizationId, ctx.organizationId),
          eq(gstEwayBills.companyId, companyId),
          eq(gstEwayBills.documentType, input.documentType),
          eq(gstEwayBills.documentId, input.documentId),
        ),
      )
      .for("update")
      .limit(1);

    if (!existing || existing.status !== "GENERATED") {
      throw new ConflictError("No active GENERATED E-Way Bill found to cancel");
    }

    const [updated] = await tx
      .update(gstEwayBills)
      .set({
        status: "CANCELLED",
        cancelReasonCode: input.cancelReasonCode,
        cancelRemarks: input.cancelRemarks,
        cancelledAt: sql`NOW()`,
        updatedAt: sql`NOW()`,
      })
      .where(
        and(eq(gstEwayBills.organizationId, ctx.organizationId), eq(gstEwayBills.id, existing.id)),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "eway_bill.cancelled",
      entityType: "gst_eway_bill",
      entityId: updated!.id,
      requestId,
      metadata: {
        documentType: input.documentType,
        documentId: input.documentId,
        cancelReasonCode: input.cancelReasonCode,
      },
    });

    return updated!;
  });
}
