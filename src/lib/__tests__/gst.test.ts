import { describe, expect, it } from "vitest";

import { calculateDocumentTaxes, determineGstSupplyType, getB2clThresholdForDate } from "@/lib/gst";

describe("Pure Indian GST calculation engine (src/lib/gst.ts)", () => {
  it("determines INTRA_STATE vs INTER_STATE supply and rejects invalid state codes", () => {
    expect(determineGstSupplyType("24", "24")).toBe("INTRA_STATE");
    expect(determineGstSupplyType("24", "27")).toBe("INTER_STATE");
    expect(() => determineGstSupplyType("00", "27")).toThrow("Invalid supplier GST state code");
    expect(() => determineGstSupplyType("24", "99")).toThrow(
      "Invalid place of supply GST state code",
    );
  });

  it("splits intra-state 18% GST into 9% CGST + 9% SGST with zero IGST", () => {
    const result = calculateDocumentTaxes({
      supplierStateCode: "24",
      placeOfSupplyStateCode: "24",
      roundingMode: "exact_paise",
      lines: [
        {
          quantity: "2",
          unitPrice: "500.00",
          taxType: "GST",
          cgstPercent: "9",
          sgstPercent: "9",
          igstPercent: "18",
          hsnSacCode: "8471",
        },
      ],
    });

    expect(result.supplyType).toBe("INTRA_STATE");
    expect(result.totalTaxable).toBe("1000.0000");
    expect(result.totalCgst).toBe("90.0000");
    expect(result.totalSgst).toBe("90.0000");
    expect(result.totalIgst).toBe("0.0000");
    expect(result.totalTax).toBe("180.0000");
    expect(result.grandTotal).toBe("1180.0000");
    expect(result.roundOff).toBe("0.0000");
  });

  it("applies inter-state 18% GST as IGST with zero CGST/SGST", () => {
    const result = calculateDocumentTaxes({
      supplierStateCode: "24",
      placeOfSupplyStateCode: "27",
      roundingMode: "exact_paise",
      lines: [
        {
          quantity: "1",
          unitPrice: "1000.00",
          taxType: "GST",
          cgstPercent: "9",
          sgstPercent: "9",
          igstPercent: "18",
          hsnSacCode: "998314",
        },
      ],
    });

    expect(result.supplyType).toBe("INTER_STATE");
    expect(result.totalCgst).toBe("0.0000");
    expect(result.totalSgst).toBe("0.0000");
    expect(result.totalIgst).toBe("180.0000");
    expect(result.grandTotal).toBe("1180.0000");
  });

  it("computes mixed invoice totals, cess, positive/negative roundOff, and hsnSummary", () => {
    // Line 1: 1 * 100.30 = 100.30, discount 0.30 -> taxable 100.00, 18% GST (18.00) + 1% cess (1.00) = 119.00
    // Line 2: 1 * 100.30 = 100.30, 5% GST (2.5% + 2.5% = 5.0150) -> 105.3150
    // Line 3: 1 * 50.00 exempt service -> 50.00
    // Total taxable = 250.30, total tax = 24.0150 -> exactGrandTotal = 274.3150 -> rounded = 274.0000 (roundOff -0.3150)
    const negativeRound = calculateDocumentTaxes({
      supplierStateCode: "27",
      placeOfSupplyStateCode: "27",
      roundingMode: "nearest_rupee",
      lines: [
        {
          quantity: "1",
          unitPrice: "100.30",
          discountAmount: "0.30",
          taxType: "GST",
          cgstPercent: "9",
          sgstPercent: "9",
          igstPercent: "18",
          cessPercent: "1",
          hsnSacCode: "8471",
        },
        {
          quantity: "1",
          unitPrice: "100.30",
          taxType: "GST",
          cgstPercent: "2.5",
          sgstPercent: "2.5",
          igstPercent: "5",
          hsnSacCode: "1006",
        },
        {
          quantity: "1",
          unitPrice: "50.00",
          taxType: "EXEMPT",
          cgstPercent: "0",
          sgstPercent: "0",
          igstPercent: "0",
          hsnSacCode: "998311",
        },
      ],
    });

    expect(negativeRound.exactGrandTotal).toBe("274.3150");
    expect(negativeRound.roundOff).toBe("-0.3150");
    expect(negativeRound.grandTotal).toBe("274.0000");
    expect(negativeRound.totalCess).toBe("1.0000");
    expect(negativeRound.hsnSummary).toHaveLength(3);
    expect(negativeRound.hsnSummary.find((r) => r.hsnSacCode === "998311")?.taxTotal).toBe(
      "0.0000",
    );

    // Positive round-off: 100.50 exact -> 101.0000 (roundOff +0.5000)
    const positiveRound = calculateDocumentTaxes({
      supplierStateCode: "27",
      placeOfSupplyStateCode: "27",
      roundingMode: "nearest_rupee",
      lines: [
        {
          quantity: "1",
          unitPrice: "100.50",
          taxType: "NIL_RATED",
          cgstPercent: "0",
          sgstPercent: "0",
          igstPercent: "0",
          hsnSacCode: "0401",
        },
      ],
    });

    expect(positiveRound.exactGrandTotal).toBe("100.5000");
    expect(positiveRound.roundOff).toBe("0.5000");
    expect(positiveRound.grandTotal).toBe("101.0000");
  });

  it("rejects discount exceeding gross amount", () => {
    expect(() =>
      calculateDocumentTaxes({
        supplierStateCode: "27",
        placeOfSupplyStateCode: "27",
        roundingMode: "exact_paise",
        lines: [
          {
            quantity: "1",
            unitPrice: "100",
            discountAmount: "101",
            taxType: "GST",
            cgstPercent: "9",
            sgstPercent: "9",
            igstPercent: "18",
            hsnSacCode: "8471",
          },
        ],
      }),
    ).toThrow("discountAmount cannot exceed grossAmount");
  });

  it("applies date-keyed B2CL threshold (₹2,50,000 before 2024-08-01, ₹1,00,000 on/after)", () => {
    expect(getB2clThresholdForDate("2024-07-31").toNumber()).toBe(250_000);
    expect(getB2clThresholdForDate("2024-08-01").toNumber()).toBe(100_000);
    expect(getB2clThresholdForDate("2026-05-15").toNumber()).toBe(100_000);
  });
});
