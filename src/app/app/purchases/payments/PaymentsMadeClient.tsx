"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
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
import { formatInrNumber, toDecimal } from "@/lib/money";
import { formatIstDate } from "@/lib/time";

interface PaymentRow {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  partyId: string;
  paymentMode: string;
  referenceNumber: string | null;
  netAmount: string;
  tdsAmount: string;
  tdsSection: string | null;
  grossAmount: string;
}

interface OpenBill {
  id: string;
  billNumber: string | null;
  vendorId: string;
  vendorName: string;
  tdsAmount: string;
  tdsSection: string | null;
  balanceDue: string;
}

export function PaymentsMadeClient({
  companyId,
  payments,
  openBills,
  branches,
  vendors,
  canPost,
}: {
  companyId: string;
  payments: PaymentRow[];
  openBills: OpenBill[];
  branches: Array<{ id: string; name: string; isDefault: boolean }>;
  vendors: Array<{ id: string; name: string }>;
  canPost: boolean;
}) {
  const router = useRouter();
  const paymentIdemKey = useIdempotencyKey();
  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const [showCreate, setShowCreate] = useState(false);

  const [billId, setBillId] = useState(openBills[0]?.id ?? "");
  const [branchId, setBranchId] = useState(defaultBranch?.id ?? "");
  const [paymentDate, setPaymentDate] = useState(() => formatIstDate(new Date()));
  const [paymentMode, setPaymentMode] = useState<"BANK_TRANSFER" | "UPI" | "CHEQUE" | "CASH">(
    "BANK_TRANSFER",
  );
  const [referenceNumber, setReferenceNumber] = useState("");
  const [netAmount, setNetAmount] = useState(() =>
    openBills[0] ? Number(openBills[0].balanceDue).toFixed(2) : "0.00",
  );
  const [tdsAmount, setTdsAmount] = useState("0.00");
  const [tdsSection, setTdsSection] = useState("");
  const [overrideTdsGuard, setOverrideTdsGuard] = useState(false);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const vendorMap = useMemo(() => new Map(vendors.map((v) => [v.id, v.name])), [vendors]);
  const selectedBill = openBills.find((b) => b.id === billId);
  const hasBillTimeTds = selectedBill ? toDecimal(selectedBill.tdsAmount).gt(0) : false;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedBill) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    const gross = toDecimal(netAmount || "0").plus(toDecimal(tdsAmount || "0"));
    try {
      const body = {
        companyId,
        branchId,
        vendorId: selectedBill.vendorId,
        paymentDate,
        paymentMode,
        referenceNumber: referenceNumber.trim() || null,
        netAmount: toDecimal(netAmount || "0").toFixed(4),
        tdsAmount: toDecimal(tdsAmount || "0").toFixed(4),
        tdsSection: tdsSection.trim() || null,
        overrideTdsGuard,
        notes: notes.trim() || null,
        allocations: [{ purchaseBillId: selectedBill.id, amount: gross.toFixed(4) }],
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
      setShowCreate(false);
      router.refresh();
    } catch {
      setError("Network error while recording payment.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      {canPost && openBills.length > 0 ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant={showCreate ? "outline" : "default"}
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? "Close Form" : "Record Payment"}
          </Button>
        </div>
      ) : null}

      {showCreate && canPost ? (
        <Card>
          <CardHeader>
            <CardTitle>Record Payment Made</CardTitle>
            <CardDescription>
              Allocate Net Paid + optional payment-time TDS against an open posted purchase bill.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {hasBillTimeTds && selectedBill ? (
              <Alert variant="destructive">
                TDS Double-Deduction Guard: TDS of ₹{formatInrNumber(selectedBill.tdsAmount)}
                {selectedBill.tdsSection ? ` (${selectedBill.tdsSection})` : ""} was already
                deducted on this bill.
              </Alert>
            ) : null}

            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="pm-bill">Open Purchase Bill</Label>
                <Select
                  id="pm-bill"
                  value={billId}
                  onChange={(e) => {
                    const next = openBills.find((b) => b.id === e.target.value);
                    setBillId(e.target.value);
                    setOverrideTdsGuard(false);
                    if (next) setNetAmount(Number(next.balanceDue).toFixed(2));
                  }}
                  required
                >
                  {openBills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.billNumber ?? "Bill"} — {b.vendorName} (Due ₹
                      {formatInrNumber(b.balanceDue)})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pm-branch">Branch</Label>
                <Select
                  id="pm-branch"
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  required
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pm-date">Payment Date</Label>
                <Input
                  id="pm-date"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pm-mode">Payment Mode</Label>
                <Select
                  id="pm-mode"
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
                <Label htmlFor="pm-ref">Reference / UTR</Label>
                <Input
                  id="pm-ref"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pm-net">Net Paid (INR)</Label>
                <Input
                  id="pm-net"
                  type="number"
                  step="0.01"
                  min="0"
                  value={netAmount}
                  onChange={(e) => setNetAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pm-tds">Payment-Time TDS (INR)</Label>
                <Input
                  id="pm-tds"
                  type="number"
                  step="0.01"
                  min="0"
                  value={tdsAmount}
                  onChange={(e) => setTdsAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="pm-tds-sec">TDS Section</Label>
                <Input
                  id="pm-tds-sec"
                  value={tdsSection}
                  onChange={(e) => setTdsSection(e.target.value)}
                  placeholder="194C"
                />
              </div>
              {hasBillTimeTds ? (
                <label
                  htmlFor="pm-override-tds"
                  className="flex cursor-pointer items-center gap-2 rounded-md border border-[var(--q-border)] px-3 py-2 text-sm sm:col-span-2 lg:col-span-3"
                >
                  <input
                    id="pm-override-tds"
                    type="checkbox"
                    checked={overrideTdsGuard}
                    onChange={(e) => setOverrideTdsGuard(e.target.checked)}
                  />
                  <span>Override TDS double-deduction guard (audited)</span>
                </label>
              ) : null}
              <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                <Label htmlFor="pm-notes">Notes</Label>
                <Input id="pm-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div className="flex items-center justify-between sm:col-span-2 lg:col-span-3">
                <p className="text-sm text-[var(--q-ink-muted)]">
                  Gross Settlement:{" "}
                  <span className="font-mono font-semibold text-[var(--q-ink)]">
                    ₹
                    {formatInrNumber(
                      toDecimal(netAmount || "0")
                        .plus(toDecimal(tdsAmount || "0"))
                        .toFixed(4),
                    )}
                  </span>
                </p>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Recording…" : "Confirm Payment"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Payment Register</CardTitle>
        </CardHeader>
        <CardContent>
          {payments.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
              No vendor payments recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Payment #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Vendor</TableHead>
                    <TableHead>Mode / Ref</TableHead>
                    <TableHead className="text-right">Net Paid</TableHead>
                    <TableHead className="text-right">TDS</TableHead>
                    <TableHead className="text-right">Gross Settled</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {payments.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium">{p.paymentNumber}</TableCell>
                      <TableCell>{p.paymentDate}</TableCell>
                      <TableCell>{vendorMap.get(p.partyId) ?? "Vendor"}</TableCell>
                      <TableCell className="text-xs text-[var(--q-ink-muted)]">
                        {p.paymentMode.replaceAll("_", " ")}
                        {p.referenceNumber ? ` • ${p.referenceNumber}` : ""}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(p.netAmount)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(p.tdsAmount)}
                        {p.tdsSection ? ` (${p.tdsSection})` : ""}
                      </TableCell>
                      <TableCell className="text-right font-mono font-medium">
                        ₹{formatInrNumber(p.grossAmount)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
