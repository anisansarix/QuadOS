import Decimal from "decimal.js";
import { z } from "zod";

import { isValidIndianPincode, validateGstin } from "@/lib/india";
import { toDecimal } from "@/lib/money";
import { formatIstDate } from "@/lib/time";

export const GST_COMPLIANCE_DISCLAIMER =
  "QuadOS generates NIC Schema v1.1 E-Invoice and E-Way Bill payloads for authorized GSP/ASP or official NIC portal submission. Verify statutory applicability, turnover thresholds, and portal acknowledgements with a Chartered Accountant.";

export const EWAY_BILL_GOODS_THRESHOLD = new Decimal(50_000);
export const EINVOICE_REPORTING_WINDOW_DAYS = 30;
export const EINVOICE_REPORTING_WARNING_DAYS = 25;

export interface EinvoiceReportingWindow {
  severity: "ok" | "warning" | "overdue";
  daysOld: number;
  limitDays: number;
  message: string | null;
}

/**
 * Advisory for the 30-day NIC IRP e-Invoice reporting window applicable to
 * businesses with aggregate annual turnover >= ₹10 crore (effective 1 April 2025).
 */
export function evaluateEinvoiceReportingWindow(
  documentDate: string,
  hasGeneratedIrn: boolean,
  asOfDate?: string,
): EinvoiceReportingWindow {
  const effectiveAsOf = asOfDate ?? formatIstDate(new Date());
  const docMs = Date.parse(`${documentDate}T00:00:00Z`);
  const asOfMs = Date.parse(`${effectiveAsOf}T00:00:00Z`);
  const daysOld =
    Number.isNaN(docMs) || Number.isNaN(asOfMs)
      ? 0
      : Math.max(0, Math.floor((asOfMs - docMs) / 86_400_000));

  if (hasGeneratedIrn) {
    return { severity: "ok", daysOld, limitDays: EINVOICE_REPORTING_WINDOW_DAYS, message: null };
  }

  if (daysOld > EINVOICE_REPORTING_WINDOW_DAYS) {
    return {
      severity: "overdue",
      daysOld,
      limitDays: EINVOICE_REPORTING_WINDOW_DAYS,
      message: `Document is ${daysOld} days old — past the 30-day NIC IRP reporting window applicable to businesses with aggregate turnover ≥ ₹10 crore (effective 1 April 2025). Verify statutory handling with your CA.`,
    };
  }

  if (daysOld >= EINVOICE_REPORTING_WARNING_DAYS) {
    return {
      severity: "warning",
      daysOld,
      limitDays: EINVOICE_REPORTING_WINDOW_DAYS,
      message: `Document is ${daysOld} days old — approaching the 30-day NIC IRP reporting limit (₹10 crore+ turnover). Generate and record the IRN promptly.`,
    };
  }

  return { severity: "ok", daysOld, limitDays: EINVOICE_REPORTING_WINDOW_DAYS, message: null };
}

const IRN_RE = /^[0-9a-fA-F]{64}$/;
const EWB_RE = /^[0-9]{12}$/;
const VEHICLE_RE = /^[A-Z0-9]{6,12}$/;

export function isValidIrn(value: string): boolean {
  return IRN_RE.test(value.trim());
}

export function isValidEwayBillNumber(value: string): boolean {
  return EWB_RE.test(value.trim());
}

export function normalizeVehicleNumber(value: string): string {
  return value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function isValidIndianVehicleNumber(value: string): boolean {
  return VEHICLE_RE.test(normalizeVehicleNumber(value));
}

export const irnSchema = z
  .string()
  .trim()
  .refine(isValidIrn, "IRN must be an exact 64-character hexadecimal string");

export const ewayBillNumberSchema = z
  .string()
  .trim()
  .refine(isValidEwayBillNumber, "E-Way Bill number must be an exact 12-digit numeric string");

export const vehicleNumberSchema = z
  .string()
  .trim()
  .transform(normalizeVehicleNumber)
  .refine(
    (v) => v.length === 0 || VEHICLE_RE.test(v),
    "Vehicle number must be 6–12 alphanumeric characters",
  );

export type ComplianceDocumentType = "SALES_INVOICE" | "CREDIT_NOTE";
export type TransportMode = "ROAD" | "RAIL" | "AIR" | "SHIP";
export type VehicleType = "REGULAR" | "ODC";

export interface CompliancePartyAddress {
  legalName: string;
  tradeName?: string | null;
  gstin: string | null;
  stateCode: string;
  addressLine1?: string | null;
  addressLine2?: string | null;
  location?: string | null;
  pincode?: string | null;
}

export interface ComplianceLineInput {
  lineNumber: number;
  itemType: string;
  description: string;
  hsnSacCode: string;
  unitOfMeasure: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  cgstPercent: string;
  sgstPercent: string;
  igstPercent: string;
  cessPercent: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  cessAmount: string;
  lineTotal: string;
}

export interface ComplianceDocumentInput {
  documentType: ComplianceDocumentType;
  documentNumber: string | null;
  documentDate: string; // YYYY-MM-DD
  status: string;
  supplyType: string;
  placeOfSupplyStateCode: string;
  subtotal: string;
  totalDiscount: string;
  totalTaxable: string;
  totalCgst: string;
  totalSgst: string;
  totalIgst: string;
  totalCess: string;
  roundOff: string;
  grandTotal: string;
  seller: CompliancePartyAddress;
  buyer: CompliancePartyAddress;
  lines: ComplianceLineInput[];
}

export interface EwayBillTransportInput {
  supplyType: string; // 'O' | 'I'
  subSupplyType: string; // '1'
  transportMode: TransportMode;
  distanceKm: number;
  transporterId?: string | null;
  transporterName?: string | null;
  transportDocNumber?: string | null;
  transportDocDate?: string | null;
  vehicleNumber?: string | null;
  vehicleType: VehicleType;
}

function round2Num(val: Decimal.Value): number {
  return Number(toDecimal(val).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2));
}

function formatNicDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function extractAddressField(
  addr: Record<string, unknown> | null | undefined,
  keys: readonly string[],
): string | null {
  if (!addr || typeof addr !== "object") return null;
  for (const key of keys) {
    const val = addr[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

export function evaluateEinvoiceReadiness(input: ComplianceDocumentInput): {
  eligible: boolean;
  issues: string[];
} {
  const issues: string[] = [];

  if (input.status !== "POSTED") {
    issues.push("Document must be POSTED before generating an E-Invoice payload.");
  }
  if (!input.documentNumber) {
    issues.push("Document number is missing.");
  }

  if (!input.seller.gstin) {
    issues.push("Supplier branch GSTIN is missing.");
  } else {
    const sellerCheck = validateGstin(input.seller.gstin, input.seller.stateCode);
    if (!sellerCheck.valid) {
      issues.push(`Supplier GSTIN is invalid: ${sellerCheck.reason}`);
    }
  }

  if (!input.buyer.gstin) {
    issues.push(
      "Buyer GSTIN is missing (standard NIC B2B E-Invoicing requires a valid registered buyer GSTIN).",
    );
  } else {
    const buyerCheck = validateGstin(input.buyer.gstin, input.buyer.stateCode);
    if (!buyerCheck.valid) {
      issues.push(`Buyer GSTIN is invalid: ${buyerCheck.reason}`);
    }
  }

  if (!input.seller.pincode || !isValidIndianPincode(input.seller.pincode)) {
    issues.push("Supplier branch 6-digit Indian pincode is missing or invalid.");
  }
  if (!input.buyer.pincode || !isValidIndianPincode(input.buyer.pincode)) {
    issues.push("Buyer billing address 6-digit Indian pincode is missing or invalid.");
  }

  if (input.lines.length === 0) {
    issues.push("Document has no line items.");
  } else {
    for (const line of input.lines) {
      if (!line.hsnSacCode || line.hsnSacCode.trim().length < 2) {
        issues.push(`Line ${line.lineNumber}: HSN/SAC code is missing.`);
      }
    }
  }

  return { eligible: issues.length === 0, issues };
}

export function buildNicEinvoiceV11Payload(input: ComplianceDocumentInput) {
  const docTyp = input.documentType === "CREDIT_NOTE" ? "CRN" : "INV";

  const itemList = input.lines.map((line) => {
    const isService = line.itemType === "SERVICE";
    const qty = toDecimal(line.quantity);
    const unitPrice = toDecimal(line.unitPrice);
    const totAmt = round2Num(qty.times(unitPrice));
    const gstRt =
      input.supplyType === "INTRA_STATE"
        ? round2Num(toDecimal(line.cgstPercent).plus(line.sgstPercent))
        : round2Num(line.igstPercent);

    return {
      SlNo: String(line.lineNumber),
      PrdDesc: line.description.slice(0, 300),
      IsServc: isService ? "Y" : "N",
      HsnCd: line.hsnSacCode,
      Qty: Number(qty.toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3)),
      Unit: line.unitOfMeasure.slice(0, 8).toUpperCase(),
      UnitPrice: Number(unitPrice.toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3)),
      TotAmt: totAmt,
      Discount: round2Num(line.discountAmount),
      AssAmt: round2Num(line.taxableAmount),
      GstRt: gstRt,
      IgstAmt: round2Num(line.igstAmount),
      CgstAmt: round2Num(line.cgstAmount),
      SgstAmt: round2Num(line.sgstAmount),
      CesAmt: round2Num(line.cessAmount),
      TotItemVal: round2Num(line.lineTotal),
    };
  });

  return {
    Version: "1.1",
    TranDtls: {
      TaxSch: "GST",
      SupTyp: "B2B",
      RegRev: "N",
      IgstOnIntra: "N",
    },
    DocDtls: {
      Typ: docTyp,
      No: input.documentNumber ?? "",
      Dt: formatNicDate(input.documentDate),
    },
    SellerDtls: {
      Gstin: input.seller.gstin ?? "",
      LglNm: input.seller.legalName.slice(0, 100),
      TrdNm: (input.seller.tradeName ?? input.seller.legalName).slice(0, 100),
      Addr1: (input.seller.addressLine1 ?? "Registered Office").slice(0, 100),
      Addr2: input.seller.addressLine2 ? input.seller.addressLine2.slice(0, 100) : undefined,
      Loc: (input.seller.location ?? "India").slice(0, 50),
      Pin: Number(input.seller.pincode ?? 0),
      Stcd: input.seller.stateCode,
    },
    BuyerDtls: {
      Gstin: input.buyer.gstin ?? "URP",
      LglNm: input.buyer.legalName.slice(0, 100),
      TrdNm: (input.buyer.tradeName ?? input.buyer.legalName).slice(0, 100),
      Pos: input.placeOfSupplyStateCode,
      Addr1: (input.buyer.addressLine1 ?? "Billing Address").slice(0, 100),
      Addr2: input.buyer.addressLine2 ? input.buyer.addressLine2.slice(0, 100) : undefined,
      Loc: (input.buyer.location ?? "India").slice(0, 50),
      Pin: Number(input.buyer.pincode ?? 0),
      Stcd: input.buyer.stateCode,
    },
    ItemList: itemList,
    ValDtls: {
      AssVal: round2Num(input.totalTaxable),
      CgstVal: round2Num(input.totalCgst),
      SgstVal: round2Num(input.totalSgst),
      IgstVal: round2Num(input.totalIgst),
      CesVal: round2Num(input.totalCess),
      RndOffAmt: round2Num(input.roundOff),
      TotInvVal: round2Num(input.grandTotal),
    },
  };
}

const TRANSPORT_MODE_CODES: Record<TransportMode, "1" | "2" | "3" | "4"> = {
  ROAD: "1",
  RAIL: "2",
  AIR: "3",
  SHIP: "4",
};

export function evaluateEwayBillAdvisory(input: {
  grandTotal: string;
  lines: ReadonlyArray<{ itemType: string }>;
}): { isThresholdExceeded: boolean; hasGoods: boolean; thresholdAmount: string } {
  const hasGoods = input.lines.some((l) => l.itemType === "GOODS");
  const isThresholdExceeded =
    hasGoods && toDecimal(input.grandTotal).gte(EWAY_BILL_GOODS_THRESHOLD);
  return {
    isThresholdExceeded,
    hasGoods,
    thresholdAmount: EWAY_BILL_GOODS_THRESHOLD.toFixed(2),
  };
}

export function buildNicEwayBillPayload(
  input: ComplianceDocumentInput,
  transport: EwayBillTransportInput,
) {
  const advisory = evaluateEwayBillAdvisory(input);
  const docType = input.documentType === "CREDIT_NOTE" ? "CHL" : "INV";

  return {
    advisory,
    payload: {
      supplyType: transport.supplyType || "O",
      subSupplyType: transport.subSupplyType || "1",
      docType,
      docNo: input.documentNumber ?? "",
      docDate: formatNicDate(input.documentDate),
      fromGstin: input.seller.gstin ?? "URP",
      fromTrdName: (input.seller.tradeName ?? input.seller.legalName).slice(0, 100),
      fromAddr1: (input.seller.addressLine1 ?? "Registered Office").slice(0, 100),
      fromPlace: (input.seller.location ?? "India").slice(0, 50),
      fromPincode: Number(input.seller.pincode ?? 0),
      fromStateCode: Number(input.seller.stateCode),
      actFromStateCode: Number(input.seller.stateCode),
      toGstin: input.buyer.gstin ?? "URP",
      toTrdName: (input.buyer.tradeName ?? input.buyer.legalName).slice(0, 100),
      toAddr1: (input.buyer.addressLine1 ?? "Billing Address").slice(0, 100),
      toPlace: (input.buyer.location ?? "India").slice(0, 50),
      toPincode: Number(input.buyer.pincode ?? 0),
      toStateCode: Number(input.buyer.stateCode),
      actToStateCode: Number(input.buyer.stateCode),
      transMode: TRANSPORT_MODE_CODES[transport.transportMode],
      transDistance: transport.distanceKm,
      transporterId: transport.transporterId ?? "",
      transporterName: transport.transporterName ?? "",
      transDocNo: transport.transportDocNumber ?? "",
      transDocDate: transport.transportDocDate ? formatNicDate(transport.transportDocDate) : "",
      vehicleNo: transport.vehicleNumber ? normalizeVehicleNumber(transport.vehicleNumber) : "",
      vehicleType: transport.vehicleType === "ODC" ? "O" : "R",
      totalValue: round2Num(input.totalTaxable),
      cgstValue: round2Num(input.totalCgst),
      sgstValue: round2Num(input.totalSgst),
      igstValue: round2Num(input.totalIgst),
      cessValue: round2Num(input.totalCess),
      totInvValue: round2Num(input.grandTotal),
      itemList: input.lines.map((l) => ({
        productName: l.description.slice(0, 100),
        hsnCode: Number(l.hsnSacCode.replace(/\D/g, "") || 0),
        quantity: Number(
          toDecimal(l.quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
        ),
        qtyUnit: l.unitOfMeasure.slice(0, 3).toUpperCase(),
        taxableAmount: round2Num(l.taxableAmount),
        cgstRate: round2Num(l.cgstPercent),
        sgstRate: round2Num(l.sgstPercent),
        igstRate: round2Num(l.igstPercent),
        cessRate: round2Num(l.cessPercent),
      })),
    },
  };
}
