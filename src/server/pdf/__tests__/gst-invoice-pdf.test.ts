import { describe, expect, it } from "vitest";

import {
  buildGstInvoiceDocDefinition,
  type InvoicePdfData,
} from "@/server/pdf/gst-invoice.template";
import { PdfMakeRenderer } from "@/server/pdf/renderer";

function sampleData(overrides?: Partial<InvoicePdfData["invoice"]>): InvoicePdfData {
  return {
    company: {
      name: "Orbit Trading",
      legalName: "Orbit Trading Pvt Ltd",
      pan: "ABCDE1234F",
    },
    branch: {
      name: "Ahmedabad HO",
      gstin: "24ABCDE1234F1Z5",
      stateCode: "24",
      addressLine1: "12 SG Highway",
      addressLine2: null,
      city: "Ahmedabad",
      pincode: "380001",
    },
    invoice: {
      invoiceNumber: "INV/26-27/0001",
      invoiceDate: "2026-05-15",
      dueDate: "2026-06-14",
      status: "POSTED",
      supplyType: "INTRA_STATE",
      placeOfSupplyStateCode: "24",
      customerName: "Apex Buyers Pvt Ltd",
      customerGstin: "24AAPFU0939F1Z8",
      customerStateCode: "24",
      billingAddress: { line1: "45 CG Road", city: "Ahmedabad", pincode: "380009" },
      shippingAddress: null,
      subtotal: "1000.0000",
      totalDiscount: "0.0000",
      totalTaxable: "1000.0000",
      totalCgst: "90.0000",
      totalSgst: "90.0000",
      totalIgst: "0.0000",
      totalCess: "0.0000",
      totalTax: "180.0000",
      roundOff: "0.0000",
      grandTotal: "1180.0000",
      paidAmount: "0.0000",
      creditedAmount: "0.0000",
      balanceDue: "1180.0000",
      hsnSummary: [
        {
          hsnSacCode: "8481",
          taxType: "GST",
          ratePercent: "18.000",
          taxableAmount: "1000.0000",
          cgstAmount: "90.0000",
          sgstAmount: "90.0000",
          igstAmount: "0.0000",
          cessAmount: "0.0000",
          taxTotal: "180.0000",
        },
      ],
      notes: "Thank you for your business.",
      terms: "Payment due within 30 days.",
      ...overrides,
    },
    lines: [
      {
        lineNumber: 1,
        itemType: "GOODS",
        description: "Steel Valve",
        hsnSacCode: "8481",
        unitOfMeasure: "NOS",
        quantity: "2.0000",
        unitPrice: "500.0000",
        discountAmount: "0.0000",
        cgstPercent: "9.000",
        sgstPercent: "9.000",
        igstPercent: "18.000",
        cessPercent: "0.000",
        taxableAmount: "1000.0000",
        cgstAmount: "90.0000",
        sgstAmount: "90.0000",
        igstAmount: "0.0000",
        cessAmount: "0.0000",
        lineTotal: "1180.0000",
      },
    ],
  };
}

describe("GST Tax Invoice pdfmake template & binary renderer", () => {
  it("adapts columns dynamically for pure-service inter-state vs mixed intra-state invoices", () => {
    const serviceData = sampleData({
      supplyType: "INTER_STATE",
      placeOfSupplyStateCode: "27",
      totalCgst: "0.0000",
      totalSgst: "0.0000",
      totalIgst: "180.0000",
    });
    serviceData.lines = [
      {
        ...serviceData.lines[0]!,
        itemType: "SERVICE",
        description: "ERP Retainer",
        hsnSacCode: "998314",
        cgstAmount: "0.0000",
        sgstAmount: "0.0000",
        igstAmount: "180.0000",
      },
    ];

    const serviceJson = JSON.stringify(buildGstInvoiceDocDefinition(serviceData));
    expect(serviceJson).toContain('"text":"SAC"');
    expect(serviceJson).toContain('"text":"IGST"');
    expect(serviceJson).not.toContain('"text":"Qty"');
    expect(serviceJson).not.toContain('"text":"Unit"');

    const goodsJson = JSON.stringify(buildGstInvoiceDocDefinition(sampleData()));
    expect(goodsJson).toContain('"text":"HSN/SAC"');
    expect(goodsJson).toContain('"text":"Qty"');
    expect(goodsJson).toContain('"text":"CGST"');
    expect(goodsJson).toContain('"text":"SGST"');
  });

  it("adds DRAFT watermark only for draft invoices and UPI QR only when eligible", () => {
    const draftDef = buildGstInvoiceDocDefinition(
      sampleData({ status: "DRAFT", invoiceNumber: null }),
      { showUpiQr: true, upiId: "orbit@upi" },
    );
    expect(draftDef.watermark).toBeDefined();
    expect(JSON.stringify(draftDef)).not.toContain("upi://pay");

    const postedWithQr = buildGstInvoiceDocDefinition(sampleData({ status: "POSTED" }), {
      showUpiQr: true,
      upiId: "orbit@upi",
    });
    expect(postedWithQr.watermark).toBeUndefined();
    expect(JSON.stringify(postedWithQr)).toContain("upi://pay?pa=orbit%40upi");

    const postedPaidNoQr = buildGstInvoiceDocDefinition(
      sampleData({ status: "POSTED", balanceDue: "0.0000" }),
      { showUpiQr: true, upiId: "orbit@upi" },
    );
    expect(JSON.stringify(postedPaidNoQr)).not.toContain("upi://pay");
  });

  it("renders a real binary %PDF- buffer ending with %%EOF (> 2 KB)", async () => {
    const renderer = new PdfMakeRenderer();
    const docDef = buildGstInvoiceDocDefinition(sampleData(), {
      accentColor: "#1E40AF",
      showUpiQr: true,
      upiId: "orbit@upi",
      bankDetails: {
        bankName: "HDFC Bank",
        accountNumber: "50200012345678",
        ifscCode: "HDFC0001234",
      },
    });

    const buffer = await renderer.renderPdf(docDef);
    expect(buffer.byteLength).toBeGreaterThan(2048);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buffer.subarray(buffer.byteLength - 32).toString("ascii")).toContain("%%EOF");
  });

  it("renders IRN acknowledgement, native signed QR code, and E-Way Bill metadata on posted invoices only", async () => {
    const irn = "a".repeat(64);
    const signedQr = "eyJhbGciOiJSUzI1NiJ9.eyJkYXRhIjoic2lnbmVkLWlycC1xciJ9.sig";
    const postedData: InvoicePdfData = {
      ...sampleData({ status: "POSTED" }),
      compliance: {
        einvoice: {
          irn,
          ackNumber: "122310004567890",
          ackDate: "2026-05-15T10:30:00.000Z",
          signedQrCode: signedQr,
        },
        ewayBill: {
          ewayBillNumber: "123456789012",
          validUntil: "2026-05-17T18:29:00.000Z",
          vehicleNumber: "GJ01AB1234",
        },
      },
    };

    const postedDef = buildGstInvoiceDocDefinition(postedData);
    const postedJson = JSON.stringify(postedDef);
    expect(postedJson).toContain(`IRN: ${irn}`);
    expect(postedJson).toContain(`"qr":"${signedQr}"`);
    expect(postedJson).toContain("E-Way Bill #: 123456789012");
    expect(postedJson).toContain("Vehicle #: GJ01AB1234");

    const draftDef = buildGstInvoiceDocDefinition({
      ...postedData,
      invoice: { ...postedData.invoice, status: "DRAFT", invoiceNumber: null },
    });
    expect(JSON.stringify(draftDef)).not.toContain(`IRN: ${irn}`);
    expect(JSON.stringify(draftDef)).not.toContain(`"qr":"${signedQr}"`);

    const renderer = new PdfMakeRenderer();
    const buffer = await renderer.renderPdf(postedDef);
    expect(buffer.byteLength).toBeGreaterThan(2048);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buffer.subarray(buffer.byteLength - 32).toString("ascii")).toContain("%%EOF");
  });
});
