"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { PurchaseStatusBadge } from "@/components/purchases/PurchaseStatusBadge";
import {
  DocumentLineEditor,
  toSalesLinePayload,
  type CatalogItemOption,
  type SalesEditorLine,
  type TaxRateOption,
} from "@/components/sales/DocumentLineEditor";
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

interface PurchaseBillDetail {
  id: string;
  companyId: string;
  branchId: string;
  warehouseId: string | null;
  vendorId: string;
  billNumber: string | null;
  vendorBillNumber: string | null;
  vendorBillDate: string | null;
  billDate: string;
  dueDate: string;
  status: string;
  paymentStatus: string;
  supplyType: string;
  roundingMode: string;
  vendorStateCode: string;
  branchStateCode: string;
  placeOfSupplyStateCode: string;
  vendorName: string;
  vendorGstin: string | null;
  subtotal: string;
  totalDiscount: string;
  totalTaxable: string;
  totalCgst: string;
  totalSgst: string;
  totalIgst: string;
  totalCess: string;
  roundOff: string;
  grandTotal: string;
  tdsSection: string | null;
  tdsAmount: string;
  netPayable: string;
  paidAmount: string;
  debitedAmount: string;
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

export function PurchaseBillDetailClient({
  bill,
  branchName,
  warehouses,
  items,
  taxRates,
  canWrite,
  canPost,
}: {
  bill: PurchaseBillDetail;
  branchName: string;
  warehouses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  items: CatalogItemOption[];
  taxRates: TaxRateOption[];
  canWrite: boolean;
  canPost: boolean;
}) {
  const router = useRouter();
  const postIdemKey = useIdempotencyKey();
  const paymentIdemKey = useIdempotencyKey();
  const isDraft = bill.status === "DRAFT";
  const isPosted = bill.status === "POSTED";
  const hasBillTimeTds = toDecimal(bill.tdsAmount).gt(0);

  // Draft edit state
  const [vendorBillNumber, setVendorBillNumber] = useState(bill.vendorBillNumber ?? "");
  const [vendorBillDate, setVendorBillDate] = useState(bill.vendorBillDate ?? "");
  const [warehouseId, setWarehouseId] = useState(bill.warehouseId ?? "");
  const [billDate, setBillDate] = useState(bill.billDate);
  const [dueDate, setDueDate] = useState(bill.dueDate);
  const [placeOfSupplyStateCode, setPlaceOfSupplyStateCode] = useState(bill.placeOfSupplyStateCode);
  const [tdsSection, setTdsSection] = useState(bill.tdsSection ?? "");
  const [tdsAmount, setTdsAmount] = useState(Number(bill.tdsAmount).toFixed(2));
  const [notes, setNotes] = useState(bill.notes ?? "");
  const [terms, setTerms] = useState(bill.terms ?? "");
  const [lines, setLines] = useState<SalesEditorLine[]>(() =>
    bill.lines.map((l) => ({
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

  // Payment Made inline panel state
  const [showPaymentForm, setShowPaymentForm] = useState(false);
  const [showVoidForm, setShowVoidForm] = useState(false);
  const [paymentDate, setPaymentDate] = useState(() => formatIstDate(new Date()));
  const [paymentMode, setPaymentMode] = useState<"BANK_TRANSFER" | "UPI" | "CHEQUE" | "CASH">(
    "BANK_TRANSFER",
  );
  const [referenceNumber, setReferenceNumber] = useState("");
  const [netPaid, setNetPaid] = useState(() => Number(bill.balanceDue).toFixed(2));
  const [payTdsAmount, setPayTdsAmount] = useState("0.00");
  const [payTdsSection, setPayTdsSection] = useState("");
  const [overrideTdsGuard, setOverrideTdsGuard] = useState(false);
  const [paymentNotes, setPaymentNotes] = useState("");

  // Debit Note inline panel state
  const [showDebitNoteForm, setShowDebitNoteForm] = useState(false);
  const [dnDate, setDnDate] = useState(() => formatIstDate(new Date()));
  const [dnReason, setDnReason] = useState("");
  const [dnReturnStock, setDnReturnStock] = useState(false);
  const [dnWarehouseId, setDnWarehouseId] = useState(
    bill.warehouseId ?? warehouses.find((w) => w.isDefault)?.id ?? warehouses[0]?.id ?? "",
  );
  const [dnLines, setDnLines] = useState<SalesEditorLine[]>(() =>
    bill.lines.map((l) => ({
      key: `dn-${l.id}`,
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
      const res = await fetch(`/api/v1/purchases/bills/${bill.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendorBillNumber: vendorBillNumber.trim() || null,
          vendorBillDate: vendorBillDate || null,
          warehouseId: warehouseId || null,
          billDate,
          dueDate,
          placeOfSupplyStateCode,
          tdsSection: tdsSection.trim() || null,
          tdsAmount: toDecimal(tdsAmount || "0").toFixed(4),
          notes: notes.trim() || null,
          terms: terms.trim() || null,
          lines: toSalesLinePayload(lines),
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to update draft purchase bill.");
        return;
      }
      setSuccess("Draft purchase bill saved.");
      router.refresh();
    } catch {
      setError("Network error while saving draft purchase bill.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePostBill() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      // Save draft edits first if vendor bill number / TDS was typed before clicking Post
      if (isDraft && canWrite) {
        const patchRes = await fetch(`/api/v1/purchases/bills/${bill.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            vendorBillNumber: vendorBillNumber.trim() || null,
            vendorBillDate: vendorBillDate || null,
            warehouseId: warehouseId || null,
            billDate,
            dueDate,
            placeOfSupplyStateCode,
            tdsSection: tdsSection.trim() || null,
            tdsAmount: toDecimal(tdsAmount || "0").toFixed(4),
            notes: notes.trim() || null,
            terms: terms.trim() || null,
            lines: toSalesLinePayload(lines),
          }),
        });
        if (!patchRes.ok) {
          const pj = (await patchRes.json()) as { error?: { message?: string } };
          setError(pj.error?.message ?? "Failed to save draft before posting.");
          return;
        }
      }

      const idempotencyKey = postIdemKey.getKey(
        JSON.stringify({ action: "post_bill", billId: bill.id }),
      );
      const res = await fetch(`/api/v1/purchases/bills/${bill.id}/post`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        data?: { billNumber?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to post purchase bill.");
        return;
      }
      postIdemKey.reset();
      setSuccess(`Purchase bill posted as ${json.data?.billNumber ?? "sequential number"}.`);
      router.refresh();
    } catch {
      setError("Network error while posting purchase bill.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordPayment(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    const gross = toDecimal(netPaid || "0").plus(toDecimal(payTdsAmount || "0"));
    try {
      const body = {
        companyId: bill.companyId,
        branchId: bill.branchId,
        vendorId: bill.vendorId,
        paymentDate,
        paymentMode,
        referenceNumber: referenceNumber.trim() || null,
        netAmount: toDecimal(netPaid || "0").toFixed(4),
        tdsAmount: toDecimal(payTdsAmount || "0").toFixed(4),
        tdsSection: payTdsSection.trim() || null,
        overrideTdsGuard,
        notes: paymentNotes.trim() || null,
        allocations: [{ purchaseBillId: bill.id, amount: gross.toFixed(4) }],
      };
      const idempotencyKey = paymentIdemKey.getKey(
        JSON.stringify({ action: "payment_made", body }),
      );
      const res = await fetch("/api/v1/purchases/payments", {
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
        setError(json.error?.message ?? "Failed to record payment.");
        return;
      }
      paymentIdemKey.reset();
      setSuccess(`Payment ${json.data?.paymentNumber ?? ""} recorded.`);
      setShowPaymentForm(false);
      router.refresh();
    } catch {
      setError("Network error while recording payment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateDebitNote(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/v1/purchases/debit-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchaseBillId: bill.id,
          debitNoteDate: dnDate,
          reason: dnReason.trim(),
          returnStockItems: dnReturnStock,
          warehouseId: dnReturnStock ? dnWarehouseId || null : bill.warehouseId,
          lines: toSalesLinePayload(dnLines).map((line, idx) => ({
            purchaseBillLineId: dnLines[idx]!.key.replace(/^dn-/, ""),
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
        setError(json.error?.message ?? "Failed to create draft debit note.");
        return;
      }
      router.push(`/app/purchases/debit-notes/${json.data.id}`);
      router.refresh();
    } catch {
      setError("Network error while creating debit note.");
    } finally {
      setBusy(false);
    }
  }

  const hasBalance = toDecimal(bill.balanceDue).gt(0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
              {bill.billNumber ?? "Draft Purchase Bill"}
            </h1>
            <PurchaseStatusBadge status={bill.status} />
            {isPosted ? <PurchaseStatusBadge status={bill.paymentStatus} /> : null}
          </div>
          <p className="text-sm text-[var(--q-ink-muted)]">
            <Link href="/app/purchases/bills" className="hover:underline">
              Purchase Bills
            </Link>{" "}
            / {bill.vendorName}
            {bill.vendorBillNumber ? ` • Vendor Bill ${bill.vendorBillNumber}` : ""} • {branchName}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {isDraft && canPost ? (
            <Button size="sm" disabled={busy} onClick={handlePostBill}>
              {busy ? "Posting…" : "Post Purchase Bill"}
            </Button>
          ) : null}
          {isPosted && hasBalance && canPost ? (
            <Button
              size="sm"
              onClick={() => {
                setNetPaid(Number(bill.balanceDue).toFixed(2));
                setPayTdsAmount("0.00");
                setOverrideTdsGuard(false);
                setShowPaymentForm((v) => !v);
                setShowDebitNoteForm(false);
              }}
            >
              Record Payment Made
            </Button>
          ) : null}
          {isPosted &&
          canPost &&
          Number(bill.paidAmount) === 0 &&
          Number(bill.debitedAmount) === 0 ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowVoidForm((v) => !v);
                setShowPaymentForm(false);
                setShowDebitNoteForm(false);
              }}
            >
              Void Bill
            </Button>
          ) : null}
          {isPosted && canWrite ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDnLines(
                  bill.lines.map((l) => ({
                    key: `dn-${l.id}`,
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
                setShowDebitNoteForm((v) => !v);
                setShowPaymentForm(false);
              }}
            >
              Issue Debit Note
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}
      {showVoidForm ? (
        <InlineVoidDocumentForm
          endpoint={`/api/v1/purchases/bills/${bill.id}/void`}
          documentLabel="Purchase Bill"
          defaultDate={bill.billDate}
          onSuccess={() => {
            setShowVoidForm(false);
            setSuccess("Purchase bill voided via append-only REVERSAL journal.");
          }}
          onCancel={() => setShowVoidForm(false)}
        />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Grand Total</CardDescription>
            <CardTitle className="font-mono text-lg">₹{formatInrNumber(bill.grandTotal)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Bill-Time TDS</CardDescription>
            <CardTitle className="font-mono text-lg">₹{formatInrNumber(bill.tdsAmount)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Net Payable</CardDescription>
            <CardTitle className="font-mono text-lg">₹{formatInrNumber(bill.netPayable)}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Paid / Debited</CardDescription>
            <CardTitle className="font-mono text-lg">
              ₹{formatInrNumber(toDecimal(bill.paidAmount).plus(bill.debitedAmount).toFixed(4))}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Balance Due</CardDescription>
            <CardTitle className="font-mono text-lg">₹{formatInrNumber(bill.balanceDue)}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      {showPaymentForm && isPosted ? (
        <Card>
          <CardHeader>
            <CardTitle>Record Payment Made</CardTitle>
            <CardDescription>
              Settle this purchase bill. Gross Settlement = Net Paid + Payment-Time TDS.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {hasBillTimeTds ? (
              <Alert variant="destructive">
                TDS Double-Deduction Guard: TDS of ₹{formatInrNumber(bill.tdsAmount)}
                {bill.tdsSection ? ` (${bill.tdsSection})` : ""} was already deducted on this bill.
                Leave Payment-Time TDS at 0.00 unless intentionally overriding.
              </Alert>
            ) : null}

            <form
              onSubmit={handleRecordPayment}
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
              <div className="space-y-1.5">
                <Label htmlFor="pay-date">Payment Date</Label>
                <Input
                  id="pay-date"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-mode">Payment Mode</Label>
                <Select
                  id="pay-mode"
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
                <Label htmlFor="pay-ref">Reference / UTR</Label>
                <Input
                  id="pay-ref"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-net">Net Paid (INR)</Label>
                <Input
                  id="pay-net"
                  type="number"
                  step="0.01"
                  min="0"
                  value={netPaid}
                  onChange={(e) => setNetPaid(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-tds">Payment-Time TDS (INR)</Label>
                <Input
                  id="pay-tds"
                  type="number"
                  step="0.01"
                  min="0"
                  value={payTdsAmount}
                  onChange={(e) => setPayTdsAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pay-tds-sec">TDS Section</Label>
                <Input
                  id="pay-tds-sec"
                  value={payTdsSection}
                  onChange={(e) => setPayTdsSection(e.target.value)}
                  placeholder="194C"
                />
              </div>
              {hasBillTimeTds ? (
                <label
                  htmlFor="pay-override-tds"
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-[var(--q-border)] px-3 py-2 text-sm sm:col-span-2 lg:col-span-3"
                >
                  <input
                    id="pay-override-tds"
                    type="checkbox"
                    checked={overrideTdsGuard}
                    onChange={(e) => setOverrideTdsGuard(e.target.checked)}
                  />
                  <span>Override TDS double-deduction guard (audited)</span>
                </label>
              ) : null}
              <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                <Label htmlFor="pay-notes">Notes</Label>
                <Input
                  id="pay-notes"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                />
              </div>
              <div className="flex items-center justify-between sm:col-span-2 lg:col-span-3">
                <p className="text-sm text-[var(--q-ink-muted)]">
                  Gross Settlement:{" "}
                  <span className="font-mono font-semibold text-[var(--q-ink)]">
                    ₹
                    {formatInrNumber(
                      toDecimal(netPaid || "0")
                        .plus(toDecimal(payTdsAmount || "0"))
                        .toFixed(4),
                    )}
                  </span>
                </p>
                <Button type="submit" disabled={busy}>
                  {busy ? "Recording…" : "Confirm Payment"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {showDebitNoteForm && isPosted ? (
        <Card>
          <CardHeader>
            <CardTitle>Issue Draft Debit Note</CardTitle>
            <CardDescription>
              Create a vendor debit note against {bill.billNumber}. Posting happens on the Debit
              Note screen.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateDebitNote} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="dn-date">Debit Note Date</Label>
                  <Input
                    id="dn-date"
                    type="date"
                    value={dnDate}
                    onChange={(e) => setDnDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="dn-reason">Reason</Label>
                  <Input
                    id="dn-reason"
                    value={dnReason}
                    onChange={(e) => setDnReason(e.target.value)}
                    placeholder="Rate variance / goods returned"
                    required
                  />
                </div>
              </div>

              <label
                htmlFor="dn-return-stock"
                className="flex cursor-pointer items-center gap-2 rounded-md border border-[var(--q-border)] px-3 py-2 text-sm"
              >
                <input
                  id="dn-return-stock"
                  type="checkbox"
                  checked={dnReturnStock}
                  onChange={(e) => setDnReturnStock(e.target.checked)}
                />
                <span>Return tracked goods to vendor (decrements warehouse stock)</span>
              </label>

              {dnReturnStock && warehouses.length > 0 ? (
                <div className="max-w-xs space-y-1.5">
                  <Label htmlFor="dn-warehouse">Return From Warehouse</Label>
                  <Select
                    id="dn-warehouse"
                    value={dnWarehouseId}
                    onChange={(e) => setDnWarehouseId(e.target.value)}
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}

              <DocumentLineEditor
                items={items}
                taxRates={taxRates}
                supplierStateCode={bill.vendorStateCode}
                placeOfSupplyStateCode={bill.placeOfSupplyStateCode}
                roundingMode={bill.roundingMode as RoundingMode}
                lines={dnLines}
                onChange={setDnLines}
                priceMode="purchase"
                taxContextLabel="Input GST Reversal"
              />

              <div className="flex justify-end">
                <Button type="submit" disabled={busy}>
                  {busy ? "Creating…" : "Create Draft Debit Note"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {isDraft && canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit Draft Purchase Bill</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveDraft} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="draft-vendor-bill-no">Vendor Bill Number</Label>
                  <Input
                    id="draft-vendor-bill-no"
                    value={vendorBillNumber}
                    onChange={(e) => setVendorBillNumber(e.target.value)}
                    placeholder="SUP-INV-001"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="draft-vendor-bill-date">Vendor Bill Date</Label>
                  <Input
                    id="draft-vendor-bill-date"
                    type="date"
                    value={vendorBillDate}
                    onChange={(e) => setVendorBillDate(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="draft-bill-pos">Place of Supply</Label>
                  <Select
                    id="draft-bill-pos"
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
                <div className="space-y-1.5">
                  <Label htmlFor="draft-bill-date">Bill Date</Label>
                  <Input
                    id="draft-bill-date"
                    type="date"
                    value={billDate}
                    onChange={(e) => setBillDate(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="draft-bill-due">Due Date</Label>
                  <Input
                    id="draft-bill-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                  />
                </div>
                {warehouses.length > 0 ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="draft-bill-wh">Warehouse</Label>
                    <Select
                      id="draft-bill-wh"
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
                <div className="space-y-1.5">
                  <Label htmlFor="draft-bill-tds-sec">Bill-Time TDS Section</Label>
                  <Input
                    id="draft-bill-tds-sec"
                    value={tdsSection}
                    onChange={(e) => setTdsSection(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="draft-bill-tds-amt">Bill-Time TDS (INR)</Label>
                  <Input
                    id="draft-bill-tds-amt"
                    type="number"
                    step="0.01"
                    min="0"
                    value={tdsAmount}
                    onChange={(e) => setTdsAmount(e.target.value)}
                  />
                </div>
              </div>

              <DocumentLineEditor
                items={items}
                taxRates={taxRates}
                supplierStateCode={bill.vendorStateCode}
                placeOfSupplyStateCode={placeOfSupplyStateCode}
                roundingMode={bill.roundingMode as RoundingMode}
                lines={lines}
                onChange={setLines}
                priceMode="purchase"
                taxContextLabel="Input GST"
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="draft-bill-notes">Notes</Label>
                  <Input
                    id="draft-bill-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="draft-bill-terms">Terms</Label>
                  <Input
                    id="draft-bill-terms"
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
            <CardTitle>Posted Purchase Bill Summary</CardTitle>
            <CardDescription>
              Posted purchase bills are immutable. Place of Supply: {bill.placeOfSupplyStateCode} —{" "}
              {getIndianStateName(bill.placeOfSupplyStateCode) ?? ""}
              {bill.journalEntryId ? " • GL Journal posted" : ""}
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
                  <TableHead className="text-right">Input GST</TableHead>
                  <TableHead className="text-right">Line Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bill.lines.map((l) => {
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
                <p>{formatInrAmountInWords(bill.grandTotal)}</p>
              </div>
              <div className="space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-[var(--q-ink-muted)]">Taxable Value</span>
                  <span className="font-mono">₹{formatInrNumber(bill.totalTaxable)}</span>
                </div>
                {bill.supplyType === "INTRA_STATE" ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-[var(--q-ink-muted)]">Input CGST</span>
                      <span className="font-mono">₹{formatInrNumber(bill.totalCgst)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--q-ink-muted)]">Input SGST</span>
                      <span className="font-mono">₹{formatInrNumber(bill.totalSgst)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">Input IGST</span>
                    <span className="font-mono">₹{formatInrNumber(bill.totalIgst)}</span>
                  </div>
                )}
                {!toDecimal(bill.roundOff).isZero() ? (
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">Round-Off</span>
                    <span className="font-mono">₹{formatInrNumber(bill.roundOff)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between border-t border-[var(--q-border)] pt-2 font-semibold text-[var(--q-ink)]">
                  <span>Grand Total</span>
                  <span className="font-mono">₹{formatInrNumber(bill.grandTotal)}</span>
                </div>
                {hasBillTimeTds ? (
                  <div className="flex justify-between text-[var(--q-ink-muted)]">
                    <span>Less: Bill-Time TDS {bill.tdsSection ? `(${bill.tdsSection})` : ""}</span>
                    <span className="font-mono">-₹{formatInrNumber(bill.tdsAmount)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between font-semibold text-[var(--q-ink)]">
                  <span>Net Payable</span>
                  <span className="font-mono">₹{formatInrNumber(bill.netPayable)}</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
