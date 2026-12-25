"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { PurchaseStatusBadge } from "@/components/purchases/PurchaseStatusBadge";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
}

export function DebitNoteDetailClient({
  debitNote,
  vendorName,
  parentBillNumber,
  canPost,
}: {
  debitNote: DebitNoteDetail;
  vendorName: string;
  parentBillNumber: string | null;
  canPost: boolean;
}) {
  const router = useRouter();
  const postIdemKey = useIdempotencyKey();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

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

        {debitNote.status === "DRAFT" && canPost ? (
          <Button size="sm" disabled={busy} onClick={handlePost}>
            {busy ? "Posting…" : "Post Debit Note"}
          </Button>
        ) : null}
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-3">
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
      </div>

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
    </div>
  );
}
