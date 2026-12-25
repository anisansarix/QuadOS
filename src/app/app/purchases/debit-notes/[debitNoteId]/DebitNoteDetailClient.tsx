"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { PurchaseStatusBadge } from "@/components/purchases/PurchaseStatusBadge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import { useIdempotencyKey } from "@/lib/idempotency-client";
import { formatInrAmountInWords, formatInrNumber, toDecimal } from "@/lib/money";
import { formatIstDate } from "@/lib/time";

interface DebitNoteDetail {
  id: string;
  debitNoteNumber: string | null;
  debitNoteDate: string;
  purchaseBillId: string;
  reason: string;
  status: string;
  returnStockItems: boolean;
  supplyType: string;
  totalTaxable: string;
  totalCgst: string;
  totalSgst: string;
  totalIgst: string;
  roundOff: string;
  grandTotal: string;
  appliedAmount: string;
  availableCreditAmount: string;
  lines: Array<{
    id: string;
    lineNumber: number;
    itemType: string;
    description: string;
    hsnSacCode: string;
    unitOfMeasure: string;
    quantity: string;
    unitPrice: string;
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    lineTotal: string;
  }>;
  applications: Array<{
    id: string;
    applicationType: string;
    targetPurchaseBillId: string | null;
    applicationDate: string;
    amount: string;
    paymentMode: string | null;
    referenceNumber: string | null;
    notes: string | null;
  }>;
}

export function DebitNoteDetailClient({
  debitNote,
  vendorName,
  parentBillNumber,
  openBills,
  paymentAccounts,
  canPost,
}: {
  debitNote: DebitNoteDetail;
  vendorName: string;
  parentBillNumber: string | null;
  openBills: Array<{ id: string; billNumber: string; billDate: string; balanceDue: string }>;
  paymentAccounts: Array<{ id: string; code: string; name: string }>;
  canPost: boolean;
}) {
  const router = useRouter();
  const postIdemKey = useIdempotencyKey();
  const applyIdemKey = useIdempotencyKey();
  const refundIdemKey = useIdempotencyKey();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [showApplyForm, setShowApplyForm] = useState(false);
  const [targetBillId, setTargetBillId] = useState(openBills[0]?.id ?? "");
  const [applyDate, setApplyDate] = useState(() => formatIstDate(new Date()));
  const [applyAmount, setApplyAmount] = useState(() =>
    Number(debitNote.availableCreditAmount).toFixed(2),
  );
  const [applyNotes, setApplyNotes] = useState("");

  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundDate, setRefundDate] = useState(() => formatIstDate(new Date()));
  const [refundMode, setRefundMode] = useState<"BANK_TRANSFER" | "UPI" | "CHEQUE" | "CASH">(
    "BANK_TRANSFER",
  );
  const [refundAccountId, setRefundAccountId] = useState(paymentAccounts[0]?.id ?? "");
  const [refundAmount, setRefundAmount] = useState(() =>
    Number(debitNote.availableCreditAmount).toFixed(2),
  );
  const [refundRef, setRefundRef] = useState("");
  const [refundNotes, setRefundNotes] = useState("");

  const hasAvailableCredit =
    debitNote.status === "POSTED" && toDecimal(debitNote.availableCreditAmount).gt(0);

  async function handlePost() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const idempotencyKey = postIdemKey.getKey(
        JSON.stringify({ action: "post_debit_note", debitNoteId: debitNote.id }),
      );
      const res = await fetch(`/api/v1/purchases/debit-notes/${debitNote.id}/post`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        data?: { debitNoteNumber?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to post debit note.");
        return;
      }
      postIdemKey.reset();
      setSuccess(`Debit Note posted as ${json.data?.debitNoteNumber ?? "sequential number"}.`);
      router.refresh();
    } catch {
      setError("Network error while posting debit note.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApply(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const body = {
        targetPurchaseBillId: targetBillId,
        applicationDate: applyDate,
        amount: toDecimal(applyAmount || "0").toFixed(4),
        notes: applyNotes.trim() || null,
      };
      const idempotencyKey = applyIdemKey.getKey(
        JSON.stringify({ action: "apply_debit_note", debitNoteId: debitNote.id, body }),
      );
      const res = await fetch(`/api/v1/purchases/debit-notes/${debitNote.id}/apply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to apply debit note.");
        return;
      }
      applyIdemKey.reset();
      setShowApplyForm(false);
      setSuccess("Vendor credit applied to selected purchase bill.");
      router.refresh();
    } catch {
      setError("Network error while applying debit note.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRefund(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const body = {
        paymentMode: refundMode,
        ...(refundAccountId ? { refundAccountId } : {}),
        refundDate,
        amount: toDecimal(refundAmount || "0").toFixed(4),
        referenceNumber: refundRef.trim() || null,
        notes: refundNotes.trim() || null,
      };
      const idempotencyKey = refundIdemKey.getKey(
        JSON.stringify({ action: "refund_debit_note", debitNoteId: debitNote.id, body }),
      );
      const res = await fetch(`/api/v1/purchases/debit-notes/${debitNote.id}/refund`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to record vendor refund.");
        return;
      }
      refundIdemKey.reset();
      setShowRefundForm(false);
      setSuccess("Vendor refund recorded.");
      router.refresh();
    } catch {
      setError("Network error while recording vendor refund.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
              {debitNote.debitNoteNumber ?? "Draft Debit Note"}
            </h1>
            <PurchaseStatusBadge status={debitNote.status} />
            <Badge variant={debitNote.returnStockItems ? "success" : "outline"}>
              {debitNote.returnStockItems ? "Return Stock Items" : "Price/Service Adjustment"}
            </Badge>
          </div>
          <p className="text-sm text-[var(--q-ink-muted)]">
            <Link href="/app/purchases/debit-notes" className="hover:underline">
              Debit Notes
            </Link>{" "}
            / {vendorName} • Against{" "}
            <Link
              href={`/app/purchases/bills/${debitNote.purchaseBillId}`}
              className="font-medium underline"
            >
              {parentBillNumber ?? "Purchase Bill"}
            </Link>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {debitNote.status === "DRAFT" && canPost ? (
            <Button size="sm" disabled={busy} onClick={handlePost}>
              {busy ? "Posting…" : "Post Debit Note"}
            </Button>
          ) : null}
          {hasAvailableCredit && canPost && openBills.length > 0 ? (
            <Button
              size="sm"
              variant="default"
              onClick={() => {
                setApplyAmount(Number(debitNote.availableCreditAmount).toFixed(2));
                setShowApplyForm((v) => !v);
                setShowRefundForm(false);
              }}
            >
              Apply to Open Bill
            </Button>
          ) : null}
          {hasAvailableCredit && canPost ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setRefundAmount(Number(debitNote.availableCreditAmount).toFixed(2));
                setShowRefundForm((v) => !v);
                setShowApplyForm(false);
              }}
            >
              Record Vendor Refund
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Debit Note Date</CardDescription>
            <CardTitle className="text-base">{debitNote.debitNoteDate}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Reason</CardDescription>
            <CardTitle className="text-base">{debitNote.reason}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Grand Total</CardDescription>
            <CardTitle className="font-mono text-base">
              ₹{formatInrNumber(debitNote.grandTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Applied to Bill</CardDescription>
            <CardTitle className="font-mono text-base">
              ₹{formatInrNumber(debitNote.appliedAmount)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Available Vendor Credit</CardDescription>
            <CardTitle className="font-mono text-base">
              ₹{formatInrNumber(debitNote.availableCreditAmount)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {showApplyForm && hasAvailableCredit ? (
        <Card>
          <CardHeader>
            <CardTitle>Apply Credit to Open Bill</CardTitle>
            <CardDescription>
              Offset another unpaid bill for {vendorName} using available credit of ₹
              {formatInrNumber(debitNote.availableCreditAmount)}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleApply} className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="dn-apply-bill">Target Purchase Bill</Label>
                <Select
                  id="dn-apply-bill"
                  value={targetBillId}
                  onChange={(e) => setTargetBillId(e.target.value)}
                  required
                >
                  {openBills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.billNumber} — Balance ₹{formatInrNumber(b.balanceDue)}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dn-apply-date">Application Date</Label>
                <Input
                  id="dn-apply-date"
                  type="date"
                  value={applyDate}
                  onChange={(e) => setApplyDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dn-apply-amount">Amount (INR)</Label>
                <Input
                  id="dn-apply-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={applyAmount}
                  onChange={(e) => setApplyAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="dn-apply-notes">Notes (optional)</Label>
                <Input
                  id="dn-apply-notes"
                  value={applyNotes}
                  onChange={(e) => setApplyNotes(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 sm:col-span-3">
                <Button type="button" variant="outline" onClick={() => setShowApplyForm(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? "Applying…" : "Confirm Application"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {showRefundForm && hasAvailableCredit ? (
        <Card>
          <CardHeader>
            <CardTitle>Record Vendor Refund</CardTitle>
            <CardDescription>
              Record cash/bank refund received (up to ₹
              {formatInrNumber(debitNote.availableCreditAmount)}) from {vendorName}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleRefund} className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="dn-refund-date">Refund Date</Label>
                <Input
                  id="dn-refund-date"
                  type="date"
                  value={refundDate}
                  onChange={(e) => setRefundDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dn-refund-mode">Payment Mode</Label>
                <Select
                  id="dn-refund-mode"
                  value={refundMode}
                  onChange={(e) =>
                    setRefundMode(e.target.value as "BANK_TRANSFER" | "UPI" | "CHEQUE" | "CASH")
                  }
                >
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="CASH">Cash</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dn-refund-amount">Amount (INR)</Label>
                <Input
                  id="dn-refund-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={refundAmount}
                  onChange={(e) => setRefundAmount(e.target.value)}
                  required
                />
              </div>
              {paymentAccounts.length > 0 ? (
                <div className="space-y-1.5">
                  <Label htmlFor="dn-refund-account">Cash / Bank Account</Label>
                  <Select
                    id="dn-refund-account"
                    value={refundAccountId}
                    onChange={(e) => setRefundAccountId(e.target.value)}
                  >
                    {paymentAccounts.map((acct) => (
                      <option key={acct.id} value={acct.id}>
                        {acct.code} — {acct.name}
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="dn-refund-ref">Reference # (optional)</Label>
                <Input
                  id="dn-refund-ref"
                  value={refundRef}
                  onChange={(e) => setRefundRef(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="dn-refund-notes">Notes (optional)</Label>
                <Input
                  id="dn-refund-notes"
                  value={refundNotes}
                  onChange={(e) => setRefundNotes(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2 sm:col-span-3">
                <Button type="button" variant="outline" onClick={() => setShowRefundForm(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={busy}>
                  {busy ? "Recording…" : "Confirm Refund"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Reversal Line Items</CardTitle>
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
              {debitNote.lines.map((l) => {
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
              <p>{formatInrAmountInWords(debitNote.grandTotal)}</p>
            </div>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--q-ink-muted)]">Taxable Value</span>
                <span className="font-mono">₹{formatInrNumber(debitNote.totalTaxable)}</span>
              </div>
              {debitNote.supplyType === "INTRA_STATE" ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">Input CGST</span>
                    <span className="font-mono">₹{formatInrNumber(debitNote.totalCgst)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">Input SGST</span>
                    <span className="font-mono">₹{formatInrNumber(debitNote.totalSgst)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <span className="text-[var(--q-ink-muted)]">Input IGST</span>
                  <span className="font-mono">₹{formatInrNumber(debitNote.totalIgst)}</span>
                </div>
              )}
              {!toDecimal(debitNote.roundOff).isZero() ? (
                <div className="flex justify-between">
                  <span className="text-[var(--q-ink-muted)]">Round-Off</span>
                  <span className="font-mono">₹{formatInrNumber(debitNote.roundOff)}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-[var(--q-border)] pt-2 font-semibold text-[var(--q-ink)]">
                <span>Grand Total</span>
                <span className="font-mono">₹{formatInrNumber(debitNote.grandTotal)}</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {debitNote.applications.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Credit Applications &amp; Refunds</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Reference / Notes</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {debitNote.applications.map((app) => (
                  <TableRow key={app.id}>
                    <TableCell className="font-mono text-xs">{app.applicationDate}</TableCell>
                    <TableCell>
                      <Badge variant={app.applicationType === "REFUND" ? "warning" : "success"}>
                        {app.applicationType === "REFUND" ? "Vendor Refund" : "Bill Offset"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-[var(--q-ink-muted)]">
                      {app.targetPurchaseBillId ? (
                        <Link
                          href={`/app/purchases/bills/${app.targetPurchaseBillId}`}
                          className="underline"
                        >
                          View Bill
                        </Link>
                      ) : (
                        [app.paymentMode, app.referenceNumber].filter(Boolean).join(" • ") || "—"
                      )}
                      {app.notes ? ` — ${app.notes}` : ""}
                    </TableCell>
                    <TableCell className="text-right font-mono font-medium">
                      ₹{formatInrNumber(app.amount)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
