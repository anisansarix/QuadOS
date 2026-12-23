import { format } from "date-fns";
import type { Content, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";

import type { HsnSummaryRow } from "@/lib/gst";
import { getIndianStateName } from "@/lib/india";
import { formatInrAmountInWords, formatInrNumber, toDecimal } from "@/lib/money";
import { mergeCompanyPdfSettings, type CompanyPdfSettings } from "@/lib/pdf-settings";
import { toIstDate } from "@/lib/time";

export interface PdfComplianceOverlay {
  einvoice?: {
    irn: string;
    ackNumber: string;
    ackDate: string;
    signedQrCode: string;
  } | null;
  ewayBill?: {
    ewayBillNumber: string | null;
    validUntil: string | null;
    vehicleNumber: string | null;
  } | null;
}

export interface InvoicePdfLineData {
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

export interface InvoicePdfData {
  company: {
    name: string;
    legalName: string;
    pan: string | null;
  };
  branch: {
    name: string;
    gstin: string | null;
    stateCode: string;
    addressLine1: string | null;
    addressLine2: string | null;
    city: string | null;
    pincode: string | null;
  };
  invoice: {
    invoiceNumber: string | null;
    invoiceDate: string;
    dueDate: string;
    status: string;
    supplyType: string;
    placeOfSupplyStateCode: string;
    customerName: string;
    customerGstin: string | null;
    customerStateCode: string | null;
    billingAddress: Record<string, unknown> | null;
    shippingAddress: Record<string, unknown> | null;
    subtotal: string;
    totalDiscount: string;
    totalTaxable: string;
    totalCgst: string;
    totalSgst: string;
    totalIgst: string;
    totalCess: string;
    totalTax: string;
    roundOff: string;
    grandTotal: string;
    paidAmount: string;
    creditedAmount: string;
    balanceDue: string;
    hsnSummary: HsnSummaryRow[];
    notes: string | null;
    terms: string | null;
  };
  lines: InvoicePdfLineData[];
  compliance?: PdfComplianceOverlay | null;
}

function formatIstDateTime(iso: string): string {
  try {
    return `${format(toIstDate(iso), "dd-MMM-yyyy HH:mm")} IST`;
  } catch {
    return iso;
  }
}

function formatDateDisplay(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
  if (Number.isNaN(date.getTime())) return isoDate;
  return format(date, "dd-MMM-yyyy");
}

function formatAddressLines(addr: Record<string, unknown> | null | undefined): string {
  if (!addr) return "";
  return ["line1", "line2", "city", "state", "pincode"]
    .map((k) => (typeof addr[k] === "string" ? addr[k].trim() : ""))
    .filter(Boolean)
    .join(", ");
}

function fmtInr(value: string): string {
  return `INR ${formatInrNumber(value)}`;
}

export function buildGstInvoiceDocDefinition(
  data: InvoicePdfData,
  rawSettings?: unknown,
): TDocumentDefinitions {
  const settings: CompanyPdfSettings = mergeCompanyPdfSettings(rawSettings);
  const accent = settings.accentColor;
  const isDraft = data.invoice.status !== "POSTED";
  const isIntraState = data.invoice.supplyType === "INTRA_STATE";
  const isPureService =
    data.lines.length > 0 && data.lines.every((line) => line.itemType === "SERVICE");
  const hasDiscount = data.lines.some((line) => toDecimal(line.discountAmount).gt(0));
  const hasCess = toDecimal(data.invoice.totalCess).gt(0);

  const supplierStateLabel = `${getIndianStateName(data.branch.stateCode) ?? "Unknown"} (${data.branch.stateCode})`;
  const posStateLabel = `${getIndianStateName(data.invoice.placeOfSupplyStateCode) ?? "Unknown"} (${data.invoice.placeOfSupplyStateCode})`;
  const branchAddr = [
    data.branch.addressLine1,
    data.branch.addressLine2,
    data.branch.city,
    data.branch.pincode,
  ]
    .filter(Boolean)
    .join(", ");

  const title = isDraft ? "DRAFT INVOICE" : settings.headerTitle;
  const docNumber = data.invoice.invoiceNumber ?? "DRAFT";

  const leftHeaderStack: Content[] = [];
  if (settings.logoDataUrl) {
    leftHeaderStack.push({
      image: settings.logoDataUrl,
      fit: [110, 42],
      margin: [0, 0, 0, 6],
    });
  }
  leftHeaderStack.push(
    { text: data.company.legalName || data.company.name, fontSize: 13, bold: true, color: accent },
    ...(settings.tagline
      ? [{ text: settings.tagline, fontSize: 8.5, italics: true, color: "#475569" } as Content]
      : []),
    ...(branchAddr
      ? [{ text: branchAddr, fontSize: 8.5, color: "#334155", margin: [0, 2, 0, 0] } as Content]
      : []),
    {
      text: `GSTIN: ${data.branch.gstin ?? "Unregistered"}  |  State: ${supplierStateLabel}`,
      fontSize: 8.5,
      color: "#334155",
      margin: [0, 2, 0, 0],
    },
    ...(data.company.pan
      ? [{ text: `PAN: ${data.company.pan}`, fontSize: 8.5, color: "#334155" } as Content]
      : []),
  );

  // Dynamic line-item columns
  const headerCells: TableCell[] = [
    { text: "#", style: "tableHeader", alignment: "center" },
    { text: "Description", style: "tableHeader" },
    { text: isPureService ? "SAC" : "HSN/SAC", style: "tableHeader" },
  ];
  const widths: Array<string | number> = [18, "*", 50];

  if (!isPureService) {
    headerCells.push(
      { text: "Qty", style: "tableHeader", alignment: "right" },
      { text: "Unit", style: "tableHeader", alignment: "center" },
    );
    widths.push(36, 32);
  }

  headerCells.push({ text: "Rate", style: "tableHeader", alignment: "right" });
  widths.push(56);

  if (!isPureService && hasDiscount) {
    headerCells.push({ text: "Disc.", style: "tableHeader", alignment: "right" });
    widths.push(46);
  }

  headerCells.push({ text: "Taxable", style: "tableHeader", alignment: "right" });
  widths.push(60);

  if (isIntraState) {
    headerCells.push(
      { text: "CGST", style: "tableHeader", alignment: "right" },
      { text: "SGST", style: "tableHeader", alignment: "right" },
    );
    widths.push(52, 52);
  } else {
    headerCells.push({ text: "IGST", style: "tableHeader", alignment: "right" });
    widths.push(60);
  }

  if (hasCess) {
    headerCells.push({ text: "Cess", style: "tableHeader", alignment: "right" });
    widths.push(46);
  }

  headerCells.push({ text: "Total", style: "tableHeader", alignment: "right" });
  widths.push(64);

  const bodyRows: TableCell[][] = [headerCells];

  for (const line of data.lines) {
    const row: TableCell[] = [
      { text: String(line.lineNumber), fontSize: 8.5, alignment: "center" },
      { text: line.description, fontSize: 8.5 },
      { text: line.hsnSacCode, fontSize: 8 },
    ];

    if (!isPureService) {
      row.push(
        { text: formatInrNumber(line.quantity, 2), fontSize: 8.5, alignment: "right" },
        { text: line.unitOfMeasure, fontSize: 8, alignment: "center" },
      );
    }

    row.push({ text: formatInrNumber(line.unitPrice), fontSize: 8.5, alignment: "right" });

    if (!isPureService && hasDiscount) {
      row.push({ text: formatInrNumber(line.discountAmount), fontSize: 8.5, alignment: "right" });
    }

    row.push({ text: formatInrNumber(line.taxableAmount), fontSize: 8.5, alignment: "right" });

    if (isIntraState) {
      row.push(
        {
          text: `${formatInrNumber(line.cgstAmount)}\n(${Number(line.cgstPercent)}%)`,
          fontSize: 7.5,
          alignment: "right",
        },
        {
          text: `${formatInrNumber(line.sgstAmount)}\n(${Number(line.sgstPercent)}%)`,
          fontSize: 7.5,
          alignment: "right",
        },
      );
    } else {
      row.push({
        text: `${formatInrNumber(line.igstAmount)}\n(${Number(line.igstPercent)}%)`,
        fontSize: 7.5,
        alignment: "right",
      });
    }

    if (hasCess) {
      row.push({
        text: `${formatInrNumber(line.cessAmount)}\n(${Number(line.cessPercent)}%)`,
        fontSize: 7.5,
        alignment: "right",
      });
    }

    row.push({
      text: formatInrNumber(line.lineTotal),
      fontSize: 8.5,
      bold: true,
      alignment: "right",
    });

    bodyRows.push(row);
  }

  // Totals rows
  const totalsRows: TableCell[][] = [
    [
      { text: "Subtotal", fontSize: 8.5, color: "#475569" },
      { text: fmtInr(data.invoice.subtotal), fontSize: 8.5, alignment: "right" },
    ],
  ];
  if (toDecimal(data.invoice.totalDiscount).gt(0)) {
    totalsRows.push([
      { text: "Discount", fontSize: 8.5, color: "#475569" },
      { text: `- ${fmtInr(data.invoice.totalDiscount)}`, fontSize: 8.5, alignment: "right" },
    ]);
  }
  totalsRows.push([
    { text: "Taxable Value", fontSize: 8.5, color: "#475569" },
    { text: fmtInr(data.invoice.totalTaxable), fontSize: 8.5, alignment: "right" },
  ]);
  if (isIntraState) {
    totalsRows.push(
      [
        { text: "CGST", fontSize: 8.5, color: "#475569" },
        { text: fmtInr(data.invoice.totalCgst), fontSize: 8.5, alignment: "right" },
      ],
      [
        { text: "SGST", fontSize: 8.5, color: "#475569" },
        { text: fmtInr(data.invoice.totalSgst), fontSize: 8.5, alignment: "right" },
      ],
    );
  } else {
    totalsRows.push([
      { text: "IGST", fontSize: 8.5, color: "#475569" },
      { text: fmtInr(data.invoice.totalIgst), fontSize: 8.5, alignment: "right" },
    ]);
  }
  if (hasCess) {
    totalsRows.push([
      { text: "Cess", fontSize: 8.5, color: "#475569" },
      { text: fmtInr(data.invoice.totalCess), fontSize: 8.5, alignment: "right" },
    ]);
  }
  if (!toDecimal(data.invoice.roundOff).isZero()) {
    totalsRows.push([
      { text: "Round Off", fontSize: 8.5, color: "#475569" },
      { text: fmtInr(data.invoice.roundOff), fontSize: 8.5, alignment: "right" },
    ]);
  }
  totalsRows.push([
    { text: "Grand Total", fontSize: 10, bold: true, color: accent },
    {
      text: fmtInr(data.invoice.grandTotal),
      fontSize: 10,
      bold: true,
      alignment: "right",
      color: accent,
    },
  ]);
  if (!isDraft) {
    if (toDecimal(data.invoice.paidAmount).gt(0)) {
      totalsRows.push([
        { text: "Paid", fontSize: 8.5, color: "#475569" },
        { text: fmtInr(data.invoice.paidAmount), fontSize: 8.5, alignment: "right" },
      ]);
    }
    if (toDecimal(data.invoice.creditedAmount).gt(0)) {
      totalsRows.push([
        { text: "Credited", fontSize: 8.5, color: "#475569" },
        { text: fmtInr(data.invoice.creditedAmount), fontSize: 8.5, alignment: "right" },
      ]);
    }
    totalsRows.push([
      { text: "Balance Due", fontSize: 9, bold: true },
      { text: fmtInr(data.invoice.balanceDue), fontSize: 9, bold: true, alignment: "right" },
    ]);
  }

  const content: Content[] = [
    {
      columns: [
        { width: "*", stack: leftHeaderStack },
        {
          width: 190,
          stack: [
            { text: title, fontSize: 14, bold: true, color: accent, alignment: "right" },
            {
              text: `Invoice #: ${docNumber}`,
              fontSize: 9,
              bold: true,
              alignment: "right",
              margin: [0, 4, 0, 0],
            },
            {
              text: `Date: ${formatDateDisplay(data.invoice.invoiceDate)}`,
              fontSize: 8.5,
              alignment: "right",
              color: "#334155",
            },
            {
              text: `Due Date: ${formatDateDisplay(data.invoice.dueDate)}`,
              fontSize: 8.5,
              alignment: "right",
              color: "#334155",
            },
            {
              text: `Supply: ${isIntraState ? "Intra-State" : "Inter-State"}`,
              fontSize: 8.5,
              alignment: "right",
              color: "#334155",
            },
            {
              text: `Place of Supply: ${posStateLabel}`,
              fontSize: 8.5,
              alignment: "right",
              color: "#334155",
            },
            ...(data.compliance?.ewayBill?.ewayBillNumber
              ? [
                  {
                    text: `E-Way Bill #: ${data.compliance.ewayBill.ewayBillNumber}`,
                    fontSize: 8,
                    bold: true,
                    alignment: "right",
                    color: "#0F172A",
                    margin: [0, 3, 0, 0],
                  } as Content,
                  ...(data.compliance.ewayBill.validUntil
                    ? [
                        {
                          text: `EWB Valid Until: ${formatIstDateTime(data.compliance.ewayBill.validUntil)}`,
                          fontSize: 7.5,
                          alignment: "right",
                          color: "#475569",
                        } as Content,
                      ]
                    : []),
                  ...(data.compliance.ewayBill.vehicleNumber
                    ? [
                        {
                          text: `Vehicle #: ${data.compliance.ewayBill.vehicleNumber}`,
                          fontSize: 7.5,
                          alignment: "right",
                          color: "#475569",
                        } as Content,
                      ]
                    : []),
                ]
              : []),
          ],
        },
      ],
      margin: [0, 0, 0, 12],
    },
    {
      canvas: [{ type: "line", x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.5, lineColor: accent }],
      margin: [0, 0, 0, 10],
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
                        color: accent,
                      },
                      {
                        text: `IRN: ${data.compliance.einvoice.irn}`,
                        fontSize: 7,
                        bold: true,
                        color: "#0F172A",
                        margin: [0, 2, 0, 1],
                      },
                      {
                        text: `Ack No.: ${data.compliance.einvoice.ackNumber}   |   Ack Date: ${formatIstDateTime(data.compliance.einvoice.ackDate)}`,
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
            margin: [0, 0, 0, 10],
          } as Content,
        ]
      : []),
    {
      columns: [
        {
          width: "50%",
          stack: [
            { text: "BILL TO", fontSize: 7.5, bold: true, color: "#64748B" },
            { text: data.invoice.customerName, fontSize: 9.5, bold: true, margin: [0, 2, 0, 0] },
            {
              text: `GSTIN: ${data.invoice.customerGstin ?? "Unregistered"}`,
              fontSize: 8.5,
              color: "#334155",
            },
            ...(data.invoice.customerStateCode
              ? [
                  {
                    text: `State: ${getIndianStateName(data.invoice.customerStateCode) ?? "Unknown"} (${data.invoice.customerStateCode})`,
                    fontSize: 8.5,
                    color: "#334155",
                  } as Content,
                ]
              : []),
            ...(formatAddressLines(data.invoice.billingAddress)
              ? [
                  {
                    text: formatAddressLines(data.invoice.billingAddress),
                    fontSize: 8,
                    color: "#475569",
                  } as Content,
                ]
              : []),
          ],
        },
        {
          width: "50%",
          stack: [
            { text: "SHIP TO", fontSize: 7.5, bold: true, color: "#64748B" },
            {
              text:
                formatAddressLines(data.invoice.shippingAddress) ||
                formatAddressLines(data.invoice.billingAddress) ||
                data.invoice.customerName,
              fontSize: 8.5,
              color: "#334155",
              margin: [0, 2, 0, 0],
            },
          ],
        },
      ],
      margin: [0, 0, 0, 12],
    },
    {
      table: {
        headerRows: 1,
        widths,
        body: bodyRows,
      },
      layout: {
        fillColor: (rowIndex: number) =>
          rowIndex === 0 ? accent : rowIndex % 2 === 0 ? "#F8FAFC" : null,
        hLineColor: () => "#CBD5E1",
        vLineColor: () => "#E2E8F0",
        hLineWidth: () => 0.5,
        vLineWidth: () => 0.5,
      },
      margin: [0, 0, 0, 10],
    },
    {
      columns: [
        {
          width: "*",
          stack: [
            { text: "AMOUNT IN WORDS", fontSize: 7.5, bold: true, color: "#64748B" },
            {
              text: formatInrAmountInWords(data.invoice.grandTotal),
              fontSize: 8.5,
              bold: true,
              margin: [0, 2, 12, 0],
            },
          ],
        },
        {
          width: 220,
          table: {
            widths: ["*", 100],
            body: totalsRows,
          },
          layout: "lightHorizontalLines",
        },
      ],
      margin: [0, 0, 0, 12],
    },
  ];

  // HSN/SAC Summary
  if (settings.showHsnSummary && data.invoice.hsnSummary.length > 0) {
    const hsnBody: TableCell[][] = [
      [
        { text: isPureService ? "SAC" : "HSN/SAC", style: "summaryHeader" },
        { text: "Type", style: "summaryHeader" },
        { text: "Rate %", style: "summaryHeader", alignment: "right" },
        { text: "Taxable", style: "summaryHeader", alignment: "right" },
        { text: "CGST", style: "summaryHeader", alignment: "right" },
        { text: "SGST", style: "summaryHeader", alignment: "right" },
        { text: "IGST", style: "summaryHeader", alignment: "right" },
        { text: "Total Tax", style: "summaryHeader", alignment: "right" },
      ],
    ];
    for (const row of data.invoice.hsnSummary) {
      hsnBody.push([
        { text: row.hsnSacCode, fontSize: 7.5 },
        { text: row.taxType, fontSize: 7.5 },
        { text: `${Number(row.ratePercent)}%`, fontSize: 7.5, alignment: "right" },
        { text: formatInrNumber(row.taxableAmount), fontSize: 7.5, alignment: "right" },
        { text: formatInrNumber(row.cgstAmount), fontSize: 7.5, alignment: "right" },
        { text: formatInrNumber(row.sgstAmount), fontSize: 7.5, alignment: "right" },
        { text: formatInrNumber(row.igstAmount), fontSize: 7.5, alignment: "right" },
        { text: formatInrNumber(row.taxTotal), fontSize: 7.5, bold: true, alignment: "right" },
      ]);
    }
    content.push({
      text: "HSN / SAC Tax Summary",
      fontSize: 8.5,
      bold: true,
      color: accent,
      margin: [0, 4, 0, 3],
    });
    content.push({
      table: {
        headerRows: 1,
        widths: [60, 50, 40, "*", 52, 52, 52, 60],
        body: hsnBody,
      },
      layout: "lightHorizontalLines",
      margin: [0, 0, 0, 12],
    });
  }

  // Bank Details + Scannable UPI QR Code
  const hasBankInfo =
    settings.showBankDetails &&
    Boolean(
      settings.bankDetails?.bankName ||
      settings.bankDetails?.accountNumber ||
      settings.bankDetails?.ifscCode,
    );
  const balancePositive = toDecimal(data.invoice.balanceDue).gt(0);
  const shouldShowUpiQr =
    settings.showUpiQr && Boolean(settings.upiId) && !isDraft && balancePositive;

  if (hasBankInfo || shouldShowUpiQr) {
    const bankLines: string[] = [];
    if (settings.bankDetails?.accountHolderName) {
      bankLines.push(`Account Name: ${settings.bankDetails.accountHolderName}`);
    }
    if (settings.bankDetails?.bankName) bankLines.push(`Bank: ${settings.bankDetails.bankName}`);
    if (settings.bankDetails?.accountNumber) {
      bankLines.push(`A/C No.: ${settings.bankDetails.accountNumber}`);
    }
    if (settings.bankDetails?.ifscCode) bankLines.push(`IFSC: ${settings.bankDetails.ifscCode}`);
    if (settings.bankDetails?.branchName) {
      bankLines.push(`Branch: ${settings.bankDetails.branchName}`);
    }

    const upiPayUri = shouldShowUpiQr
      ? `upi://pay?pa=${encodeURIComponent(settings.upiId!)}&pn=${encodeURIComponent(data.company.name)}&am=${encodeURIComponent(toDecimal(data.invoice.balanceDue).toFixed(2))}&cu=INR&tn=${encodeURIComponent(docNumber)}`
      : null;

    content.push({
      columns: [
        {
          width: "*",
          stack: hasBankInfo
            ? [
                { text: "BANK DETAILS", fontSize: 7.5, bold: true, color: "#64748B" },
                ...bankLines.map(
                  (line) => ({ text: line, fontSize: 8.5, color: "#334155" }) as Content,
                ),
              ]
            : [],
        },
        ...(upiPayUri
          ? [
              {
                width: 110,
                stack: [
                  { text: "SCAN TO PAY (UPI)", fontSize: 7, bold: true, alignment: "center" },
                  { qr: upiPayUri, fit: 78, alignment: "center", margin: [0, 3, 0, 2] },
                  { text: settings.upiId!, fontSize: 7, color: "#475569", alignment: "center" },
                ],
              } as Content,
            ]
          : []),
      ],
      margin: [0, 4, 0, 12],
    });
  }

  // Notes, Terms & Authorized Signatory
  const notesStack: Content[] = [];
  if (settings.showNotesAndTerms) {
    if (data.invoice.notes) {
      notesStack.push(
        { text: "NOTES", fontSize: 7.5, bold: true, color: "#64748B" },
        { text: data.invoice.notes, fontSize: 8, color: "#334155", margin: [0, 1, 0, 6] },
      );
    }
    if (data.invoice.terms) {
      notesStack.push(
        { text: "TERMS & CONDITIONS", fontSize: 7.5, bold: true, color: "#64748B" },
        { text: data.invoice.terms, fontSize: 8, color: "#334155", margin: [0, 1, 0, 0] },
      );
    }
  }

  if (notesStack.length > 0 || settings.showSignatureBlock) {
    content.push({
      columns: [
        { width: "*", stack: notesStack },
        ...(settings.showSignatureBlock
          ? [
              {
                width: 160,
                stack: [
                  {
                    text: `For ${data.company.legalName || data.company.name}`,
                    fontSize: 8.5,
                    bold: true,
                    alignment: "right",
                  },
                  { text: "\n\n\n", fontSize: 8 },
                  {
                    text: settings.authorizedSignatoryLabel,
                    fontSize: 8,
                    color: "#475569",
                    alignment: "right",
                  },
                ],
              } as Content,
            ]
          : []),
      ],
      margin: [0, 8, 0, 0],
    });
  }

  return {
    pageSize: "A4",
    pageMargins: [40, 36, 40, 44],
    defaultStyle: {
      font: "Roboto",
      fontSize: 9,
      color: "#0F172A",
    },
    ...(isDraft
      ? {
          watermark: {
            text: "DRAFT",
            color: "#94A3B8",
            opacity: 0.18,
            bold: true,
            italics: false,
          },
        }
      : {}),
    styles: {
      tableHeader: {
        fontSize: 8,
        bold: true,
        color: "#FFFFFF",
        margin: [2, 3, 2, 3],
      },
      summaryHeader: {
        fontSize: 7.5,
        bold: true,
        color: "#334155",
      },
    },
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        {
          text: settings.footerNote ?? "",
          fontSize: 7.5,
          color: "#64748B",
          margin: [40, 12, 0, 0],
        },
        {
          text: `Page ${currentPage} of ${pageCount}`,
          fontSize: 7.5,
          color: "#64748B",
          alignment: "right",
          margin: [0, 12, 40, 0],
        },
      ],
    }),
    content,
  };
}
