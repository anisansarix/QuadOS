import Decimal from "decimal.js";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";

import { serializeCsv } from "@/lib/csv";
import { getB2clThresholdForDate } from "@/lib/gst";
import { MONEY_SCALE, toDecimal } from "@/lib/money";
import type { DateRangeReportQuery } from "@/modules/reports/schemas";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import {
  creditNotes,
  debitNoteLines,
  debitNotes,
  parties,
  payments,
  purchaseBillLines,
  purchaseBills,
  salesInvoices,
} from "@/server/db/schema";

export const GST_REPORT_DISCLAIMER =
  "Prepared for internal accounting and Chartered Accountant review. Reconcile against GSTN portal / GSTR-2B before statutory filing.";

export interface GstSalesRegisterRow {
  documentType: "SALES_INVOICE" | "CREDIT_NOTE";
  documentNumber: string;
  documentDate: string;
  category: "B2B" | "B2CL" | "B2CS" | "CDNR" | "CDNUR";
  customerName: string;
  customerGstin: string | null;
  placeOfSupplyStateCode: string;
  supplyType: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  cessAmount: string;
  roundOff: string;
  grandTotal: string;
}

export interface GstSalesRegisterReport {
  companyId: string;
  fromDate: string;
  toDate: string;
  disclaimer: string;
  rows: GstSalesRegisterRow[];
  categorySummary: Array<{
    category: string;
    count: number;
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    cessAmount: string;
    grandTotal: string;
  }>;
  hsnSummary: Array<{
    hsnSacCode: string;
    taxType: string;
    ratePercent: string;
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    cessAmount: string;
    taxTotal: string;
  }>;
  totals: {
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    cessAmount: string;
    roundOff: string;
    grandTotal: string;
  };
}

export async function getGstSalesRegister(
  ctx: TenantContext,
  query: DateRangeReportQuery,
): Promise<GstSalesRegisterReport> {
  authorize(ctx, "report:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const invoices = await tx
      .select()
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.organizationId, ctx.organizationId),
          eq(salesInvoices.companyId, query.companyId),
          eq(salesInvoices.status, "POSTED"),
          gte(salesInvoices.invoiceDate, query.fromDate),
          lte(salesInvoices.invoiceDate, query.toDate),
        ),
      )
      .orderBy(asc(salesInvoices.invoiceDate), asc(salesInvoices.invoiceNumber));

    const cns = await tx
      .select({
        creditNoteNumber: creditNotes.creditNoteNumber,
        creditNoteDate: creditNotes.creditNoteDate,
        customerName: creditNotes.customerName,
        customerGstin: creditNotes.customerGstin,
        partyNameFallback: parties.name,
        partyGstinFallback: parties.gstin,
        placeOfSupplyStateCode: creditNotes.placeOfSupplyStateCode,
        supplyType: creditNotes.supplyType,
        totalTaxable: creditNotes.totalTaxable,
        totalCgst: creditNotes.totalCgst,
        totalSgst: creditNotes.totalSgst,
        totalIgst: creditNotes.totalIgst,
        totalCess: creditNotes.totalCess,
        roundOff: creditNotes.roundOff,
        grandTotal: creditNotes.grandTotal,
        hsnSummary: creditNotes.hsnSummary,
      })
      .from(creditNotes)
      .innerJoin(
        parties,
        and(
          eq(parties.organizationId, creditNotes.organizationId),
          eq(parties.id, creditNotes.customerId),
        ),
      )
      .where(
        and(
          eq(creditNotes.organizationId, ctx.organizationId),
          eq(creditNotes.companyId, query.companyId),
          eq(creditNotes.status, "POSTED"),
          gte(creditNotes.creditNoteDate, query.fromDate),
          lte(creditNotes.creditNoteDate, query.toDate),
        ),
      )
      .orderBy(asc(creditNotes.creditNoteDate), asc(creditNotes.creditNoteNumber));

    const rows: GstSalesRegisterRow[] = [];
    const hsnMap = new Map<
      string,
      {
        hsnSacCode: string;
        taxType: string;
        ratePercent: string;
        taxable: Decimal;
        cgst: Decimal;
        sgst: Decimal;
        igst: Decimal;
        cess: Decimal;
      }
    >();

    const mergeHsn = (
      items: Array<{
        hsnSacCode: string;
        taxType: string;
        ratePercent: string;
        taxableAmount: string;
        cgstAmount: string;
        sgstAmount: string;
        igstAmount: string;
        cessAmount: string;
      }>,
      sign: 1 | -1,
    ) => {
      for (const h of items) {
        const key = `${h.hsnSacCode}|${h.taxType}|${h.ratePercent}`;
        const bucket = hsnMap.get(key) ?? {
          hsnSacCode: h.hsnSacCode,
          taxType: h.taxType,
          ratePercent: h.ratePercent,
          taxable: new Decimal(0),
          cgst: new Decimal(0),
          sgst: new Decimal(0),
          igst: new Decimal(0),
          cess: new Decimal(0),
        };
        bucket.taxable = bucket.taxable.plus(toDecimal(h.taxableAmount).times(sign));
        bucket.cgst = bucket.cgst.plus(toDecimal(h.cgstAmount).times(sign));
        bucket.sgst = bucket.sgst.plus(toDecimal(h.sgstAmount).times(sign));
        bucket.igst = bucket.igst.plus(toDecimal(h.igstAmount).times(sign));
        bucket.cess = bucket.cess.plus(toDecimal(h.cessAmount).times(sign));
        hsnMap.set(key, bucket);
      }
    };

    for (const inv of invoices) {
      const hasGstin = Boolean(inv.customerGstin && inv.customerGstin.trim().length > 0);
      const category = hasGstin
        ? "B2B"
        : inv.supplyType === "INTER_STATE" &&
            toDecimal(inv.grandTotal).gt(getB2clThresholdForDate(inv.invoiceDate))
          ? "B2CL"
          : "B2CS";

      rows.push({
        documentType: "SALES_INVOICE",
        documentNumber: inv.invoiceNumber ?? "",
        documentDate: inv.invoiceDate,
        category,
        customerName: inv.customerName,
        customerGstin: inv.customerGstin,
        placeOfSupplyStateCode: inv.placeOfSupplyStateCode,
        supplyType: inv.supplyType,
        taxableAmount: inv.totalTaxable,
        cgstAmount: inv.totalCgst,
        sgstAmount: inv.totalSgst,
        igstAmount: inv.totalIgst,
        cessAmount: inv.totalCess,
        roundOff: inv.roundOff,
        grandTotal: inv.grandTotal,
      });
      mergeHsn(inv.hsnSummary ?? [], 1);
    }

    for (const cn of cns) {
      const effectiveCustomerName = cn.customerName ?? cn.partyNameFallback;
      const effectiveCustomerGstin =
        cn.customerName !== null ? cn.customerGstin : cn.partyGstinFallback;
      const hasGstin = Boolean(effectiveCustomerGstin && effectiveCustomerGstin.trim().length > 0);
      rows.push({
        documentType: "CREDIT_NOTE",
        documentNumber: cn.creditNoteNumber ?? "",
        documentDate: cn.creditNoteDate,
        category: hasGstin ? "CDNR" : "CDNUR",
        customerName: effectiveCustomerName,
        customerGstin: effectiveCustomerGstin,
        placeOfSupplyStateCode: cn.placeOfSupplyStateCode,
        supplyType: cn.supplyType,
        taxableAmount: toDecimal(cn.totalTaxable).negated().toFixed(MONEY_SCALE),
        cgstAmount: toDecimal(cn.totalCgst).negated().toFixed(MONEY_SCALE),
        sgstAmount: toDecimal(cn.totalSgst).negated().toFixed(MONEY_SCALE),
        igstAmount: toDecimal(cn.totalIgst).negated().toFixed(MONEY_SCALE),
        cessAmount: toDecimal(cn.totalCess).negated().toFixed(MONEY_SCALE),
        roundOff: toDecimal(cn.roundOff).negated().toFixed(MONEY_SCALE),
        grandTotal: toDecimal(cn.grandTotal).negated().toFixed(MONEY_SCALE),
      });
      mergeHsn(cn.hsnSummary ?? [], -1);
    }

    const catMap = new Map<
      string,
      {
        count: number;
        taxable: Decimal;
        cgst: Decimal;
        sgst: Decimal;
        igst: Decimal;
        cess: Decimal;
        grand: Decimal;
      }
    >();
    const totals = {
      taxable: new Decimal(0),
      cgst: new Decimal(0),
      sgst: new Decimal(0),
      igst: new Decimal(0),
      cess: new Decimal(0),
      roundOff: new Decimal(0),
      grand: new Decimal(0),
    };

    for (const row of rows) {
      const bucket = catMap.get(row.category) ?? {
        count: 0,
        taxable: new Decimal(0),
        cgst: new Decimal(0),
        sgst: new Decimal(0),
        igst: new Decimal(0),
        cess: new Decimal(0),
        grand: new Decimal(0),
      };
      bucket.count += 1;
      bucket.taxable = bucket.taxable.plus(row.taxableAmount);
      bucket.cgst = bucket.cgst.plus(row.cgstAmount);
      bucket.sgst = bucket.sgst.plus(row.sgstAmount);
      bucket.igst = bucket.igst.plus(row.igstAmount);
      bucket.cess = bucket.cess.plus(row.cessAmount);
      bucket.grand = bucket.grand.plus(row.grandTotal);
      catMap.set(row.category, bucket);

      totals.taxable = totals.taxable.plus(row.taxableAmount);
      totals.cgst = totals.cgst.plus(row.cgstAmount);
      totals.sgst = totals.sgst.plus(row.sgstAmount);
      totals.igst = totals.igst.plus(row.igstAmount);
      totals.cess = totals.cess.plus(row.cessAmount);
      totals.roundOff = totals.roundOff.plus(row.roundOff);
      totals.grand = totals.grand.plus(row.grandTotal);
    }

    return {
      companyId: query.companyId,
      fromDate: query.fromDate,
      toDate: query.toDate,
      disclaimer: GST_REPORT_DISCLAIMER,
      rows,
      categorySummary: Array.from(catMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([category, b]) => ({
          category,
          count: b.count,
          taxableAmount: b.taxable.toFixed(MONEY_SCALE),
          cgstAmount: b.cgst.toFixed(MONEY_SCALE),
          sgstAmount: b.sgst.toFixed(MONEY_SCALE),
          igstAmount: b.igst.toFixed(MONEY_SCALE),
          cessAmount: b.cess.toFixed(MONEY_SCALE),
          grandTotal: b.grand.toFixed(MONEY_SCALE),
        })),
      hsnSummary: Array.from(hsnMap.values())
        .sort((a, b) => a.hsnSacCode.localeCompare(b.hsnSacCode))
        .map((h) => ({
          hsnSacCode: h.hsnSacCode,
          taxType: h.taxType,
          ratePercent: h.ratePercent,
          taxableAmount: h.taxable.toFixed(MONEY_SCALE),
          cgstAmount: h.cgst.toFixed(MONEY_SCALE),
          sgstAmount: h.sgst.toFixed(MONEY_SCALE),
          igstAmount: h.igst.toFixed(MONEY_SCALE),
          cessAmount: h.cess.toFixed(MONEY_SCALE),
          taxTotal: h.cgst.plus(h.sgst).plus(h.igst).plus(h.cess).toFixed(MONEY_SCALE),
        })),
      totals: {
        taxableAmount: totals.taxable.toFixed(MONEY_SCALE),
        cgstAmount: totals.cgst.toFixed(MONEY_SCALE),
        sgstAmount: totals.sgst.toFixed(MONEY_SCALE),
        igstAmount: totals.igst.toFixed(MONEY_SCALE),
        cessAmount: totals.cess.toFixed(MONEY_SCALE),
        roundOff: totals.roundOff.toFixed(MONEY_SCALE),
        grandTotal: totals.grand.toFixed(MONEY_SCALE),
      },
    };
  });
}

export interface GstPurchaseRegisterRow {
  documentType: "PURCHASE_BILL" | "DEBIT_NOTE";
  documentNumber: string;
  documentDate: string;
  vendorBillNumber: string | null;
  vendorBillDate: string | null;
  vendorName: string;
  vendorGstin: string | null;
  placeOfSupplyStateCode: string;
  supplyType: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  cessAmount: string;
  billTdsAmount: string;
  eligibleItcAmount: string;
  ineligibleItcAmount: string;
  grandTotal: string;
}

export interface GstPurchaseRegisterReport {
  companyId: string;
  fromDate: string;
  toDate: string;
  disclaimer: string;
  rows: GstPurchaseRegisterRow[];
  netItcTotals: {
    taxableAmount: string;
    cgstInput: string;
    sgstInput: string;
    igstInput: string;
    cessInput: string;
    totalItc: string;
    grandTotal: string;
  };
  ineligibleItcTotals: {
    cgst: string;
    sgst: string;
    igst: string;
    cess: string;
    total: string;
  };
  tdsPayableBySection: Array<{ section: string; amount: string }>;
  tdsReceivableBySection: Array<{ section: string; amount: string }>;
}

export async function getGstPurchaseRegister(
  ctx: TenantContext,
  query: DateRangeReportQuery,
): Promise<GstPurchaseRegisterReport> {
  authorize(ctx, "report:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const bills = await tx
      .select()
      .from(purchaseBills)
      .where(
        and(
          eq(purchaseBills.organizationId, ctx.organizationId),
          eq(purchaseBills.companyId, query.companyId),
          eq(purchaseBills.status, "POSTED"),
          gte(purchaseBills.billDate, query.fromDate),
          lte(purchaseBills.billDate, query.toDate),
        ),
      )
      .orderBy(asc(purchaseBills.billDate), asc(purchaseBills.billNumber));

    const dns = await tx
      .select({
        id: debitNotes.id,
        debitNoteNumber: debitNotes.debitNoteNumber,
        debitNoteDate: debitNotes.debitNoteDate,
        vendorName: debitNotes.vendorName,
        vendorGstin: debitNotes.vendorGstin,
        partyNameFallback: parties.name,
        partyGstinFallback: parties.gstin,
        placeOfSupplyStateCode: debitNotes.placeOfSupplyStateCode,
        supplyType: debitNotes.supplyType,
        totalTaxable: debitNotes.totalTaxable,
        totalCgst: debitNotes.totalCgst,
        totalSgst: debitNotes.totalSgst,
        totalIgst: debitNotes.totalIgst,
        totalCess: debitNotes.totalCess,
        grandTotal: debitNotes.grandTotal,
      })
      .from(debitNotes)
      .innerJoin(
        parties,
        and(
          eq(parties.organizationId, debitNotes.organizationId),
          eq(parties.id, debitNotes.vendorId),
        ),
      )
      .where(
        and(
          eq(debitNotes.organizationId, ctx.organizationId),
          eq(debitNotes.companyId, query.companyId),
          eq(debitNotes.status, "POSTED"),
          gte(debitNotes.debitNoteDate, query.fromDate),
          lte(debitNotes.debitNoteDate, query.toDate),
        ),
      )
      .orderBy(asc(debitNotes.debitNoteDate), asc(debitNotes.debitNoteNumber));

    const periodPayments = await tx
      .select({
        direction: payments.paymentDirection,
        tdsSection: payments.tdsSection,
        tdsAmount: payments.tdsAmount,
      })
      .from(payments)
      .where(
        and(
          eq(payments.organizationId, ctx.organizationId),
          eq(payments.companyId, query.companyId),
          eq(payments.status, "POSTED"),
          gte(payments.paymentDate, query.fromDate),
          lte(payments.paymentDate, query.toDate),
        ),
      );

    const rows: GstPurchaseRegisterRow[] = [];
    const tdsPayableMap = new Map<string, Decimal>();
    const tdsReceivableMap = new Map<string, Decimal>();

    const addTds = (map: Map<string, Decimal>, section: string | null, amount: string) => {
      const dec = toDecimal(amount);
      if (dec.lte(0)) return;
      const key = section?.trim() || "UNSPECIFIED";
      map.set(key, (map.get(key) ?? new Decimal(0)).plus(dec));
    };

    type ItcBucket = {
      elCgst: Decimal;
      elSgst: Decimal;
      elIgst: Decimal;
      elCess: Decimal;
      inCgst: Decimal;
      inSgst: Decimal;
      inIgst: Decimal;
      inCess: Decimal;
    };
    const emptyItc = (): ItcBucket => ({
      elCgst: new Decimal(0),
      elSgst: new Decimal(0),
      elIgst: new Decimal(0),
      elCess: new Decimal(0),
      inCgst: new Decimal(0),
      inSgst: new Decimal(0),
      inIgst: new Decimal(0),
      inCess: new Decimal(0),
    });

    const billLineItcMap = new Map<string, ItcBucket>();
    if (bills.length > 0) {
      const bLines = await tx
        .select({
          purchaseBillId: purchaseBillLines.purchaseBillId,
          itcEligibility: purchaseBillLines.itcEligibility,
          cgstAmount: purchaseBillLines.cgstAmount,
          sgstAmount: purchaseBillLines.sgstAmount,
          igstAmount: purchaseBillLines.igstAmount,
          cessAmount: purchaseBillLines.cessAmount,
        })
        .from(purchaseBillLines)
        .where(
          and(
            eq(purchaseBillLines.organizationId, ctx.organizationId),
            inArray(
              purchaseBillLines.purchaseBillId,
              bills.map((b) => b.id),
            ),
          ),
        );
      for (const bl of bLines) {
        const b = billLineItcMap.get(bl.purchaseBillId) ?? emptyItc();
        if (bl.itcEligibility === "INELIGIBLE") {
          b.inCgst = b.inCgst.plus(bl.cgstAmount);
          b.inSgst = b.inSgst.plus(bl.sgstAmount);
          b.inIgst = b.inIgst.plus(bl.igstAmount);
          b.inCess = b.inCess.plus(bl.cessAmount);
        } else {
          b.elCgst = b.elCgst.plus(bl.cgstAmount);
          b.elSgst = b.elSgst.plus(bl.sgstAmount);
          b.elIgst = b.elIgst.plus(bl.igstAmount);
          b.elCess = b.elCess.plus(bl.cessAmount);
        }
        billLineItcMap.set(bl.purchaseBillId, b);
      }
    }

    const dnLineItcMap = new Map<string, ItcBucket>();
    if (dns.length > 0) {
      const dLines = await tx
        .select({
          debitNoteId: debitNoteLines.debitNoteId,
          itcEligibility: debitNoteLines.itcEligibility,
          cgstAmount: debitNoteLines.cgstAmount,
          sgstAmount: debitNoteLines.sgstAmount,
          igstAmount: debitNoteLines.igstAmount,
          cessAmount: debitNoteLines.cessAmount,
        })
        .from(debitNoteLines)
        .where(
          and(
            eq(debitNoteLines.organizationId, ctx.organizationId),
            inArray(
              debitNoteLines.debitNoteId,
              dns.map((d) => d.id),
            ),
          ),
        );
      for (const dl of dLines) {
        const b = dnLineItcMap.get(dl.debitNoteId) ?? emptyItc();
        if (dl.itcEligibility === "INELIGIBLE") {
          b.inCgst = b.inCgst.plus(dl.cgstAmount);
          b.inSgst = b.inSgst.plus(dl.sgstAmount);
          b.inIgst = b.inIgst.plus(dl.igstAmount);
          b.inCess = b.inCess.plus(dl.cessAmount);
        } else {
          b.elCgst = b.elCgst.plus(dl.cgstAmount);
          b.elSgst = b.elSgst.plus(dl.sgstAmount);
          b.elIgst = b.elIgst.plus(dl.igstAmount);
          b.elCess = b.elCess.plus(dl.cessAmount);
        }
        dnLineItcMap.set(dl.debitNoteId, b);
      }
    }

    const totals = {
      taxable: new Decimal(0),
      cgst: new Decimal(0),
      sgst: new Decimal(0),
      igst: new Decimal(0),
      cess: new Decimal(0),
      grand: new Decimal(0),
    };
    const ineligTotals = {
      cgst: new Decimal(0),
      sgst: new Decimal(0),
      igst: new Decimal(0),
      cess: new Decimal(0),
    };

    for (const bill of bills) {
      const itc = billLineItcMap.get(bill.id) ?? {
        ...emptyItc(),
        elCgst: toDecimal(bill.totalCgst),
        elSgst: toDecimal(bill.totalSgst),
        elIgst: toDecimal(bill.totalIgst),
        elCess: toDecimal(bill.totalCess),
      };
      const eligibleSum = itc.elCgst.plus(itc.elSgst).plus(itc.elIgst).plus(itc.elCess);
      const ineligibleSum = itc.inCgst.plus(itc.inSgst).plus(itc.inIgst).plus(itc.inCess);

      rows.push({
        documentType: "PURCHASE_BILL",
        documentNumber: bill.billNumber ?? "",
        documentDate: bill.billDate,
        vendorBillNumber: bill.vendorBillNumber,
        vendorBillDate: bill.vendorBillDate,
        vendorName: bill.vendorName,
        vendorGstin: bill.vendorGstin,
        placeOfSupplyStateCode: bill.placeOfSupplyStateCode,
        supplyType: bill.supplyType,
        taxableAmount: bill.totalTaxable,
        cgstAmount: bill.totalCgst,
        sgstAmount: bill.totalSgst,
        igstAmount: bill.totalIgst,
        cessAmount: bill.totalCess,
        billTdsAmount: bill.tdsAmount,
        eligibleItcAmount: eligibleSum.toFixed(MONEY_SCALE),
        ineligibleItcAmount: ineligibleSum.toFixed(MONEY_SCALE),
        grandTotal: bill.grandTotal,
      });

      totals.taxable = totals.taxable.plus(bill.totalTaxable);
      totals.cgst = totals.cgst.plus(itc.elCgst);
      totals.sgst = totals.sgst.plus(itc.elSgst);
      totals.igst = totals.igst.plus(itc.elIgst);
      totals.cess = totals.cess.plus(itc.elCess);
      ineligTotals.cgst = ineligTotals.cgst.plus(itc.inCgst);
      ineligTotals.sgst = ineligTotals.sgst.plus(itc.inSgst);
      ineligTotals.igst = ineligTotals.igst.plus(itc.inIgst);
      ineligTotals.cess = ineligTotals.cess.plus(itc.inCess);
      totals.grand = totals.grand.plus(bill.grandTotal);
      addTds(tdsPayableMap, bill.tdsSection, bill.tdsAmount);
    }

    for (const dn of dns) {
      const effectiveVendorName = dn.vendorName ?? dn.partyNameFallback;
      const effectiveVendorGstin = dn.vendorName !== null ? dn.vendorGstin : dn.partyGstinFallback;
      const itc = dnLineItcMap.get(dn.id) ?? {
        ...emptyItc(),
        elCgst: toDecimal(dn.totalCgst),
        elSgst: toDecimal(dn.totalSgst),
        elIgst: toDecimal(dn.totalIgst),
        elCess: toDecimal(dn.totalCess),
      };
      const eligibleSum = itc.elCgst.plus(itc.elSgst).plus(itc.elIgst).plus(itc.elCess);
      const ineligibleSum = itc.inCgst.plus(itc.inSgst).plus(itc.inIgst).plus(itc.inCess);

      rows.push({
        documentType: "DEBIT_NOTE",
        documentNumber: dn.debitNoteNumber ?? "",
        documentDate: dn.debitNoteDate,
        vendorBillNumber: null,
        vendorBillDate: null,
        vendorName: effectiveVendorName,
        vendorGstin: effectiveVendorGstin,
        placeOfSupplyStateCode: dn.placeOfSupplyStateCode,
        supplyType: dn.supplyType,
        taxableAmount: toDecimal(dn.totalTaxable).negated().toFixed(MONEY_SCALE),
        cgstAmount: toDecimal(dn.totalCgst).negated().toFixed(MONEY_SCALE),
        sgstAmount: toDecimal(dn.totalSgst).negated().toFixed(MONEY_SCALE),
        igstAmount: toDecimal(dn.totalIgst).negated().toFixed(MONEY_SCALE),
        cessAmount: toDecimal(dn.totalCess).negated().toFixed(MONEY_SCALE),
        billTdsAmount: "0.0000",
        eligibleItcAmount: eligibleSum.negated().toFixed(MONEY_SCALE),
        ineligibleItcAmount: ineligibleSum.negated().toFixed(MONEY_SCALE),
        grandTotal: toDecimal(dn.grandTotal).negated().toFixed(MONEY_SCALE),
      });

      totals.taxable = totals.taxable.minus(dn.totalTaxable);
      totals.cgst = totals.cgst.minus(itc.elCgst);
      totals.sgst = totals.sgst.minus(itc.elSgst);
      totals.igst = totals.igst.minus(itc.elIgst);
      totals.cess = totals.cess.minus(itc.elCess);
      ineligTotals.cgst = ineligTotals.cgst.minus(itc.inCgst);
      ineligTotals.sgst = ineligTotals.sgst.minus(itc.inSgst);
      ineligTotals.igst = ineligTotals.igst.minus(itc.inIgst);
      ineligTotals.cess = ineligTotals.cess.minus(itc.inCess);
      totals.grand = totals.grand.minus(dn.grandTotal);
    }

    for (const p of periodPayments) {
      if (p.direction === "PAYMENT") {
        addTds(tdsPayableMap, p.tdsSection, p.tdsAmount);
      } else {
        addTds(tdsReceivableMap, p.tdsSection, p.tdsAmount);
      }
    }

    const totalItc = totals.cgst.plus(totals.sgst).plus(totals.igst).plus(totals.cess);
    const totalIneligibleItc = ineligTotals.cgst
      .plus(ineligTotals.sgst)
      .plus(ineligTotals.igst)
      .plus(ineligTotals.cess);

    return {
      companyId: query.companyId,
      fromDate: query.fromDate,
      toDate: query.toDate,
      disclaimer: GST_REPORT_DISCLAIMER,
      rows,
      netItcTotals: {
        taxableAmount: totals.taxable.toFixed(MONEY_SCALE),
        cgstInput: totals.cgst.toFixed(MONEY_SCALE),
        sgstInput: totals.sgst.toFixed(MONEY_SCALE),
        igstInput: totals.igst.toFixed(MONEY_SCALE),
        cessInput: totals.cess.toFixed(MONEY_SCALE),
        totalItc: totalItc.toFixed(MONEY_SCALE),
        grandTotal: totals.grand.toFixed(MONEY_SCALE),
      },
      ineligibleItcTotals: {
        cgst: ineligTotals.cgst.toFixed(MONEY_SCALE),
        sgst: ineligTotals.sgst.toFixed(MONEY_SCALE),
        igst: ineligTotals.igst.toFixed(MONEY_SCALE),
        cess: ineligTotals.cess.toFixed(MONEY_SCALE),
        total: totalIneligibleItc.toFixed(MONEY_SCALE),
      },
      tdsPayableBySection: Array.from(tdsPayableMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([section, amount]) => ({ section, amount: amount.toFixed(MONEY_SCALE) })),
      tdsReceivableBySection: Array.from(tdsReceivableMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([section, amount]) => ({ section, amount: amount.toFixed(MONEY_SCALE) })),
    };
  });
}

export function formatGstSalesRegisterCsv(report: GstSalesRegisterReport): string {
  return serializeCsv(
    [
      "Document Type",
      "Document Number",
      "Document Date",
      "Category",
      "Customer Name",
      "Customer GSTIN",
      "Place of Supply",
      "Supply Type",
      "Taxable Value",
      "CGST",
      "SGST",
      "IGST",
      "Cess",
      "Round Off",
      "Grand Total",
    ],
    report.rows.map((r) => [
      r.documentType,
      r.documentNumber,
      r.documentDate,
      r.category,
      r.customerName,
      r.customerGstin ?? "",
      r.placeOfSupplyStateCode,
      r.supplyType,
      { value: r.taxableAmount, numeric: true },
      { value: r.cgstAmount, numeric: true },
      { value: r.sgstAmount, numeric: true },
      { value: r.igstAmount, numeric: true },
      { value: r.cessAmount, numeric: true },
      { value: r.roundOff, numeric: true },
      { value: r.grandTotal, numeric: true },
    ]),
    { includeBom: true },
  );
}

export function formatGstPurchaseRegisterCsv(report: GstPurchaseRegisterReport): string {
  return serializeCsv(
    [
      "Document Type",
      "Document Number",
      "Document Date",
      "Vendor Bill Number",
      "Vendor Bill Date",
      "Vendor Name",
      "Vendor GSTIN",
      "Place of Supply",
      "Supply Type",
      "Taxable Value",
      "Input CGST",
      "Input SGST",
      "Input IGST",
      "Input Cess",
      "Bill TDS",
      "Eligible ITC",
      "Ineligible ITC (Sec 17(5))",
      "Grand Total",
    ],
    report.rows.map((r) => [
      r.documentType,
      r.documentNumber,
      r.documentDate,
      r.vendorBillNumber ?? "",
      r.vendorBillDate ?? "",
      r.vendorName,
      r.vendorGstin ?? "",
      r.placeOfSupplyStateCode,
      r.supplyType,
      { value: r.taxableAmount, numeric: true },
      { value: r.cgstAmount, numeric: true },
      { value: r.sgstAmount, numeric: true },
      { value: r.igstAmount, numeric: true },
      { value: r.cessAmount, numeric: true },
      { value: r.billTdsAmount, numeric: true },
      { value: r.eligibleItcAmount, numeric: true },
      { value: r.ineligibleItcAmount, numeric: true },
      { value: r.grandTotal, numeric: true },
    ]),
    { includeBom: true },
  );
}
