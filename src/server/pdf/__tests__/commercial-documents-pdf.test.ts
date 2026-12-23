import { describe, expect, it } from "vitest";

import {
  buildCreditNoteDocDefinition,
  buildPurchaseOrderDocDefinition,
  buildQuotationDocDefinition,
} from "@/server/pdf/commercial-documents.template";
import { PdfMakeRenderer } from "@/server/pdf/renderer";

const baseCompany = {
  name: "QuadOS Traders",
  legalName: "QuadOS Traders Pvt Ltd",
  pan: "ABCDE1234F",
  branchName: "Ahmedabad HO",
  branchGstin: "24ABCDE1234F1Z5",
  branchStateCode: "24",
  branchAddress: "SG Highway, Ahmedabad, 380054",
};

const baseLine = {
  lineNumber: 1,
  itemType: "GOODS",
  description: "Industrial Brass Valve",
  hsnSacCode: "8481",
  unitOfMeasure: "NOS",
  quantity: "2.0000",
  unitPrice: "500.0000",
  discountAmount: "0.0000",
  taxableAmount: "1000.0000",
  cgstAmount: "90.0000",
  sgstAmount: "90.0000",
  igstAmount: "0.0000",
  cessAmount: "0.0000",
  lineTotal: "1180.0000",
};

describe("Commercial PDF templates (Quotation, Credit Note, Purchase Order)", () => {
  const renderer = new PdfMakeRenderer();

  it("renders valid %PDF- binary for Quotation (draft watermark, no UPI QR)", async () => {
    const def = buildQuotationDocDefinition(
      {
        company: baseCompany,
        customer: { name: "Acme Buyers", gstin: "24ABCDE5678F1Z9", stateCode: "24" },
        quotation: {
          quotationNumber: "QTN/26-27/0001",
          quotationDate: "2026-06-01",
          validUntil: "2026-06-30",
          status: "DRAFT",
          supplyType: "INTRA_STATE",
          placeOfSupplyStateCode: "24",
          subtotal: "1000.0000",
          totalDiscount: "0.0000",
          totalTaxable: "1000.0000",
          totalCgst: "90.0000",
          totalSgst: "90.0000",
          totalIgst: "0.0000",
          totalCess: "0.0000",
          roundOff: "0.0000",
          grandTotal: "1180.0000",
          notes: "Prices valid for 30 days",
          terms: "50% advance",
        },
        lines: [baseLine],
      },
      { accentColor: "#1D4ED8", showUpiQr: true, upiId: "merchant@okhdfcbank" },
    );

    expect(def.watermark).toBeTruthy();
    expect(JSON.stringify(def)).not.toContain("upi://pay");

    const buf = await renderer.renderPdf(def);
    expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buf.subarray(buf.length - 64).toString("ascii")).toContain("%%EOF");
    expect(buf.byteLength).toBeGreaterThan(2000);
  });

  it("renders valid %PDF- binary for posted Credit Note with original invoice ref", async () => {
    const def = buildCreditNoteDocDefinition({
      company: baseCompany,
      customer: { name: "Acme Buyers", gstin: "24ABCDE5678F1Z9", stateCode: "24" },
      originalInvoice: { invoiceNumber: "INV/26-27/0001", invoiceDate: "2026-06-01" },
      creditNote: {
        creditNoteNumber: "CN/26-27/0001",
        creditNoteDate: "2026-06-05",
        status: "POSTED",
        reason: "Price variance credit",
        restockItems: false,
        supplyType: "INTRA_STATE",
        placeOfSupplyStateCode: "24",
        subtotal: "1000.0000",
        totalDiscount: "0.0000",
        totalTaxable: "1000.0000",
        totalCgst: "90.0000",
        totalSgst: "90.0000",
        totalIgst: "0.0000",
        totalCess: "0.0000",
        roundOff: "0.0000",
        grandTotal: "1180.0000",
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
      },
      lines: [baseLine],
    });

    expect(def.watermark).toBeUndefined();
    const serialized = JSON.stringify(def);
    expect(serialized).toContain("INV/26-27/0001");
    expect(serialized).not.toContain("upi://pay");

    const buf = await renderer.renderPdf(def);
    expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buf.byteLength).toBeGreaterThan(2000);
  });

  it("renders valid %PDF- binary for Purchase Order with vendor & service columns", async () => {
    const def = buildPurchaseOrderDocDefinition({
      company: baseCompany,
      vendor: { name: "Mumbai Cloud Corp", gstin: "27ABCDE5678F1Z9", stateCode: "27" },
      deliveryWarehouseName: "Ahmedabad Central WH",
      order: {
        orderNumber: "PO/26-27/0001",
        orderDate: "2026-06-02",
        expectedDeliveryDate: "2026-06-15",
        status: "CONFIRMED",
        supplyType: "INTER_STATE",
        placeOfSupplyStateCode: "24",
        subtotal: "10000.0000",
        totalDiscount: "0.0000",
        totalTaxable: "10000.0000",
        totalCgst: "0.0000",
        totalSgst: "0.0000",
        totalIgst: "1800.0000",
        totalCess: "0.0000",
        roundOff: "0.0000",
        grandTotal: "11800.0000",
        notes: "Monthly SLA",
        terms: "Net 30",
      },
      lines: [
        {
          ...baseLine,
          itemType: "SERVICE",
          description: "ERP Hosting Service",
          hsnSacCode: "998314",
          quantity: "1.0000",
          unitPrice: "10000.0000",
          taxableAmount: "10000.0000",
          cgstAmount: "0.0000",
          sgstAmount: "0.0000",
          igstAmount: "1800.0000",
          lineTotal: "11800.0000",
        },
      ],
    });

    expect(def.watermark).toBeUndefined();
    const serialized = JSON.stringify(def);
    expect(serialized).toContain("To (Vendor)");
    expect(serialized).toContain("SAC");
    expect(serialized).not.toContain("upi://pay");

    const buf = await renderer.renderPdf(def);
    expect(buf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(buf.byteLength).toBeGreaterThan(2000);
  });
});
