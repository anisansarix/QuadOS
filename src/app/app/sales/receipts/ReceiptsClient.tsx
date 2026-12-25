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

interface ReceiptRow {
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

interface OpenInvoice {
  id: string;
  invoiceNumber: string | null;
  customerId: string;
  customerName: string;
  balanceDue: string;
}

export function ReceiptsClient({
  companyId,
  receipts,
  openInvoices,
  branches,
  customers,
  canPost,
}: {
  companyId: string;
  receipts: ReceiptRow[];
  openInvoices: OpenInvoice[];
  branches: Array<{ id: string; name: string; isDefault: boolean }>;
  customers: Array<{ id: string; name: string }>;
  canPost: boolean;
}) {
  const router = useRouter();
  const receiptIdemKey = useIdempotencyKey();
  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const [showCreate, setShowCreate] = useState(false);

  const [invoiceId, setInvoiceId] = useState(openInvoices[0]?.id ?? "");
  const [branchId, setBranchId] = useState(defaultBranch?.id ?? "");
  const [paymentDate, setPaymentDate] = useState(() => formatIstDate(new Date()));
  const [paymentMode, setPaymentMode] = useState<"BANK_TRANSFER" | "UPI" | "CHEQUE" | "CASH">(
    "BANK_TRANSFER",
  );
  const [referenceNumber, setReferenceNumber] = useState("");
  const [netAmount, setNetAmount] = useState(() =>
    openInvoices[0] ? Number(openInvoices[0].balanceDue).toFixed(2) : "0.00",
  );
  const [tdsAmount, setTdsAmount] = useState("0.00");
  const [tdsSection, setTdsSection] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c.name])), [customers]);
  const selectedInvoice = openInvoices.find((inv) => inv.id === invoiceId);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedInvoice) return;
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    const gross = toDecimal(netAmount || "0").plus(toDecimal(tdsAmount || "0"));
    try {
      const body = {
        companyId,
        branchId,
        customerId: selectedInvoice.customerId,
        paymentDate,
        paymentMode,
        referenceNumber: referenceNumber.trim() || null,
        netAmount: toDecimal(netAmount || "0").toFixed(4),
        tdsAmount: toDecimal(tdsAmount || "0").toFixed(4),
        tdsSection: tdsSection.trim() || null,
        notes: notes.trim() || null,
        allocations: [{ salesInvoiceId: selectedInvoice.id, amount: gross.toFixed(4) }],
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
      setShowCreate(false);
      router.refresh();
    } catch {
      setError("Network error while recording receipt.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      {canPost && openInvoices.length > 0 ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant={showCreate ? "outline" : "default"}
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? "Close Form" : "Record Receipt"}
          </Button>
        </div>
      ) : null}

      {showCreate && canPost ? (
        <Card>
          <CardHeader>
            <CardTitle>Record Payment Receipt</CardTitle>
            <CardDescription>
              Allocate Net Received + optional TDS against an open posted invoice.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="r-invoice">Open Invoice</Label>
                <Select
                  id="r-invoice"
                  value={invoiceId}
                  onChange={(e) => {
                    const next = openInvoices.find((i) => i.id === e.target.value);
                    setInvoiceId(e.target.value);
                    if (next) setNetAmount(Number(next.balanceDue).toFixed(2));
                  }}
                  required
                >
                  {openInvoices.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoiceNumber ?? "Invoice"} — {inv.customerName} (Due ₹
                      {formatInrNumber(inv.balanceDue)})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r-branch">Branch</Label>
                <Select
                  id="r-branch"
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
                <Label htmlFor="r-date">Payment Date</Label>
                <Input
                  id="r-date"
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r-mode">Payment Mode</Label>
                <Select
                  id="r-mode"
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
                <Label htmlFor="r-ref">Reference / UTR</Label>
                <Input
                  id="r-ref"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r-net">Net Received (INR)</Label>
                <Input
                  id="r-net"
                  type="number"
                  step="0.01"
                  min="0"
                  value={netAmount}
                  onChange={(e) => setNetAmount(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r-tds">TDS Deducted (INR)</Label>
                <Input
                  id="r-tds"
                  type="number"
                  step="0.01"
                  min="0"
                  value={tdsAmount}
                  onChange={(e) => setTdsAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="r-tds-sec">TDS Section</Label>
                <Input
                  id="r-tds-sec"
                  value={tdsSection}
                  onChange={(e) => setTdsSection(e.target.value)}
                  placeholder="194J"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                <Label htmlFor="r-notes">Notes</Label>
                <Input id="r-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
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
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Recording…" : "Confirm Receipt"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Receipt Register</CardTitle>
        </CardHeader>
        <CardContent>
          {receipts.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
              No payment receipts recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Receipt #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Mode / Ref</TableHead>
                    <TableHead className="text-right">Net Received</TableHead>
                    <TableHead className="text-right">TDS</TableHead>
                    <TableHead className="text-right">Gross Settled</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {receipts.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">{r.paymentNumber}</TableCell>
                      <TableCell>{r.paymentDate}</TableCell>
                      <TableCell>{customerMap.get(r.partyId) ?? "Customer"}</TableCell>
                      <TableCell className="text-xs text-[var(--q-ink-muted)]">
                        {r.paymentMode.replaceAll("_", " ")}
                        {r.referenceNumber ? ` • ${r.referenceNumber}` : ""}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(r.netAmount)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(r.tdsAmount)}
                        {r.tdsSection ? ` (${r.tdsSection})` : ""}
                      </TableCell>
                      <TableCell className="text-right font-mono font-medium">
                        ₹{formatInrNumber(r.grossAmount)}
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
