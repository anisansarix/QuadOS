import Decimal from "decimal.js";

import { isValidIndianStateCode } from "@/lib/india";
import { MONEY_SCALE, toDecimal } from "@/lib/money";

export type GstSupplyType = "INTRA_STATE" | "INTER_STATE";
export type TaxType = "GST" | "EXEMPT" | "NIL_RATED" | "NON_GST";
export type RoundingMode = "nearest_rupee" | "exact_paise";

export interface GstLineInput {
  quantity: Decimal.Value;
  unitPrice: Decimal.Value;
  discountAmount?: Decimal.Value;
  taxType: TaxType;
  cgstPercent: Decimal.Value;
  sgstPercent: Decimal.Value;
  igstPercent: Decimal.Value;
  cessPercent?: Decimal.Value;
  hsnSacCode: string;
}

export interface CalculatedGstLine {
  grossAmount: string;
  discountAmount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  cessAmount: string;
  taxTotal: string;
  lineTotal: string;
  appliedRatePercent: string;
  hsnSacCode: string;
  taxType: TaxType;
}

export interface HsnSummaryRow {
  hsnSacCode: string;
  taxType: TaxType;
  ratePercent: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  cessAmount: string;
  taxTotal: string;
}

export interface CalculatedDocumentTotals {
  supplyType: GstSupplyType;
  lines: CalculatedGstLine[];
  subtotal: string;
  totalDiscount: string;
  totalTaxable: string;
  totalCgst: string;
  totalSgst: string;
  totalIgst: string;
  totalCess: string;
  totalTax: string;
  exactGrandTotal: string;
  roundOff: string;
  grandTotal: string;
  hsnSummary: HsnSummaryRow[];
}

const HUNDRED = new Decimal(100);
const ZERO = new Decimal(0);

export const B2CL_THRESHOLD_EFFECTIVE_DATE = "2024-08-01";
const B2CL_THRESHOLD_PRE_AUG_2024 = new Decimal(250_000);
const B2CL_THRESHOLD_POST_AUG_2024 = new Decimal(100_000);

/**
 * Notification 12/2024–Central Tax reduced the B2CL inter-state unregistered
 * invoice threshold from ₹2,50,000 to ₹1,00,000 effective 2024-08-01.
 */
export function getB2clThresholdForDate(invoiceDate: string): Decimal {
  return invoiceDate >= B2CL_THRESHOLD_EFFECTIVE_DATE
    ? B2CL_THRESHOLD_POST_AUG_2024
    : B2CL_THRESHOLD_PRE_AUG_2024;
}

function round4(value: Decimal): Decimal {
  return value.toDecimalPlaces(MONEY_SCALE, Decimal.ROUND_HALF_UP);
}

/**
 * Determine Indian GST Place of Supply split:
 * same State/UT code -> INTRA_STATE (CGST + SGST), different -> INTER_STATE (IGST).
 */
export function determineGstSupplyType(
  supplierStateCode: string,
  placeOfSupplyStateCode: string,
): GstSupplyType {
  if (!isValidIndianStateCode(supplierStateCode)) {
    throw new Error(`Invalid supplier GST state code: ${supplierStateCode}`);
  }
  if (!isValidIndianStateCode(placeOfSupplyStateCode)) {
    throw new Error(`Invalid place of supply GST state code: ${placeOfSupplyStateCode}`);
  }
  return supplierStateCode === placeOfSupplyStateCode ? "INTRA_STATE" : "INTER_STATE";
}

export function calculateDocumentTaxes(params: {
  supplierStateCode: string;
  placeOfSupplyStateCode: string;
  roundingMode: RoundingMode;
  lines: GstLineInput[];
}): CalculatedDocumentTotals {
  const supplyType = determineGstSupplyType(
    params.supplierStateCode,
    params.placeOfSupplyStateCode,
  );

  let subtotal = ZERO;
  let totalDiscount = ZERO;
  let totalTaxable = ZERO;
  let totalCgst = ZERO;
  let totalSgst = ZERO;
  let totalIgst = ZERO;
  let totalCess = ZERO;

  const hsnMap = new Map<
    string,
    {
      hsnSacCode: string;
      taxType: TaxType;
      ratePercent: Decimal;
      taxableAmount: Decimal;
      cgstAmount: Decimal;
      sgstAmount: Decimal;
      igstAmount: Decimal;
      cessAmount: Decimal;
    }
  >();

  const calculatedLines: CalculatedGstLine[] = params.lines.map((line, index) => {
    const qty = toDecimal(line.quantity);
    const unitPrice = toDecimal(line.unitPrice);
    const discount = toDecimal(line.discountAmount ?? 0);

    if (qty.isNegative()) {
      throw new Error(`Line ${index + 1}: quantity cannot be negative`);
    }
    if (unitPrice.isNegative()) {
      throw new Error(`Line ${index + 1}: unitPrice cannot be negative`);
    }
    if (discount.isNegative()) {
      throw new Error(`Line ${index + 1}: discountAmount cannot be negative`);
    }

    const gross = round4(qty.times(unitPrice));
    if (discount.greaterThan(gross)) {
      throw new Error(`Line ${index + 1}: discountAmount cannot exceed grossAmount`);
    }
    const taxable = round4(gross.minus(discount));

    const cgstRate = toDecimal(line.cgstPercent);
    const sgstRate = toDecimal(line.sgstPercent);
    const igstRate = toDecimal(line.igstPercent);
    const cessRate = toDecimal(line.cessPercent ?? 0);

    let cgst = ZERO;
    let sgst = ZERO;
    let igst = ZERO;
    let cess = ZERO;
    let appliedRate = ZERO;

    if (line.taxType === "GST") {
      if (supplyType === "INTRA_STATE") {
        cgst = round4(taxable.times(cgstRate).dividedBy(HUNDRED));
        sgst = round4(taxable.times(sgstRate).dividedBy(HUNDRED));
        appliedRate = cgstRate.plus(sgstRate);
      } else {
        igst = round4(taxable.times(igstRate).dividedBy(HUNDRED));
        appliedRate = igstRate;
      }
      cess = round4(taxable.times(cessRate).dividedBy(HUNDRED));
    }

    const taxTotal = round4(cgst.plus(sgst).plus(igst).plus(cess));
    const lineTotal = round4(taxable.plus(taxTotal));

    subtotal = subtotal.plus(gross);
    totalDiscount = totalDiscount.plus(discount);
    totalTaxable = totalTaxable.plus(taxable);
    totalCgst = totalCgst.plus(cgst);
    totalSgst = totalSgst.plus(sgst);
    totalIgst = totalIgst.plus(igst);
    totalCess = totalCess.plus(cess);

    const hsnKey = `${line.hsnSacCode.trim().toUpperCase()}|${line.taxType}|${appliedRate.toFixed(3)}`;
    const bucket = hsnMap.get(hsnKey) ?? {
      hsnSacCode: line.hsnSacCode.trim().toUpperCase(),
      taxType: line.taxType,
      ratePercent: appliedRate,
      taxableAmount: ZERO,
      cgstAmount: ZERO,
      sgstAmount: ZERO,
      igstAmount: ZERO,
      cessAmount: ZERO,
    };
    bucket.taxableAmount = bucket.taxableAmount.plus(taxable);
    bucket.cgstAmount = bucket.cgstAmount.plus(cgst);
    bucket.sgstAmount = bucket.sgstAmount.plus(sgst);
    bucket.igstAmount = bucket.igstAmount.plus(igst);
    bucket.cessAmount = bucket.cessAmount.plus(cess);
    hsnMap.set(hsnKey, bucket);

    return {
      grossAmount: gross.toFixed(MONEY_SCALE),
      discountAmount: discount.toFixed(MONEY_SCALE),
      taxableAmount: taxable.toFixed(MONEY_SCALE),
      cgstAmount: cgst.toFixed(MONEY_SCALE),
      sgstAmount: sgst.toFixed(MONEY_SCALE),
      igstAmount: igst.toFixed(MONEY_SCALE),
      cessAmount: cess.toFixed(MONEY_SCALE),
      taxTotal: taxTotal.toFixed(MONEY_SCALE),
      lineTotal: lineTotal.toFixed(MONEY_SCALE),
      appliedRatePercent: appliedRate.toFixed(3),
      hsnSacCode: line.hsnSacCode.trim().toUpperCase(),
      taxType: line.taxType,
    };
  });

  const totalTax = round4(totalCgst.plus(totalSgst).plus(totalIgst).plus(totalCess));
  const exactGrandTotal = round4(totalTaxable.plus(totalTax));

  const grandTotalDecimal =
    params.roundingMode === "nearest_rupee"
      ? exactGrandTotal.toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      : exactGrandTotal.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const roundOffDecimal = round4(grandTotalDecimal.minus(exactGrandTotal));

  const hsnSummary: HsnSummaryRow[] = Array.from(hsnMap.values())
    .sort((a, b) => a.hsnSacCode.localeCompare(b.hsnSacCode))
    .map((row) => {
      const taxSum = round4(
        row.cgstAmount.plus(row.sgstAmount).plus(row.igstAmount).plus(row.cessAmount),
      );
      return {
        hsnSacCode: row.hsnSacCode,
        taxType: row.taxType,
        ratePercent: row.ratePercent.toFixed(3),
        taxableAmount: round4(row.taxableAmount).toFixed(MONEY_SCALE),
        cgstAmount: round4(row.cgstAmount).toFixed(MONEY_SCALE),
        sgstAmount: round4(row.sgstAmount).toFixed(MONEY_SCALE),
        igstAmount: round4(row.igstAmount).toFixed(MONEY_SCALE),
        cessAmount: round4(row.cessAmount).toFixed(MONEY_SCALE),
        taxTotal: taxSum.toFixed(MONEY_SCALE),
      };
    });

  return {
    supplyType,
    lines: calculatedLines,
    subtotal: round4(subtotal).toFixed(MONEY_SCALE),
    totalDiscount: round4(totalDiscount).toFixed(MONEY_SCALE),
    totalTaxable: round4(totalTaxable).toFixed(MONEY_SCALE),
    totalCgst: round4(totalCgst).toFixed(MONEY_SCALE),
    totalSgst: round4(totalSgst).toFixed(MONEY_SCALE),
    totalIgst: round4(totalIgst).toFixed(MONEY_SCALE),
    totalCess: round4(totalCess).toFixed(MONEY_SCALE),
    totalTax: totalTax.toFixed(MONEY_SCALE),
    exactGrandTotal: exactGrandTotal.toFixed(MONEY_SCALE),
    roundOff: roundOffDecimal.toFixed(MONEY_SCALE),
    grandTotal: round4(grandTotalDecimal).toFixed(MONEY_SCALE),
    hsnSummary,
  };
}
