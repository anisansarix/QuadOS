"use client";

import { Download, FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { SalesStatusBadge } from "@/components/sales/SalesStatusBadge";
import { Alert } from "@/components/ui/alert";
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
import { getIndianStateName } from "@/lib/india";
import { formatInrAmountInWords, formatInrNumber, toDecimal } from "@/lib/money";

interface QuotationDetail {
  id: string;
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

export function QuotationDetailClient({
  quotation,
  customerName,
  branchName,
  warehouses,
  canWrite,
}: {
  quotation: QuotationDetail;
  customerName: string;
  branchName: string;
  warehouses: Array<{ id: string; name: string; isDefault: boolean }>;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const defaultWarehouseId = warehouses.find((w) => w.isDefault)?.id ?? warehouses[0]?.id ?? null;

  async function updateStatus(status: "SENT" | "ACCEPTED" | "REJECTED") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/sales/quotations/${quotation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to update quotation status.");
        return;
      }
      router.refresh();
    } catch {
      setError("Network error while updating status.");
    } finally {
      setBusy(false);
    }
  }

  async function handleConvert(target: "sales_order" | "sales_invoice") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/sales/quotations/${quotation.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target,
          warehouseId: target === "sales_invoice" ? defaultWarehouseId : null,
        }),
      });
      const json = (await res.json()) as {
        data?: { id: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.data?.id) {
        setError(json.error?.message ?? "Failed to convert quotation.");
        return;
      }
      if (target === "sales_order") {
        router.push(`/app/sales/orders/${json.data.id}`);
      } else {
        router.push(`/app/sales/invoices/${json.data.id}`);
      }
      router.refresh();
    } catch {
      setError("Network error while converting quotation.");
    } finally {
      setBusy(false);
    }
  }

  const canConvert =
    canWrite && quotation.status !== "CONVERTED" && quotation.status !== "REJECTED";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
              {quotation.quotationNumber}
            </h1>
            <SalesStatusBadge status={quotation.status} />
          </div>
          <p className="text-sm text-[var(--q-ink-muted)]">
            <Link href="/app/sales/quotations" className="hover:underline">
              Quotations
            </Link>{" "}
            / {customerName} • {branchName}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <a
              href={`/api/v1/sales/quotations/${quotation.id}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              Preview PDF
            </a>
          </Button>
          <Button asChild variant="outline" size="sm">
            <a href={`/api/v1/sales/quotations/${quotation.id}/pdf?download=1`}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Download PDF
            </a>
          </Button>
          {canWrite && quotation.status === "DRAFT" ? (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => updateStatus("SENT")}
            >
              Mark Sent
            </Button>
          ) : null}
          {canWrite && (quotation.status === "DRAFT" || quotation.status === "SENT") ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => updateStatus("ACCEPTED")}
              >
                Mark Accepted
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => updateStatus("REJECTED")}
              >
                Reject
              </Button>
            </>
          ) : null}
          {canConvert ? (
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => handleConvert("sales_order")}
              >
                Convert to Sales Order
              </Button>
              <Button size="sm" disabled={busy} onClick={() => handleConvert("sales_invoice")}>
                Convert to Tax Invoice
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Quotation Date</CardDescription>
            <CardTitle className="text-base">{quotation.quotationDate}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Valid Until</CardDescription>
            <CardTitle className="text-base">{quotation.validUntil ?? "—"}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Place of Supply</CardDescription>
            <CardTitle className="text-base">
              {quotation.placeOfSupplyStateCode} —{" "}
              {getIndianStateName(quotation.placeOfSupplyStateCode) ?? ""}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Grand Total</CardDescription>
            <CardTitle className="font-mono text-base">
              ₹{formatInrNumber(quotation.grandTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Line Items</CardTitle>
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
              {quotation.lines.map((l) => {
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
            <div className="space-y-2 text-xs text-[var(--q-ink-muted)]">
              <p className="font-medium text-[var(--q-ink)]">Amount in Words</p>
              <p>{formatInrAmountInWords(quotation.grandTotal)}</p>
              {quotation.notes ? <p>Notes: {quotation.notes}</p> : null}
              {quotation.terms ? <p>Terms: {quotation.terms}</p> : null}
            </div>
            <div className="space-y-1 text-sm">
              <div className="flex justify-between">
                <span className="text-[var(--q-ink-muted)]">Taxable Value</span>
                <span className="font-mono">₹{formatInrNumber(quotation.totalTaxable)}</span>
              </div>
              {quotation.supplyType === "INTRA_STATE" ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">CGST</span>
                    <span className="font-mono">₹{formatInrNumber(quotation.totalCgst)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--q-ink-muted)]">SGST</span>
                    <span className="font-mono">₹{formatInrNumber(quotation.totalSgst)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between">
                  <span className="text-[var(--q-ink-muted)]">IGST</span>
                  <span className="font-mono">₹{formatInrNumber(quotation.totalIgst)}</span>
                </div>
              )}
              {!toDecimal(quotation.roundOff).isZero() ? (
                <div className="flex justify-between">
                  <span className="text-[var(--q-ink-muted)]">Round-Off</span>
                  <span className="font-mono">₹{formatInrNumber(quotation.roundOff)}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-[var(--q-border)] pt-2 font-semibold text-[var(--q-ink)]">
                <span>Grand Total</span>
                <span className="font-mono">₹{formatInrNumber(quotation.grandTotal)}</span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
