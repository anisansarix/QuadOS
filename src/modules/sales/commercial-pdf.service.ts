import { and, asc, eq } from "drizzle-orm";

import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  creditNoteLines,
  creditNotes,
  gstEinvoiceRecords,
  gstEwayBills,
  parties,
  quotationLines,
  quotations,
  salesInvoices,
} from "@/server/db/schema";
import { NotFoundError } from "@/server/http/errors";
import {
  buildCreditNoteDocDefinition,
  buildQuotationDocDefinition,
} from "@/server/pdf/commercial-documents.template";
import { defaultPdfRenderer, type PdfRenderer } from "@/server/pdf/renderer";

function sanitizePdfFilename(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${cleaned || "document"}.pdf`;
}

function joinAddress(branch: {
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  pincode: string | null;
}): string {
  return [branch.addressLine1, branch.addressLine2, branch.city, branch.pincode]
    .filter(Boolean)
    .join(", ");
}

export async function generateQuotationPdf(
  ctx: TenantContext,
  quotationId: string,
  renderer: PdfRenderer = defaultPdfRenderer,
): Promise<{ buffer: Buffer; filename: string }> {
  authorize(ctx, "sales:read");

  const payload = await withTenantTx(ctx.organizationId, async (tx) => {
    const [quotation] = await tx
      .select()
      .from(quotations)
      .where(and(eq(quotations.organizationId, ctx.organizationId), eq(quotations.id, quotationId)))
      .limit(1);
    if (!quotation) throw new NotFoundError("Quotation not found");

    const [company] = await tx
      .select({
        name: companies.name,
        legalName: companies.legalName,
        pan: companies.pan,
        pdfSettings: companies.pdfSettings,
      })
      .from(companies)
      .where(
        and(
          eq(companies.organizationId, ctx.organizationId),
          eq(companies.id, quotation.companyId),
        ),
      )
      .limit(1);
    if (!company) throw new NotFoundError("Company not found");

    const [branch] = await tx
      .select()
      .from(branches)
      .where(
        and(eq(branches.organizationId, ctx.organizationId), eq(branches.id, quotation.branchId)),
      )
      .limit(1);
    if (!branch) throw new NotFoundError("Branch not found");

    const [customer] = await tx
      .select()
      .from(parties)
      .where(
        and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, quotation.customerId)),
      )
      .limit(1);
    if (!customer) throw new NotFoundError("Customer not found");

    const lines = await tx
      .select()
      .from(quotationLines)
      .where(
        and(
          eq(quotationLines.organizationId, ctx.organizationId),
          eq(quotationLines.quotationId, quotationId),
        ),
      )
      .orderBy(asc(quotationLines.lineNumber));

    return { quotation, company, branch, customer, lines };
  });

  const docDefinition = buildQuotationDocDefinition(
    {
      company: {
        name: payload.company.name,
        legalName: payload.company.legalName,
        pan: payload.company.pan,
        branchName: payload.branch.name,
        branchGstin: payload.branch.gstin,
        branchStateCode: payload.branch.stateCode,
        branchAddress: joinAddress(payload.branch),
      },
      customer: {
        name: payload.customer.name,
        gstin: payload.customer.gstin,
        stateCode: payload.customer.stateCode,
      },
      quotation: payload.quotation,
      lines: payload.lines,
    },
    payload.company.pdfSettings,
  );

  const buffer = await renderer.renderPdf(docDefinition);
  return { buffer, filename: sanitizePdfFilename(payload.quotation.quotationNumber) };
}

export async function generateCreditNotePdf(
  ctx: TenantContext,
  creditNoteId: string,
  renderer: PdfRenderer = defaultPdfRenderer,
): Promise<{ buffer: Buffer; filename: string }> {
  authorize(ctx, "sales:read");

  const payload = await withTenantTx(ctx.organizationId, async (tx) => {
    const [creditNote] = await tx
      .select()
      .from(creditNotes)
      .where(
        and(eq(creditNotes.organizationId, ctx.organizationId), eq(creditNotes.id, creditNoteId)),
      )
      .limit(1);
    if (!creditNote) throw new NotFoundError("Credit note not found");

    const [company] = await tx
      .select({
        name: companies.name,
        legalName: companies.legalName,
        pan: companies.pan,
        pdfSettings: companies.pdfSettings,
      })
      .from(companies)
      .where(
        and(
          eq(companies.organizationId, ctx.organizationId),
          eq(companies.id, creditNote.companyId),
        ),
      )
      .limit(1);
    if (!company) throw new NotFoundError("Company not found");

    const [branch] = await tx
      .select()
      .from(branches)
      .where(
        and(eq(branches.organizationId, ctx.organizationId), eq(branches.id, creditNote.branchId)),
      )
      .limit(1);
    if (!branch) throw new NotFoundError("Branch not found");

    const [customer] = await tx
      .select()
      .from(parties)
      .where(
        and(eq(parties.organizationId, ctx.organizationId), eq(parties.id, creditNote.customerId)),
      )
      .limit(1);
    if (!customer) throw new NotFoundError("Customer not found");

    const [originalInvoice] = await tx
      .select({
        invoiceNumber: salesInvoices.invoiceNumber,
        invoiceDate: salesInvoices.invoiceDate,
      })
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.organizationId, ctx.organizationId),
          eq(salesInvoices.id, creditNote.salesInvoiceId),
        ),
      )
      .limit(1);
    if (!originalInvoice) throw new NotFoundError("Parent sales invoice not found");

    const lines = await tx
      .select()
      .from(creditNoteLines)
      .where(
        and(
          eq(creditNoteLines.organizationId, ctx.organizationId),
          eq(creditNoteLines.creditNoteId, creditNoteId),
        ),
      )
      .orderBy(asc(creditNoteLines.lineNumber));

    const [einvoice] = await tx
      .select({
        irn: gstEinvoiceRecords.irn,
        ackNumber: gstEinvoiceRecords.ackNumber,
        ackDate: gstEinvoiceRecords.ackDate,
        signedQrCode: gstEinvoiceRecords.signedQrCode,
      })
      .from(gstEinvoiceRecords)
      .where(
        and(
          eq(gstEinvoiceRecords.organizationId, ctx.organizationId),
          eq(gstEinvoiceRecords.companyId, creditNote.companyId),
          eq(gstEinvoiceRecords.documentType, "CREDIT_NOTE"),
          eq(gstEinvoiceRecords.documentId, creditNoteId),
          eq(gstEinvoiceRecords.status, "GENERATED"),
        ),
      )
      .limit(1);

    const [ewayBill] = await tx
      .select({
        ewayBillNumber: gstEwayBills.ewayBillNumber,
        validUntil: gstEwayBills.validUntil,
        vehicleNumber: gstEwayBills.vehicleNumber,
      })
      .from(gstEwayBills)
      .where(
        and(
          eq(gstEwayBills.organizationId, ctx.organizationId),
          eq(gstEwayBills.companyId, creditNote.companyId),
          eq(gstEwayBills.documentType, "CREDIT_NOTE"),
          eq(gstEwayBills.documentId, creditNoteId),
          eq(gstEwayBills.status, "GENERATED"),
        ),
      )
      .limit(1);

    return {
      creditNote,
      company,
      branch,
      customer,
      originalInvoice,
      lines,
      einvoice: einvoice ?? null,
      ewayBill: ewayBill ?? null,
    };
  });

  const docDefinition = buildCreditNoteDocDefinition(
    {
      company: {
        name: payload.company.name,
        legalName: payload.company.legalName,
        pan: payload.company.pan,
        branchName: payload.branch.name,
        branchGstin: payload.branch.gstin,
        branchStateCode: payload.branch.stateCode,
        branchAddress: joinAddress(payload.branch),
      },
      customer: {
        name: payload.customer.name,
        gstin: payload.customer.gstin,
        stateCode: payload.customer.stateCode,
      },
      originalInvoice: payload.originalInvoice,
      creditNote: payload.creditNote,
      lines: payload.lines,
      compliance: {
        einvoice:
          payload.einvoice?.irn &&
          payload.einvoice.ackNumber &&
          payload.einvoice.ackDate &&
          payload.einvoice.signedQrCode
            ? {
                irn: payload.einvoice.irn,
                ackNumber: payload.einvoice.ackNumber,
                ackDate: payload.einvoice.ackDate.toISOString(),
                signedQrCode: payload.einvoice.signedQrCode,
              }
            : null,
        ewayBill: payload.ewayBill?.ewayBillNumber
          ? {
              ewayBillNumber: payload.ewayBill.ewayBillNumber,
              validUntil: payload.ewayBill.validUntil?.toISOString() ?? null,
              vehicleNumber: payload.ewayBill.vehicleNumber,
            }
          : null,
      },
    },
    payload.company.pdfSettings,
  );

  const buffer = await renderer.renderPdf(docDefinition);
  const baseName = payload.creditNote.creditNoteNumber
    ? payload.creditNote.creditNoteNumber
    : `DRAFT-CN-${payload.creditNote.id.slice(0, 8)}`;

  return { buffer, filename: sanitizePdfFilename(baseName) };
}
