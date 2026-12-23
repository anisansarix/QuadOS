import { format } from "date-fns";
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";

import type { HsnSummaryRow } from "@/lib/gst";
import { getIndianStateName } from "@/lib/india";
import { formatInrAmountInWords, formatInrNumber, toDecimal } from "@/lib/money";
import { mergeCompanyPdfSettings, type CompanyPdfSettings } from "@/lib/pdf-settings";
import { toIstDate } from "@/lib/time";
import type { PdfComplianceOverlay } from "@/server/pdf/gst-invoice.template";

export interface CommercialPdfLine {
  lineNumber: number;
  itemType: string;
  description: string;
  hsnSacCode: string;
  unitOfMeasure: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  cessAmount: string;
  lineTotal: string;
}

export interface CommercialPdfParty {
  name: string;
  gstin: string | null;
  stateCode: string;
  address?: string;
}

export interface CommercialPdfCompany {
  name: string;
  legalName: string;
  pan: string | null;
  branchName: string;
  branchGstin: string | null;
  branchStateCode: string;
  branchAddress: string;
}

export interface QuotationPdfData {
  company: CommercialPdfCompany;
  customer: CommercialPdfParty;
  quotation: {
    quotationNumber: string;
    quotationDate: string;
    validUntil: string | null;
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
    notes: string | null;
    terms: string | null;
  };
  lines: CommercialPdfLine[];
}

export interface CreditNotePdfData {
  company: CommercialPdfCompany;
  customer: CommercialPdfParty;
  originalInvoice: {
    invoiceNumber: string | null;
    invoiceDate: string;
  };
  creditNote: {
    creditNoteNumber: string | null;
    creditNoteDate: string;
    status: string;
    reason: string;
    restockItems: boolean;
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
    hsnSummary: HsnSummaryRow[];
  };
  lines: CommercialPdfLine[];
  compliance?: PdfComplianceOverlay | null;
}

function fmtIstDateTime(iso: string): string {
  try {
    return `${format(toIstDate(iso), "dd-MMM-yyyy HH:mm")} IST`;
  } catch {
    return iso;
  }
}

export interface PurchaseOrderPdfData {
  company: CommercialPdfCompany;
  vendor: CommercialPdfParty;
  deliveryWarehouseName: string | null;
  order: {
    orderNumber: string;
    orderDate: string;
    expectedDeliveryDate: string | null;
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
    notes: string | null;
    terms: string | null;
  };
  lines: CommercialPdfLine[];
}

function fmtDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
  return Number.isNaN(d.getTime()) ? isoDate : format(d, "dd-MMM-yyyy");
}

function fmtInr(value: string): string {
  return `INR ${formatInrNumber(value)}`;
}

function stateLabel(code: string): string {
  return `${getIndianStateName(code) ?? "Unknown"} (${code})`;
}

function buildBrandHeader(
  company: CommercialPdfCompany,
  title: string,
  metaRows: Array<[string, string]>,
  settings: CompanyPdfSettings,
): Content {
  const leftStack: Content[] = [];
  if (settings.logoDataUrl) {
    leftStack.push({ image: settings.logoDataUrl, fit: [120, 44], margin: [0, 0, 0, 4] });
  }
  leftStack.push({ text: company.legalName || company.name, style: "companyName" });
  if (settings.tagline) {
    leftStack.push({ text: settings.tagline, fontSize: 8, color: "#64748B", margin: [0, 1, 0, 2] });
  }
  if (company.branchAddress) {
    leftStack.push({ text: company.branchAddress, fontSize: 8, color: "#334155" });
  }
  leftStack.push({
    text: [
      `Branch: ${company.branchName}`,
      company.branchGstin ? ` | GSTIN: ${company.branchGstin}` : "",
      company.pan ? ` | PAN: ${company.pan}` : "",
    ].join(""),
    fontSize: 8,
    color: "#334155",
    margin: [0, 2, 0, 0],
  });
  leftStack.push({
    text: `State: ${stateLabel(company.branchStateCode)}`,
    fontSize: 8,
    color: "#334155",
  });

  const metaTableBody: TableCell[][] = metaRows.map(([k, v]) => [
    { text: k, fontSize: 8, color: "#475569", border: [false, false, false, false] },
    {
      text: v,
      fontSize: 8,
      bold: true,
      alignment: "right",
      color: "#0F172A",
      border: [false, false, false, false],
    },
  ]);

  return {
    columns: [
      { width: "60%", stack: leftStack },
      {
        width: "40%",
        stack: [
          {
            text: title,
            fontSize: 15,
            bold: true,
            alignment: "right",
            color: settings.accentColor,
            margin: [0, 0, 0, 6],
          },
          {
            table: { widths: ["*", "auto"], body: metaTableBody },
            layout: "noBorders",
          },
        ],
      },
    ],
    margin: [0, 0, 0, 10],
  };
}

function buildLineItemsTable(
  lines: CommercialPdfLine[],
  isIntraState: boolean,
  accent: string,
  taxPrefix: string,
): Content {
  const isPureService = lines.length > 0 && lines.every((l) => l.itemType === "SERVICE");
  const codeLabel = isPureService ? "SAC" : "HSN/SAC";

  const headers: TableCell[] = [
    { text: "#", style: "th", fillColor: accent },
    { text: "Description", style: "th", fillColor: accent },
    { text: codeLabel, style: "th", fillColor: accent },
    ...(isPureService
      ? []
      : [{ text: "Qty", style: "th", alignment: "right" as const, fillColor: accent }]),
    { text: "Rate", style: "th", alignment: "right", fillColor: accent },
    { text: "Taxable", style: "th", alignment: "right", fillColor: accent },
    ...(isIntraState
      ? [
          {
            text: `${taxPrefix} CGST`,
            style: "th",
            alignment: "right" as const,
            fillColor: accent,
          },
          {
            text: `${taxPrefix} SGST`,
            style: "th",
            alignment: "right" as const,
            fillColor: accent,
          },
        ]
      : [
          {
            text: `${taxPrefix} IGST`,
            style: "th",
            alignment: "right" as const,
            fillColor: accent,
          },
        ]),
    { text: "Total", style: "th", alignment: "right", fillColor: accent },
  ];

  const body: TableCell[][] = [headers];
  for (const l of lines) {
    body.push([
      { text: String(l.lineNumber), style: "td" },
      { text: l.description, style: "td" },
      { text: l.hsnSacCode, style: "td" },
      ...(isPureService
        ? []
        : [
            {
              text: `${Number(l.quantity)} ${l.unitOfMeasure}`,
              style: "td",
              alignment: "right" as const,
            },
          ]),
      { text: formatInrNumber(l.unitPrice), style: "td", alignment: "right" },
      { text: formatInrNumber(l.taxableAmount), style: "td", alignment: "right" },
      ...(isIntraState
        ? [
            { text: formatInrNumber(l.cgstAmount), style: "td", alignment: "right" as const },
            { text: formatInrNumber(l.sgstAmount), style: "td", alignment: "right" as const },
          ]
        : [{ text: formatInrNumber(l.igstAmount), style: "td", alignment: "right" as const }]),
      { text: formatInrNumber(l.lineTotal), style: "td", alignment: "right", bold: true },
    ]);
  }

  const widths: Array<string | number> = isPureService
    ? isIntraState
      ? [18, "*", 52, 58, 62, 52, 52, 66]
      : [18, "*", 58, 66, 70, 62, 74]
    : isIntraState
      ? [16, "*", 46, 48, 52, 58, 48, 48, 62]
      : [16, "*", 50, 52, 58, 64, 58, 68];

  return {
    table: { headerRows: 1, widths, body },
    layout: {
      hLineColor: () => "#CBD5E1",
      vLineColor: () => "#E2E8F0",
      paddingLeft: () => 4,
      paddingRight: () => 4,
      paddingTop: () => 4,
      paddingBottom: () => 4,
    },
    margin: [0, 8, 0, 10],
  };
}

function buildTotalsBlock(
  totals: {
    subtotal: string;
    totalDiscount: string;
    totalTaxable: string;
    totalCgst: string;
    totalSgst: string;
    totalIgst: string;
    totalCess: string;
    roundOff: string;
    grandTotal: string;
  },
  isIntraState: boolean,
  accent: string,
  taxPrefix: string,
): Content {
  const rows: TableCell[][] = [
    [
      { text: "Taxable Value", fontSize: 8.5, color: "#475569" },
      { text: fmtInr(totals.totalTaxable), fontSize: 8.5, alignment: "right" },
    ],
  ];
  if (toDecimal(totals.totalDiscount).gt(0)) {
    rows.unshift([
      { text: "Discount", fontSize: 8.5, color: "#475569" },
      { text: `-${fmtInr(totals.totalDiscount)}`, fontSize: 8.5, alignment: "right" },
    ]);
  }
  if (isIntraState) {
    rows.push(
      [
        { text: `${taxPrefix} CGST`, fontSize: 8.5, color: "#475569" },
        { text: fmtInr(totals.totalCgst), fontSize: 8.5, alignment: "right" },
      ],
      [
        { text: `${taxPrefix} SGST`, fontSize: 8.5, color: "#475569" },
        { text: fmtInr(totals.totalSgst), fontSize: 8.5, alignment: "right" },
      ],
    );
  } else {
    rows.push([
      { text: `${taxPrefix} IGST`, fontSize: 8.5, color: "#475569" },
      { text: fmtInr(totals.totalIgst), fontSize: 8.5, alignment: "right" },
    ]);
  }
  if (toDecimal(totals.totalCess).gt(0)) {
    rows.push([
      { text: "Cess", fontSize: 8.5, color: "#475569" },
      { text: fmtInr(totals.totalCess), fontSize: 8.5, alignment: "right" },
    ]);
  }
  if (!toDecimal(totals.roundOff).isZero()) {
    rows.push([
      { text: "Round-Off", fontSize: 8.5, color: "#475569" },
      { text: fmtInr(totals.roundOff), fontSize: 8.5, alignment: "right" },
    ]);
  }
  rows.push([
    { text: "Grand Total", fontSize: 10, bold: true, color: accent },
    {
      text: fmtInr(totals.grandTotal),
      fontSize: 10,
      bold: true,
      alignment: "right",
      color: accent,
    },
  ]);

  return {
    columns: [
      {
        width: "55%",
        stack: [
          { text: "Amount in Words", fontSize: 8, bold: true, color: "#334155" },
          {
            text: formatInrAmountInWords(totals.grandTotal),
            fontSize: 8.5,
            italics: true,
            color: "#0F172A",
            margin: [0, 2, 0, 0],
          },
        ],
      },
      {
        width: "45%",
        table: { widths: ["*", "auto"], body: rows },
        layout: "noBorders",
      },
    ],
    margin: [0, 4, 0, 12],
  };
}

function buildSignatoryAndFooter(
  companyLegalName: string,
  settings: CompanyPdfSettings,
  notes?: string | null,
  terms?: string | null,
): Content[] {
  const blocks: Content[] = [];
  if (settings.showNotesAndTerms && (notes || terms)) {
    const stack: Content[] = [];
    if (notes) stack.push({ text: `Notes: ${notes}`, fontSize: 8, color: "#334155" });
    if (terms) {
      stack.push({ text: `Terms: ${terms}`, fontSize: 8, color: "#334155", margin: [0, 2, 0, 0] });
    }
    blocks.push({ stack, margin: [0, 0, 0, 10] });
  }
  if (settings.showSignatureBlock) {
    blocks.push({
      stack: [
        { text: `For ${companyLegalName}`, fontSize: 8.5, bold: true, alignment: "right" },
        { text: " ", margin: [0, 24, 0, 0] },
        {
          text: settings.authorizedSignatoryLabel,
          fontSize: 8,
          color: "#475569",
          alignment: "right",
        },
      ],
      margin: [0, 8, 0, 8],
    });
  }
  if (settings.footerNote) {
    blocks.push({
      text: settings.footerNote,
      fontSize: 7.5,
      color: "#64748B",
      alignment: "center",
      margin: [0, 8, 0, 0],
    });
  }
  return blocks;
}

const SHARED_STYLES = {
  companyName: { fontSize: 13, bold: true, color: "#0F172A" },
  th: { fontSize: 8, bold: true, color: "#FFFFFF" },
  td: { fontSize: 8, color: "#0F172A" },
};

export function buildQuotationDocDefinition(
  data: QuotationPdfData,
  rawSettings?: unknown,
): TDocumentDefinitions {
  const settings = mergeCompanyPdfSettings(rawSettings);
  const isDraft = data.quotation.status === "DRAFT";
  const isIntra = data.quotation.supplyType === "INTRA_STATE";

  const content: Content[] = [
    buildBrandHeader(
      data.company,
      isDraft ? "DRAFT QUOTATION" : "QUOTATION",
      [
        ["Quotation #", data.quotation.quotationNumber],
        ["Date", fmtDate(data.quotation.quotationDate)],
        ...(data.quotation.validUntil
          ? [["Valid Until", fmtDate(data.quotation.validUntil)] as [string, string]]
          : []),
        ["Status", data.quotation.status],
      ],
      settings,
    ),
    {
      canvas: [
        {
          type: "line",
          x1: 0,
          y1: 0,
          x2: 515,
          y2: 0,
          lineWidth: 1.5,
          lineColor: settings.accentColor,
        },
      ],
      margin: [0, 0, 0, 8],
    },
    {
      columns: [
        {
          width: "60%",
          stack: [
            { text: "Prepared For", fontSize: 8, bold: true, color: "#64748B" },
            { text: data.customer.name, fontSize: 9.5, bold: true, margin: [0, 1, 0, 0] },
            ...(data.customer.gstin
              ? [{ text: `GSTIN: ${data.customer.gstin}`, fontSize: 8, color: "#334155" }]
              : []),
            {
              text: `State: ${stateLabel(data.customer.stateCode)}`,
              fontSize: 8,
              color: "#334155",
            },
          ],
        },
        {
          width: "40%",
          stack: [
            { text: "Place of Supply", fontSize: 8, bold: true, color: "#64748B" },
            {
              text: stateLabel(data.quotation.placeOfSupplyStateCode),
              fontSize: 8.5,
              margin: [0, 1, 0, 0],
            },
          ],
        },
      ],
    },
    buildLineItemsTable(data.lines, isIntra, settings.accentColor, ""),
    buildTotalsBlock(data.quotation, isIntra, settings.accentColor, ""),
    ...buildSignatoryAndFooter(
      data.company.legalName || data.company.name,
      settings,
      data.quotation.notes,
      data.quotation.terms,
    ),
  ];

  return {
    pageSize: "A4",
    pageMargins: [40, 36, 40, 40],
    watermark: isDraft ? { text: "DRAFT", color: "#94A3B8", opacity: 0.16, bold: true } : undefined,
    content,
    styles: SHARED_STYLES,
    defaultStyle: { font: "Roboto" },
  };
}

export function buildCreditNoteDocDefinition(
  data: CreditNotePdfData,
  rawSettings?: unknown,
): TDocumentDefinitions {
  const settings = mergeCompanyPdfSettings(rawSettings);
  const isDraft = data.creditNote.status !== "POSTED";
  const isIntra = data.creditNote.supplyType === "INTRA_STATE";

  const content: Content[] = [
    buildBrandHeader(
      data.company,
      isDraft ? "DRAFT CREDIT NOTE" : "CREDIT NOTE",
      [
        ["Credit Note #", data.creditNote.creditNoteNumber ?? "DRAFT"],
        ["Date", fmtDate(data.creditNote.creditNoteDate)],
        ["Original Invoice #", data.originalInvoice.invoiceNumber ?? "—"],
        ["Original Invoice Date", fmtDate(data.originalInvoice.invoiceDate)],
        ["Restock Items", data.creditNote.restockItems ? "Yes" : "No"],
        ...(data.compliance?.ewayBill?.ewayBillNumber
          ? [
              ["E-Way Bill #", data.compliance.ewayBill.ewayBillNumber] as [string, string],
              ...(data.compliance.ewayBill.validUntil
                ? [
                    ["EWB Valid Until", fmtIstDateTime(data.compliance.ewayBill.validUntil)] as [
                      string,
                      string,
                    ],
                  ]
                : []),
              ...(data.compliance.ewayBill.vehicleNumber
                ? [["Vehicle #", data.compliance.ewayBill.vehicleNumber] as [string, string]]
                : []),
            ]
          : []),
      ],
      settings,
    ),
    {
      canvas: [
        {
          type: "line",
          x1: 0,
          y1: 0,
          x2: 515,
          y2: 0,
          lineWidth: 1.5,
          lineColor: settings.accentColor,
        },
      ],
      margin: [0, 0, 0, 8],
    },
    ...(!isDraft && data.compliance?.einvoice
      ? [
          {
            table: {
              widths: ["*", 92],
              body: [
                [
                  {
                    stack: [
                      {
                        text: "E-INVOICE (IRN) ACKNOWLEDGEMENT",
                        fontSize: 7,
                        bold: true,
                        color: settings.accentColor,
                      },
                      {
                        text: `IRN: ${data.compliance.einvoice.irn}`,
                        fontSize: 7,
                        bold: true,
                        color: "#0F172A",
                        margin: [0, 2, 0, 1],
                      },
                      {
                        text: `Ack No.: ${data.compliance.einvoice.ackNumber}   |   Ack Date: ${fmtIstDateTime(data.compliance.einvoice.ackDate)}`,
                        fontSize: 7.5,
                        color: "#334155",
                      },
                    ],
                    margin: [6, 5, 6, 5],
                    border: [true, true, false, true],
                  },
                  {
                    stack: [
                      {
                        qr: data.compliance.einvoice.signedQrCode,
                        fit: 78,
                        alignment: "center",
                      },
                      {
                        text: "Signed IRP QR",
                        fontSize: 6.5,
                        color: "#475569",
                        alignment: "center",
                        margin: [0, 2, 0, 0],
                      },
                    ],
                    margin: [4, 4, 4, 4],
                    border: [false, true, true, true],
                  },
                ],
              ],
            },
            layout: {
              hLineColor: () => "#CBD5E1",
              vLineColor: () => "#CBD5E1",
              fillColor: () => "#F8FAFC",
            },
            margin: [0, 0, 0, 8],
          } as Content,
        ]
      : []),
    {
      columns: [
        {
          width: "60%",
          stack: [
            { text: "Customer", fontSize: 8, bold: true, color: "#64748B" },
            { text: data.customer.name, fontSize: 9.5, bold: true, margin: [0, 1, 0, 0] },
            ...(data.customer.gstin
              ? [{ text: `GSTIN: ${data.customer.gstin}`, fontSize: 8, color: "#334155" }]
              : []),
            {
              text: `State: ${stateLabel(data.customer.stateCode)}`,
              fontSize: 8,
              color: "#334155",
            },
          ],
        },
        {
          width: "40%",
          stack: [
            { text: "Reason", fontSize: 8, bold: true, color: "#64748B" },
            { text: data.creditNote.reason, fontSize: 8.5, margin: [0, 1, 0, 0] },
          ],
        },
      ],
    },
    buildLineItemsTable(data.lines, isIntra, settings.accentColor, ""),
    buildTotalsBlock(data.creditNote, isIntra, settings.accentColor, ""),
  ];

  if (settings.showHsnSummary && data.creditNote.hsnSummary.length > 0) {
    content.push({
      text: "HSN/SAC Summary",
      fontSize: 8.5,
      bold: true,
      margin: [0, 2, 0, 3],
    });
    const hsnBody: TableCell[][] = [
      [
        { text: "HSN/SAC", style: "th", fillColor: "#475569" },
        { text: "Rate %", style: "th", alignment: "right", fillColor: "#475569" },
        { text: "Taxable", style: "th", alignment: "right", fillColor: "#475569" },
        { text: "CGST", style: "th", alignment: "right", fillColor: "#475569" },
        { text: "SGST", style: "th", alignment: "right", fillColor: "#475569" },
        { text: "IGST", style: "th", alignment: "right", fillColor: "#475569" },
        { text: "Total Tax", style: "th", alignment: "right", fillColor: "#475569" },
      ],
      ...data.creditNote.hsnSummary.map((h) => [
        { text: h.hsnSacCode, style: "td" },
        { text: `${Number(h.ratePercent)}%`, style: "td", alignment: "right" as const },
        { text: formatInrNumber(h.taxableAmount), style: "td", alignment: "right" as const },
        { text: formatInrNumber(h.cgstAmount), style: "td", alignment: "right" as const },
        { text: formatInrNumber(h.sgstAmount), style: "td", alignment: "right" as const },
        { text: formatInrNumber(h.igstAmount), style: "td", alignment: "right" as const },
        { text: formatInrNumber(h.taxTotal), style: "td", alignment: "right" as const },
      ]),
    ];
    content.push({
      table: { headerRows: 1, widths: ["*", 46, 68, 60, 60, 60, 68], body: hsnBody },
      layout: "lightHorizontalLines",
      margin: [0, 0, 0, 10],
    });
  }

  content.push(...buildSignatoryAndFooter(data.company.legalName || data.company.name, settings));

  return {
    pageSize: "A4",
    pageMargins: [40, 36, 40, 40],
    watermark: isDraft ? { text: "DRAFT", color: "#94A3B8", opacity: 0.16, bold: true } : undefined,
    content,
    styles: SHARED_STYLES,
    defaultStyle: { font: "Roboto" },
  };
}

export function buildPurchaseOrderDocDefinition(
  data: PurchaseOrderPdfData,
  rawSettings?: unknown,
): TDocumentDefinitions {
  const settings = mergeCompanyPdfSettings(rawSettings);
  const isDraft = data.order.status === "DRAFT";
  const isIntra = data.order.supplyType === "INTRA_STATE";

  const content: Content[] = [
    buildBrandHeader(
      data.company,
      isDraft ? "DRAFT PURCHASE ORDER" : "PURCHASE ORDER",
      [
        ["PO #", data.order.orderNumber],
        ["Order Date", fmtDate(data.order.orderDate)],
        ...(data.order.expectedDeliveryDate
          ? [["Expected Delivery", fmtDate(data.order.expectedDeliveryDate)] as [string, string]]
          : []),
        ["Status", data.order.status],
      ],
      settings,
    ),
    {
      canvas: [
        {
          type: "line",
          x1: 0,
          y1: 0,
          x2: 515,
          y2: 0,
          lineWidth: 1.5,
          lineColor: settings.accentColor,
        },
      ],
      margin: [0, 0, 0, 8],
    },
    {
      columns: [
        {
          width: "55%",
          stack: [
            { text: "To (Vendor)", fontSize: 8, bold: true, color: "#64748B" },
            { text: data.vendor.name, fontSize: 9.5, bold: true, margin: [0, 1, 0, 0] },
            ...(data.vendor.gstin
              ? [{ text: `GSTIN: ${data.vendor.gstin}`, fontSize: 8, color: "#334155" }]
              : []),
            { text: `State: ${stateLabel(data.vendor.stateCode)}`, fontSize: 8, color: "#334155" },
            ...(data.vendor.address
              ? [{ text: data.vendor.address, fontSize: 8, color: "#334155" }]
              : []),
          ],
        },
        {
          width: "45%",
          stack: [
            { text: "Deliver To", fontSize: 8, bold: true, color: "#64748B" },
            {
              text: data.deliveryWarehouseName ?? data.company.branchName,
              fontSize: 9,
              bold: true,
              margin: [0, 1, 0, 0],
            },
            ...(data.company.branchAddress
              ? [{ text: data.company.branchAddress, fontSize: 8, color: "#334155" }]
              : []),
            {
              text: `Place of Supply: ${stateLabel(data.order.placeOfSupplyStateCode)}`,
              fontSize: 8,
              color: "#334155",
            },
          ],
        },
      ],
    },
    buildLineItemsTable(data.lines, isIntra, settings.accentColor, "Input"),
    buildTotalsBlock(data.order, isIntra, settings.accentColor, "Input"),
    ...buildSignatoryAndFooter(
      data.company.legalName || data.company.name,
      settings,
      data.order.notes,
      data.order.terms,
    ),
  ];

  return {
    pageSize: "A4",
    pageMargins: [40, 36, 40, 40],
    watermark: isDraft ? { text: "DRAFT", color: "#94A3B8", opacity: 0.16, bold: true } : undefined,
    content,
    styles: SHARED_STYLES,
    defaultStyle: { font: "Roboto" },
  };
}
