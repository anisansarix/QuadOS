"use client";

import { Download, FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import {
  DocumentCompliancePanel,
  type SerializedComplianceStatus,
} from "@/components/compliance/DocumentCompliancePanel";
import {
  DocumentLineEditor,
  toSalesLinePayload,
  type CatalogItemOption,
  type SalesEditorLine,
  type TaxRateOption,
} from "@/components/sales/DocumentLineEditor";
import {
  InvoiceDispatchPanel,
  type SerializedDispatch,
} from "@/components/sales/InvoiceDispatchPanel";
import { SalesStatusBadge } from "@/components/sales/SalesStatusBadge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InlineVoidDocumentForm } from "@/components/ui/InlineVoidDocumentForm";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { RoundingMode } from "@/lib/gst";
import { useIdempotencyKey } from "@/lib/idempotency-client";
import { INDIAN_STATE_CODES, getIndianStateName } from "@/lib/india";
import { formatInrAmountInWords, formatInrNumber, toDecimal } from "@/lib/money";
import { formatIstDate } from "@/lib/time";

interface InvoiceDetail {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string | null;
  customerId: string;
  invoiceNumber: string | null;
  invoiceDate: string;
  dueDate: string;
  status: string;
  paymentStatus: string;
  supplyType: string;
  roundingMode: string;
  supplierStateCode: string;
  placeOfSupplyStateCode: string;
  customerName: string;
  customerGstin: string | null;
  subtotal: string;
  totalDiscount: string;
  totalTaxable: string;
  totalCgst: string;
  totalSgst: string;
  totalIgst: string;
  totalCess: string;
  roundOff: string;
  grandTotal: string;
  paidAmount: string;
  creditedAmount: string;
  balanceDue: string;
  notes: string | null;
  terms: string | null;
  journalEntryId: string | null;
  lines: Array<{
    id: string;
    lineNumber: number;
    itemId: string | null;
    itemType: string;
    description: string;
    hsnSacCode: string;
    unitOfMeasure: string;
    quantity: string;
    unitPrice: string;
    discountAmount: string;
    taxRateId: string | null;
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    lineTotal: string;
  }>;
}

export function InvoiceDetailClient({
  invoice,
  branchName,
  warehouses,
  items,
  taxRates,
  complianceStatus,
  customerEmail,
  initialDispatches,
  canWrite,
  canPost,
}: {
  invoice: InvoiceDetail;
  branchName: string;
  warehouses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  items: CatalogItemOption[];
  taxRates: TaxRateOption[];
  complianceStatus: SerializedComplianceStatus | null;
  customerEmail: string | null;
  initialDispatches: SerializedDispatch[];
  canWrite: boolean;
  canPost: boolean;
}) {
  const router = useRouter();
  const postIdemKey = useIdempotencyKey();
  const receiptIdemKey = useIdempotencyKey();
  const isDraft = invoice.status === "DRAFT";
  const isPosted = invoice.status === "POSTED";

  // Draft edit state
  const [warehouseId, setWarehouseId] = useState(invoice.warehouseId ?? "");
  const [invoiceDate, setInvoiceDate] = useState(invoice.invoiceDate);
  const [dueDate, setDueDate] = useState(invoice.dueDate);
  const [placeOfSupplyStateCode, setPlaceOfSupplyStateCode] = useState(
    invoice.placeOfSupplyStateCode,
  );
  const [notes, setNotes] = useState(invoice.notes ?? "");
  const [terms, setTerms] = useState(invoice.terms ?? "");
  const [lines, setLines] = useState<SalesEditorLine[]>(() =>
    invoice.lines.map((l) => ({
      key: l.id,
      itemId: l.itemId ?? "",
      itemType: l.itemType === "SERVICE" ? "SERVICE" : "GOODS",
      description: l.description,
      hsnSacCode: l.hsnSacCode,
      unitOfMeasure: l.unitOfMeasure,
      quantity: String(Number(l.quantity)),
      unitPrice: Number(l.unitPrice).toFixed(2),
      discountAmount: Number(l.discountAmount).toFixed(2),
      taxRateId: l.taxRateId ?? "",
    })),
  );

  // Payment receipt inline panel state
  const [showReceiptForm, setShowReceiptForm] = useState(false);
  const [showVoidForm, setShowVoidForm] = useState(false);
  const [receiptDate, setReceiptDate] = useState(() => formatIstDate(new Date()));
  const [paymentMode, setPaymentMode] = useState<"BANK_TRANSFER" | "UPI" | "CHEQUE" | "CASH">(
    "BANK_TRANSFER",
  );
  const [referenceNumber, setReferenceNumber] = useState("");
  const [netAmount, setNetAmount] = useState(() => Number(invoice.balanceDue).toFixed(2));
  const [tdsAmount, setTdsAmount] = useState("0.00");
  const [tdsSection, setTdsSection] = useState("");
  const [receiptNotes, setReceiptNotes] = useState("");

  // Credit Note inline panel state
  const [showCreditNoteForm, setShowCreditNoteForm] = useState(false);
  const [cnDate, setCnDate] = useState(() => formatIstDate(new Date()));
  const [cnReason, setCnReason] = useState("");
  const [cnRestockItems, setCnRestockItems] = useState(false);
  const [cnLines, setCnLines] = useState<SalesEditorLine[]>(() =>
    invoice.lines.map((l) => ({
      key: `cn-${l.id}`,
      itemId: l.itemId ?? "",
      itemType: l.itemType === "SERVICE" ? "SERVICE" : "GOODS",
      description: l.description,
      hsnSacCode: l.hsnSacCode,
      unitOfMeasure: l.unitOfMeasure,
      quantity: String(Number(l.quantity)),
      unitPrice: Number(l.unitPrice).toFixed(2),
      discountAmount: Number(l.discountAmount).toFixed(2),
      taxRateId: l.taxRateId ?? "",
    })),
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSaveDraft(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/v1/sales/invoices/${invoice.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId: warehouseId || null,
          invoiceDate,
          dueDate,
          placeOfSupplyStateCode,
          notes: notes.trim() || null,
          terms: terms.trim() || null,
          lines: toSalesLinePayload(lines),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to update draft invoice.");
        return;
      }
      setSuccess("Draft invoice updated.");
      router.refresh();
    } catch {
      setError("Network error while updating draft invoice.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePostInvoice() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const idempotencyKey = postIdemKey.getKey(
        JSON.stringify({ action: "post_invoice", invoiceId: invoice.id }),
      );
      const res = await fetch(`/api/v1/sales/invoices/${invoice.id}/post`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        data?: { invoiceNumber?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to post invoice.");
        return;
      }
      postIdemKey.reset();
      setSuccess(`Invoice posted as ${json.data?.invoiceNumber ?? "sequential number"}.`);
      router.refresh();
    } catch {
      setError("Network error while posting invoice.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordReceipt(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    const gross = toDecimal(netAmount || "0").plus(toDecimal(tdsAmount || "0"));
    try {
      const body = {
        companyId: invoice.companyId,
        branchId: invoice.branchId,
        customerId: invoice.customerId,
        paymentDate: receiptDate,
        paymentMode,
        referenceNumber: referenceNumber.trim() || null,
        netAmount: toDecimal(netAmount || "0").toFixed(4),
        tdsAmount: toDecimal(tdsAmount || "0").toFixed(4),
        tdsSection: tdsSection.trim() || null,
        notes: receiptNotes.trim() || null,
        allocations: [{ salesInvoiceId: invoice.id, amount: gross.toFixed(4) }],
      };
      const idempotencyKey = receiptIdemKey.getKey(JSON.stringify({ action: "receipt", body }));
      const res = await fetch("/api/v1/sales/receipts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as {
        data?: { paymentNumber?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to record payment receipt.");
        return;
      }
      receiptIdemKey.reset();
      setSuccess(`Receipt ${json.data?.paymentNumber ?? ""} recorded.`);
      setShowReceiptForm(false);
      router.refresh();
    } catch {
      setError("Network error while recording receipt.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCreditNote(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/v1/sales/credit-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          salesInvoiceId: invoice.id,
          creditNoteDate: cnDate,
          reason: cnReason.trim(),
          restockItems: cnRestockItems,
          warehouseId: invoice.warehouseId,
          lines: toSalesLinePayload(cnLines).map((line, idx) => ({
            salesInvoiceLineId: cnLines[idx]!.key.replace(/^cn-/, ""),
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountAmount: line.discountAmount,
            description: line.description,
          })),
        }),
      });
      const json = (await res.json()) as {
        data?: { id: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.data?.id) {
        setError(json.error?.message ?? "Failed to create draft credit note.");
        return;
      }
      router.push(`/app/sales/credit-notes/${json.data.id}`);
      router.refresh();
    } catch {
      setError("Network error while creating credit note.");
    } finally {
      setBusy(false);
    }
  }

  const hasBalance = toDecimal(invoice.balanceDue).gt(0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
              {invoice.invoiceNumber ?? "Draft Tax Invoice"}
            </h1>
            <SalesStatusBadge status={invoice.status} />
            {isPosted ? <SalesStatusBadge status={invoice.paymentStatus} /> : null}
          </div>
          <p className="text-sm text-[var(--q-ink-muted)]">
            <Link href="/app/sales/invoices" className="hover:underline">
              Tax Invoices
            </Link>{" "}
            / {invoice.customerName}
            {invoice.customerGstin ? ` (${invoice.customerGstin})` : ""} • {branchName}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a
              href={`/api/v1/sales/invoices/${invoice.id}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              {isDraft ? "Preview Draft PDF" : "View PDF"}
            </a>
          </Button>
          {isPosted ? (
            <Button asChild variant="outline" size="sm">
              <a href={`/api/v1/sales/invoices/${invoice.id}/pdf?download=1`}>
                <Download className="h-4 w-4" aria-hidden="true" />
                Download PDF
              </a>
            </Button>
          ) : null}
          {isDraft && canPost ? (
            <Button size="sm" disabled={busy} onClick={handlePostInvoice}>
              {busy ? "Posting…" : "Post Invoice"}
            </Button>
          ) : null}
          {isPosted && hasBalance && canPost ? (
            <Button
              variant="default"
              size="sm"
              onClick={() => {
                setNetAmount(Number(invoice.balanceDue).toFixed(2));
                setTdsAmount("0.00");
                setShowReceiptForm((v) => !v);
                setShowCreditNoteForm(false);
              }}
            >
              Record Payment Receipt
            </Button>
          ) : null}
          {isPosted &&
          canPost &&
          Number(invoice.paidAmount) === 0 &&
          Number(invoice.creditedAmount) === 0 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowVoidForm((v) => !v);
                setShowReceiptForm(false);
                setShowCreditNoteForm(false);
              }}
            >
              Void Invoice
            </Button>
          ) : null}
          {isPosted && canWrite ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setCnLines(
                  invoice.lines.map((l) => ({
                    key: `cn-${l.id}`,
                    itemId: l.itemId ?? "",
                    itemType: l.itemType === "SERVICE" ? "SERVICE" : "GOODS",
                    description: l.description,
                    hsnSacCode: l.hsnSacCode,
                    unitOfMeasure: l.unitOfMeasure,
                    quantity: String(Number(l.quantity)),
                    unitPrice: Number(l.unitPrice).toFixed(2),
                    discountAmount: Number(l.discountAmount).toFixed(2),
                    taxRateId: l.taxRateId ?? "",
                  })),
                );
                setShowCreditNoteForm((v) => !v);
                setShowReceiptForm(false);
              }}
            >
              Issue Credit Note
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}
      {showVoidForm ? (
        <InlineVoidDocumentForm
          endpoint={`/api/v1/sales/invoices/${invoice.id}/void`}
          documentLabel="Invoice"
          defaultDate={invoice.invoiceDate}
          onSuccess={() => {
            setShowVoidForm(false);
            setSuccess("Invoice voided via append-only REVERSAL journal.");
          }}
          onCancel={() => setShowVoidForm(false)}
        />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Grand Total</CardDescription>
            <CardTitle className="font-mono text-lg">
              ₹{formatInrNumber(invoice.grandTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Paid Amount</CardDescription>
            <CardTitle className="font-mono text-lg">
              ₹{formatInrNumber(invoice.paidAmount)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Credited Amount</CardDescription>
            <CardTitle className="font-mono text-lg">
              ₹{formatInrNumber(invoice.creditedAmount)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Balance Due</CardDescription>
            <CardTitle className="font-mono text-lg">
              ₹{formatInrNumber(invoice.balanceDue)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {showReceiptForm && isPosted ? (
        <Card>
          <CardHeader>
            <CardTitle>Record Payment Receipt</CardTitle>
            <CardDescription>
              Settle this invoice with optional manual TDS deduction (Net + TDS must equal allocated
              amount).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleRecordReceipt}
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
              <div className="space-y-1.5">
                <Label htmlFor="rcpt-date">Payment Date</Label>
                <Input
                  id="rcpt-date"
                  type="date"
                  value={receiptDate}
                  onChange={(e) => setReceiptDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rcpt-mode">Payment Mode</Label>
                <Select
                  id="rcpt-mode"
                  value={paymentMode}
                  onChange={(e) =>
                    setPaymentMode(e.target.value as "BANK_TRANSFER" | "UPI" | "CHEQUE" | "CASH")
                  }
                >
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="CASH">Cash</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rcpt-ref">Reference / UTR</Label>
                <Input
                  id="rcpt-ref"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="UTR / Cheque #"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rcpt-net">Net Received (INR)</Label>
                <Input
                  id="rcpt-net"
                  type="number"
                  step="0.01"
                  min="0"
                  value={netAmount}
                  onChange={(e) => setNetAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rcpt-tds">TDS Deducted (INR)</Label>
                <Input
                  id="rcpt-tds"
                  type="number"
                  step="0.01"
                  min="0"
                  value={tdsAmount}
                  onChange={(e) => setTdsAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rcpt-tds-section">TDS Section (optional)</Label>
                <Input
                  id="rcpt-tds-section"
                  value={tdsSection}
                  onChange={(e) => setTdsSection(e.target.value)}
                  placeholder="194J"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                <Label htmlFor="rcpt-notes">Notes</Label>
                <Input
                  id="rcpt-notes"
                  value={receiptNotes}
                  onChange={(e) => setReceiptNotes(e.target.value)}
                />
              </div>
              <div className="flex items-center justify-between sm:col-span-2 lg:col-span-3">
                <p className="text-sm text-[var(--q-ink-muted)]">
                  Gross Settled:{" "}
                  <span className="font-mono font-semibold text-[var(--q-ink)]">
                    ₹
                    {formatInrNumber(
                      toDecimal(netAmount || "0")
                        .plus(toDecimal(tdsAmount || "0"))
                        .toFixed(4),
                    )}
                  </span>
                </p>
                <Button type="submit" disabled={busy}>
                  {busy ? "Recording…" : "Confirm Receipt"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {showCreditNoteForm && isPosted ? (
        <Card>
          <CardHeader>
            <CardTitle>Issue Draft Credit Note</CardTitle>
            <CardDescription>
              Create a GST reversal against {invoice.invoiceNumber}. Posting happens on the Credit
              Note screen.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateCreditNote} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cn-date">Credit Note Date</Label>
                  <Input
                    id="cn-date"
                    type="date"
                    value={cnDate}
                    onChange={(e) => setCnDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="cn-reason">Reason</Label>
                  <Input
                    id="cn-reason"
                    value={cnReason}
                    onChange={(e) => setCnReason(e.target.value)}
                    placeholder="Rate adjustment / goods return"
                    required
                  />
                </div>
              </div>

              <label
                htmlFor="cn-restock"
                className="flex cursor-pointer items-center gap-2 rounded-md border border-[var(--q-border)] px-3 py-2 text-sm"
              >
                <input
                  id="cn-restock"
                  type="checkbox"
                  checked={cnRestockItems}
                  onChange={(e) => setCnRestockItems(e.target.checked)}
                />
                <span>
                  Restock returned goods into warehouse (leave unchecked for price/service)
                </span>
              </label>

              <DocumentLineEditor
                items={items}
                taxRates={taxRates}
                supplierStateCode={invoice.supplierStateCode}
                placeOfSupplyStateCode={invoice.placeOfSupplyStateCode}
                roundingMode={invoice.roundingMode as RoundingMode}
                lines={cnLines}
                onChange={setCnLines}
              />

              <div className="flex justify-end">
                <Button type="submit" disabled={busy}>
                  {busy ? "Creating…" : "Create Draft Credit Note"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {isDraft && canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit Draft Invoice</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveDraft} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="draft-inv-date">Invoice Date</Label>
                  <Input
                    id="draft-inv-date"
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="draft-inv-due">Due Date</Label>
                  <Input
                    id="draft-inv-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="draft-inv-pos">Place of Supply</Label>
                  <Select
                    id="draft-inv-pos"
                    value={placeOfSupplyStateCode}
                    onChange={(e) => setPlaceOfSupplyStateCode(e.target.value)}
                  >
                    {Object.entries(INDIAN_STATE_CODES).map(([code, name]) => (
                      <option key={code} value={code}>
                        {code} — {name}
                      </option>
                    ))}
                  </Select>
                </div>
                {warehouses.length > 0 ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="draft-inv-wh">Warehouse</Label>
                    <Select
                      id="draft-inv-wh"
                      value={warehouseId}
                      onChange={(e) => setWarehouseId(e.target.value)}
                    >
                      <option value="">Default warehouse</option>
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.code})
                        </option>
                      ))}
                    </Select>
                  </div>
                ) : null}
              </div>

              <DocumentLineEditor
                items={items}
                taxRates={taxRates}
                supplierStateCode={invoice.supplierStateCode}
                placeOfSupplyStateCode={placeOfSupplyStateCode}
                roundingMode={invoice.roundingMode as RoundingMode}
                lines={lines}
                onChange={setLines}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="draft-inv-notes">Notes</Label>
                  <Input
                    id="draft-inv-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="draft-inv-terms">Terms</Label>
                  <Input
                    id="draft-inv-terms"
                    value={terms}
                    onChange={(e) => setTerms(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" variant="outline" disabled={busy}>
                  {busy ? "Saving…" : "Save Draft Changes"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Posted Invoice Summary</CardTitle>
            <CardDescription>
              Posted invoices are immutable. Place of Supply: {invoice.placeOfSupplyStateCode} —{" "}
              {getIndianStateName(invoice.placeOfSupplyStateCode) ?? ""}
              {invoice.journalEntryId ? ` • GL Journal posted` : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Type / HSN-SAC</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                  <TableHead className="text-right">Taxable</TableHead>
                  <TableHead className="text-right">GST</TableHead>
                  <TableHead className="text-right">Line Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invoice.lines.map((l) => {
                  const gst = toDecimal(l.cgstAmount).plus(l.sgstAmount).plus(l.igstAmount);
                  return (
                    <TableRow key={l.id}>
                      <TableCell>{l.lineNumber}</TableCell>
                      <TableCell className="font-medium">{l.description}</TableCell>
                      <TableCell className="text-xs text-[var(--q-ink-muted)]">
                        {l.itemType} • {l.hsnSacCode}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        {Number(l.quantity)} {l.unitOfMeasure}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(l.unitPrice)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(l.taxableAmount)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(gst.toFixed(4))}
                      </TableCell>
                      <TableCell className="text-right font-mono font-medium">
                        ₹{formatInrNumber(l.lineTotal)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            <div className="mt-4 grid gap-4 border-t border-[var(--q-border)] pt-4 md:grid-cols-2">
              <div className="space-y-1 text-xs text-[var(--q-ink-muted)]">
                <p className="font-medium text-[var(--q-ink)]">Amount in Words</p>
                <p>{formatInrAmountInWords(invoice.grandTotal)}</p>
              </div>
              <div className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-[var(--q-ink-muted)]">Taxable Value</span>
                  <span className="font-mono">₹{formatInrNumber(invoice.totalTaxable)}</span>
                </div>
                {invoice.supplyType === "INTRA_STATE" ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-[var(--q-ink-muted)]">CGST</span>
                      <span className="font-mono">₹{formatInrNumber(invoice.totalCgst)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--q-ink-muted)]">SGST</span>
                      <span className="font-mono">₹{formatInrNumber(invoice.totalSgst)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">IGST</span>
                    <span className="font-mono">₹{formatInrNumber(invoice.totalIgst)}</span>
                  </div>
                )}
                {!toDecimal(invoice.roundOff).isZero() ? (
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">Round-Off</span>
                    <span className="font-mono">₹{formatInrNumber(invoice.roundOff)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-[var(--q-border)] pt-2 font-semibold text-[var(--q-ink)]">
                  <span>Grand Total</span>
                  <span className="font-mono">₹{formatInrNumber(invoice.grandTotal)}</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {isPosted && complianceStatus ? (
        <DocumentCompliancePanel
          documentType="SALES_INVOICE"
          documentId={invoice.id}
          initialStatus={complianceStatus}
          canPost={canPost}
        />
      ) : null}

      {isPosted ? (
        <InvoiceDispatchPanel
          invoiceId={invoice.id}
          invoiceNumber={invoice.invoiceNumber}
          defaultRecipientEmail={customerEmail}
          initialDispatches={initialDispatches}
          canSend={canWrite || canPost}
        />
      ) : null}
    </div>
  );
}
