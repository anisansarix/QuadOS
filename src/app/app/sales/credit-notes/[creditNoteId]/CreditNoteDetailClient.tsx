"use client";

import { Download, FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  DocumentCompliancePanel,
  type SerializedComplianceStatus,
} from "@/components/compliance/DocumentCompliancePanel";
import { SalesStatusBadge } from "@/components/sales/SalesStatusBadge";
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

interface CreditNoteDetail {
  id: string;
  creditNoteNumber: string | null;
  creditNoteDate: string;
  salesInvoiceId: string;
  reason: string;
  status: string;
  restockItems: boolean;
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

export function CreditNoteDetailClient({
  creditNote,
  customerName,
  parentInvoiceNumber,
  complianceStatus,
  canPost,
}: {
  creditNote: CreditNoteDetail;
  customerName: string;
  parentInvoiceNumber: string | null;
  complianceStatus: SerializedComplianceStatus | null;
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
        JSON.stringify({ action: "post_credit_note", creditNoteId: creditNote.id }),
      );
      const res = await fetch(`/api/v1/sales/credit-notes/${creditNote.id}/post`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        data?: { creditNoteNumber?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to post credit note.");
        return;
      }
      postIdemKey.reset();
      setSuccess(`Credit Note posted as ${json.data?.creditNoteNumber ?? "sequential number"}.`);
      router.refresh();
    } catch {
      setError("Network error while posting credit note.");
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
              {creditNote.creditNoteNumber ?? "Draft Credit Note"}
            </h1>
            <SalesStatusBadge status={creditNote.status} />
            <Badge variant={creditNote.restockItems ? "success" : "outline"}>
              {creditNote.restockItems ? "Restock Items" : "Price/Service Adjustment"}
            </Badge>
          </div>
          <p className="text-sm text-[var(--q-ink-muted)]">
            <Link href="/app/sales/credit-notes" className="hover:underline">
              Credit Notes
            </Link>{" "}
            / {customerName} • Against{" "}
            <Link
              href={`/app/sales/invoices/${creditNote.salesInvoiceId}`}
              className="font-medium underline"
            >
              {parentInvoiceNumber ?? "Tax Invoice"}
            </Link>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a
              href={`/api/v1/sales/credit-notes/${creditNote.id}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              Preview PDF
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={`/api/v1/sales/credit-notes/${creditNote.id}/pdf?download=1`}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Download PDF
            </a>
          </Button>
          {creditNote.status === "DRAFT" && canPost ? (
            <Button size="sm" disabled={busy} onClick={handlePost}>
              {busy ? "Posting…" : "Post Credit Note"}
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Credit Note Date</CardDescription>
            <CardTitle className="text-base">{creditNote.creditNoteDate}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Reason</CardDescription>
            <CardTitle className="text-base">{creditNote.reason}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Grand Total</CardDescription>
            <CardTitle className="font-mono text-base">
              ₹{formatInrNumber(creditNote.grandTotal)}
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
                <TableHead className="text-right">GST</TableHead>
                <TableHead className="text-right">Line Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {creditNote.lines.map((l) => {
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
              <p>{formatInrAmountInWords(creditNote.grandTotal)}</p>
            </div>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--q-ink-muted)]">Taxable Value</span>
                <span className="font-mono">₹{formatInrNumber(creditNote.totalTaxable)}</span>
              </div>
              {creditNote.supplyType === "INTRA_STATE" ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">CGST</span>
                    <span className="font-mono">₹{formatInrNumber(creditNote.totalCgst)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">SGST</span>
                    <span className="font-mono">₹{formatInrNumber(creditNote.totalSgst)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <span className="text-[var(--q-ink-muted)]">IGST</span>
                  <span className="font-mono">₹{formatInrNumber(creditNote.totalIgst)}</span>
                </div>
              )}
              {!toDecimal(creditNote.roundOff).isZero() ? (
                <div className="flex justify-between">
                  <span className="text-[var(--q-ink-muted)]">Round-Off</span>
                  <span className="font-mono">₹{formatInrNumber(creditNote.roundOff)}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-[var(--q-border)] pt-2 font-semibold text-[var(--q-ink)]">
                <span>Grand Total</span>
                <span className="font-mono">₹{formatInrNumber(creditNote.grandTotal)}</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {creditNote.status === "POSTED" && complianceStatus ? (
        <DocumentCompliancePanel
          documentType="CREDIT_NOTE"
          documentId={creditNote.id}
          initialStatus={complianceStatus}
          canPost={canPost}
        />
      ) : null}
    </div>
  );
}
