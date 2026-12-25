import { describe, expect, it } from "vitest";

import {
  buildNicEinvoiceV11Payload,
  buildNicEwayBillPayload,
  evaluateEinvoiceReadiness,
  evaluateEinvoiceReportingWindow,
  isValidEwayBillNumber,
  isValidIndianVehicleNumber,
  isValidIrn,
  type ComplianceDocumentInput,
} from "@/lib/gst-compliance";
import { computeGstinCheckDigit } from "@/lib/india";
import { UnconfiguredGspAdapter } from "@/server/compliance/gsp-adapter";

function makeGstin(prefix14: string): string {
  return `${prefix14}${computeGstinCheckDigit(prefix14)!}`;
}

const sampleInput: ComplianceDocumentInput = {
  documentType: "SALES_INVOICE",
  documentNumber: "INV/26-27/0001",
  documentDate: "2026-06-15",
  status: "POSTED",
  supplyType: "INTER_STATE",
  placeOfSupplyStateCode: "27",
  subtotal: "1000.0000",
  totalDiscount: "0.0000",
  totalTaxable: "1000.0000",
  totalCgst: "0.0000",
  totalSgst: "0.0000",
  totalIgst: "180.0000",
  totalCess: "0.0000",
  roundOff: "0.0000",
  grandTotal: "1180.0000",
  seller: {
    legalName: "QuadOS Traders Pvt Ltd",
    gstin: makeGstin("24ABCDE1234F1Z"),
    stateCode: "24",
    addressLine1: "SG Highway",
    location: "Ahmedabad",
    pincode: "380054",
  },
  buyer: {
    legalName: "Mumbai B2B Buyers",
    gstin: makeGstin("27ABCDE5678F1Z"),
    stateCode: "27",
    addressLine1: "Andheri East",
    location: "Mumbai",
    pincode: "400069",
  },
  lines: [
    {
      lineNumber: 1,
      itemType: "GOODS",
      description: "Precision Sensor",
      hsnSacCode: "8471",
      unitOfMeasure: "NOS",
      quantity: "2.0000",
      unitPrice: "500.0000",
      discountAmount: "0.0000",
      cgstPercent: "9.000",
      sgstPercent: "9.000",
      igstPercent: "18.000",
      cessPercent: "0.000",
      taxableAmount: "1000.0000",
      cgstAmount: "0.0000",
      sgstAmount: "0.0000",
      igstAmount: "180.0000",
      cessAmount: "0.0000",
      lineTotal: "1180.0000",
    },
  ],
};

describe("Indian GST E-Invoice v1.1 & E-Way Bill engine", () => {
  it("validates IRN (64-hex), EWB (12-digit), and Indian vehicle numbers", () => {
    expect(isValidIrn("a".repeat(64))).toBe(true);
    expect(isValidIrn("xyz")).toBe(false);
    expect(isValidEwayBillNumber("123456789012")).toBe(true);
    expect(isValidEwayBillNumber("12345")).toBe(false);
    expect(isValidIndianVehicleNumber("GJ-01-AB-1234")).toBe(true);
    expect(isValidIndianVehicleNumber("22BH1234AA")).toBe(true);
    expect(isValidIndianVehicleNumber("AB")).toBe(false);
  });

  it("evaluates E-Invoice readiness accurately", () => {
    expect(evaluateEinvoiceReadiness(sampleInput)).toEqual({ eligible: true, issues: [] });

    const missing = evaluateEinvoiceReadiness({
      ...sampleInput,
      status: "DRAFT",
      buyer: { ...sampleInput.buyer, gstin: null, pincode: null },
    });
    expect(missing.eligible).toBe(false);
    expect(missing.issues.length).toBeGreaterThanOrEqual(3);
  });

  it("builds deterministic NIC Schema v1.1 payload for Invoice & Credit Note", () => {
    const invPayload = buildNicEinvoiceV11Payload(sampleInput);
    expect(invPayload.Version).toBe("1.1");
    expect(invPayload.DocDtls).toEqual({ Typ: "INV", No: "INV/26-27/0001", Dt: "15/06/2026" });
    expect(invPayload.ItemList[0]?.IsServc).toBe("N");
    expect(invPayload.ValDtls.TotInvVal).toBe(1180);

    const cnPayload = buildNicEinvoiceV11Payload({
      ...sampleInput,
      documentType: "CREDIT_NOTE",
      lines: [{ ...sampleInput.lines[0]!, itemType: "SERVICE", hsnSacCode: "998314" }],
    });
    expect(cnPayload.DocDtls.Typ).toBe("CRN");
    expect(cnPayload.ItemList[0]?.IsServc).toBe("Y");
  });

  it("sets BuyerDtls.Pos from placeOfSupplyStateCode in Bill-To / Ship-To scenarios", () => {
    const billToShipToPayload = buildNicEinvoiceV11Payload({
      ...sampleInput,
      placeOfSupplyStateCode: "29", // Ship-To Karnataka while buyer is registered in Maharashtra (27)
    });
    expect(billToShipToPayload.BuyerDtls.Stcd).toBe("27");
    expect(billToShipToPayload.BuyerDtls.Pos).toBe("29");
  });

  it("builds NIC E-Way Bill payload with transport mode codes & ₹50,000 threshold advisory", () => {
    const res = buildNicEwayBillPayload(
      { ...sampleInput, grandTotal: "60000.0000" },
      {
        supplyType: "O",
        subSupplyType: "1",
        transportMode: "ROAD",
        distanceKm: 450,
        vehicleNumber: "GJ-01-AB-1234",
        vehicleType: "REGULAR",
      },
    );
    expect(res.advisory.isThresholdExceeded).toBe(true);
    expect(res.payload.transMode).toBe("1");
    expect(res.payload.vehicleNo).toBe("GJ01AB1234");
    expect(res.payload.vehicleType).toBe("R");
    expect(res.payload.docDate).toBe("15/06/2026");
  });

  it("UnconfiguredGspAdapter fails closed with GSP_PROVIDER_NOT_CONFIGURED", async () => {
    const adapter = new UnconfiguredGspAdapter();
    expect(adapter.isLiveConfigured).toBe(false);
    await expect(adapter.generateIrn()).rejects.toThrow("GSP_PROVIDER_NOT_CONFIGURED");
    await expect(adapter.cancelIrn()).rejects.toThrow("GSP_PROVIDER_NOT_CONFIGURED");
    await expect(adapter.generateEwayBill()).rejects.toThrow("GSP_PROVIDER_NOT_CONFIGURED");
    await expect(adapter.cancelEwayBill()).rejects.toThrow("GSP_PROVIDER_NOT_CONFIGURED");
  });

  it("evaluateEinvoiceReportingWindow flags 25–30 day warnings and >30 day overdue unless IRN generated", () => {
    expect(evaluateEinvoiceReportingWindow("2026-06-10", false, "2026-06-20").severity).toBe("ok");
    const warn = evaluateEinvoiceReportingWindow("2026-06-01", false, "2026-06-28");
    expect(warn.severity).toBe("warning");
    expect(warn.daysOld).toBe(27);
    const overdue = evaluateEinvoiceReportingWindow("2026-06-01", false, "2026-07-06");
    expect(overdue.severity).toBe("overdue");
    expect(overdue.daysOld).toBe(35);
    expect(evaluateEinvoiceReportingWindow("2026-06-01", true, "2026-07-06").severity).toBe("ok");
  });
});
