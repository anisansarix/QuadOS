import { and, asc, eq } from "drizzle-orm";

import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  branches,
  companies,
  gstEinvoiceRecords,
  gstEwayBills,
  salesInvoiceLines,
  salesInvoices,
} from "@/server/db/schema";
import { NotFoundError } from "@/server/http/errors";
import { buildGstInvoiceDocDefinition } from "@/server/pdf/gst-invoice.template";
import { defaultPdfRenderer, type PdfRenderer } from "@/server/pdf/renderer";

function sanitizePdfFilename(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${cleaned || "invoice"}.pdf`;
}

export async function generateSalesInvoicePdf(
  ctx: TenantContext,
  invoiceId: string,
  renderer: PdfRenderer = defaultPdfRenderer,
): Promise<{ buffer: Buffer; filename: string }> {
  authorize(ctx, "sales:read");
  return generateSalesInvoicePdfForTenant(ctx.organizationId, invoiceId, renderer);
}

/**
 * Tenant-scoped PDF generator reusable by authorized API routes AND trusted background
 * jobs that already hold a verified `organizationId` and execute strictly as `quados_app`.
 */
export async function generateSalesInvoicePdfForTenant(
  organizationId: string,
  invoiceId: string,
  renderer: PdfRenderer = defaultPdfRenderer,
): Promise<{ buffer: Buffer; filename: string }> {
  const payload = await withTenantTx(organizationId, async (tx) => {
    const [invoice] = await tx
      .select()
      .from(salesInvoices)
      .where(and(eq(salesInvoices.organizationId, organizationId), eq(salesInvoices.id, invoiceId)))
      .limit(1);

    if (!invoice) {
      throw new NotFoundError("Sales invoice not found");
    }

    const [company] = await tx
      .select({
        name: companies.name,
        legalName: companies.legalName,
        pan: companies.pan,
        pdfSettings: companies.pdfSettings,
      })
      .from(companies)
      .where(and(eq(companies.organizationId, organizationId), eq(companies.id, invoice.companyId)))
      .limit(1);

    if (!company) {
      throw new NotFoundError("Company not found");
    }

    const [branch] = await tx
      .select({
        name: branches.name,
        gstin: branches.gstin,
        stateCode: branches.stateCode,
        addressLine1: branches.addressLine1,
        addressLine2: branches.addressLine2,
        city: branches.city,
        pincode: branches.pincode,
      })
      .from(branches)
      .where(and(eq(branches.organizationId, organizationId), eq(branches.id, invoice.branchId)))
      .limit(1);

    if (!branch) {
      throw new NotFoundError("Branch not found");
    }

    const lines = await tx
      .select()
      .from(salesInvoiceLines)
      .where(
        and(
          eq(salesInvoiceLines.organizationId, organizationId),
          eq(salesInvoiceLines.salesInvoiceId, invoiceId),
        ),
      )
      .orderBy(asc(salesInvoiceLines.lineNumber));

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
          eq(gstEinvoiceRecords.organizationId, organizationId),
          eq(gstEinvoiceRecords.companyId, invoice.companyId),
          eq(gstEinvoiceRecords.documentType, "SALES_INVOICE"),
          eq(gstEinvoiceRecords.documentId, invoiceId),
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
          eq(gstEwayBills.organizationId, organizationId),
          eq(gstEwayBills.companyId, invoice.companyId),
          eq(gstEwayBills.documentType, "SALES_INVOICE"),
          eq(gstEwayBills.documentId, invoiceId),
          eq(gstEwayBills.status, "GENERATED"),
        ),
      )
      .limit(1);

    return {
      invoice,
      company,
      branch,
      lines,
      einvoice: einvoice ?? null,
      ewayBill: ewayBill ?? null,
    };
  });

  const docDefinition = buildGstInvoiceDocDefinition(
    {
      company: {
        name: payload.company.name,
        legalName: payload.company.legalName,
        pan: payload.company.pan,
      },
      branch: payload.branch,
      invoice: {
        invoiceNumber: payload.invoice.invoiceNumber,
        invoiceDate: payload.invoice.invoiceDate,
        dueDate: payload.invoice.dueDate,
        status: payload.invoice.status,
        supplyType: payload.invoice.supplyType,
        placeOfSupplyStateCode: payload.invoice.placeOfSupplyStateCode,
        customerName: payload.invoice.customerName,
        customerGstin: payload.invoice.customerGstin,
        customerStateCode: payload.invoice.customerStateCode,
        billingAddress: payload.invoice.billingAddress,
        shippingAddress: payload.invoice.shippingAddress,
        subtotal: payload.invoice.subtotal,
        totalDiscount: payload.invoice.totalDiscount,
        totalTaxable: payload.invoice.totalTaxable,
        totalCgst: payload.invoice.totalCgst,
        totalSgst: payload.invoice.totalSgst,
        totalIgst: payload.invoice.totalIgst,
        totalCess: payload.invoice.totalCess,
        totalTax: payload.invoice.totalTax,
        roundOff: payload.invoice.roundOff,
        grandTotal: payload.invoice.grandTotal,
        paidAmount: payload.invoice.paidAmount,
        creditedAmount: payload.invoice.creditedAmount,
        balanceDue: payload.invoice.balanceDue,
        hsnSummary: payload.invoice.hsnSummary,
        notes: payload.invoice.notes,
        terms: payload.invoice.terms,
      },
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
  const baseName = payload.invoice.invoiceNumber
    ? payload.invoice.invoiceNumber
    : `DRAFT-INV-${payload.invoice.id.slice(0, 8)}`;

  return { buffer, filename: sanitizePdfFilename(baseName) };
}
