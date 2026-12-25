"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import {
  DocumentLineEditor,
  createEmptySalesLine,
  toSalesLinePayload,
  type CatalogItemOption,
  type SalesEditorLine,
  type TaxRateOption,
} from "@/components/sales/DocumentLineEditor";
import { SalesStatusBadge } from "@/components/sales/SalesStatusBadge";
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
import type { RoundingMode } from "@/lib/gst";
import { INDIAN_STATE_CODES } from "@/lib/india";
import { formatInrNumber } from "@/lib/money";
import { formatIstDate } from "@/lib/time";

interface QuotationRow {
  id: string;
  quotationNumber: string;
  quotationDate: string;
  validUntil: string | null;
  customerId: string;
  supplyType: string;
  grandTotal: string;
  status: string;
}

export function QuotationsClient({
  companyId,
  roundingMode,
  quotations,
  branches,
  customers,
  items,
  taxRates,
  canWrite,
}: {
  companyId: string;
  roundingMode: RoundingMode;
  quotations: QuotationRow[];
  branches: Array<{
    id: string;
    name: string;
    code: string;
    stateCode: string;
    isDefault: boolean;
  }>;
  customers: Array<{ id: string; name: string; code: string; stateCode: string }>;
  items: CatalogItemOption[];
  taxRates: TaxRateOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const defaultTaxRate = taxRates.find((r) => r.code === "GST_18")?.id ?? taxRates[0]?.id ?? "";

  const [showCreate, setShowCreate] = useState(false);
  const [branchId, setBranchId] = useState(defaultBranch?.id ?? "");
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [quotationDate, setQuotationDate] = useState(() => formatIstDate(new Date()));
  const [validUntil, setValidUntil] = useState("");
  const [placeOfSupplyStateCode, setPlaceOfSupplyStateCode] = useState(
    customers[0]?.stateCode ?? defaultBranch?.stateCode ?? "27",
  );
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState("");
  const [lines, setLines] = useState<SalesEditorLine[]>(() => [
    createEmptySalesLine(defaultTaxRate),
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const selectedBranch = branches.find((b) => b.id === branchId) ?? defaultBranch;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/sales/quotations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          branchId,
          customerId,
          quotationDate,
          validUntil: validUntil || null,
          placeOfSupplyStateCode,
          notes: notes.trim() || null,
          terms: terms.trim() || null,
          lines: toSalesLinePayload(lines),
        }),
      });
      const json = (await res.json()) as {
        data?: { id: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.data?.id) {
        setError(json.error?.message ?? "Failed to create quotation.");
        return;
      }
      router.push(`/app/sales/quotations/${json.data.id}`);
      router.refresh();
    } catch {
      setError("Network error while creating quotation.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {canWrite ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant={showCreate ? "outline" : "default"}
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? "Close Form" : "New Quotation"}
          </Button>
        </div>
      ) : null}

      {showCreate && canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Create Quotation</CardTitle>
            <CardDescription>
              Select a customer, branch, place of supply, and line items.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-5">
              {error ? <Alert variant="destructive">{error}</Alert> : null}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="qt-branch">Branch</Label>
                  <Select
                    id="qt-branch"
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    required
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.stateCode})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="qt-customer">Customer</Label>
                  <Select
                    id="qt-customer"
                    value={customerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setCustomerId(nextId);
                      const cust = customerMap.get(nextId);
                      if (cust) setPlaceOfSupplyStateCode(cust.stateCode);
                    }}
                    required
                  >
                    {customers.length === 0 ? <option value="">No customers found</option> : null}
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="qt-pos">Place of Supply</Label>
                  <Select
                    id="qt-pos"
                    value={placeOfSupplyStateCode}
                    onChange={(e) => setPlaceOfSupplyStateCode(e.target.value)}
                    required
                  >
                    {Object.entries(INDIAN_STATE_CODES).map(([code, name]) => (
                      <option key={code} value={code}>
                        {code} — {name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="qt-date">Quotation Date</Label>
                  <Input
                    id="qt-date"
                    type="date"
                    value={quotationDate}
                    onChange={(e) => setQuotationDate(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="qt-valid">Valid Until (optional)</Label>
                  <Input
                    id="qt-valid"
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                  />
                </div>
              </div>

              <DocumentLineEditor
                items={items}
                taxRates={taxRates}
                supplierStateCode={selectedBranch?.stateCode ?? "27"}
                placeOfSupplyStateCode={placeOfSupplyStateCode}
                roundingMode={roundingMode}
                lines={lines}
                onChange={setLines}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="qt-notes">Notes</Label>
                  <Input
                    id="qt-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional notes for the customer"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="qt-terms">Terms</Label>
                  <Input
                    id="qt-terms"
                    value={terms}
                    onChange={(e) => setTerms(e.target.value)}
                    placeholder="Payment & delivery terms"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="submit" disabled={submitting || customers.length === 0}>
                  {submitting ? "Creating…" : "Save Quotation"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Quotation Register</CardTitle>
        </CardHeader>
        <CardContent>
          {quotations.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
              No quotations yet. Create your first quotation to get started.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Quotation #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Valid Until</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Supply Type</TableHead>
                    <TableHead className="text-right">Grand Total</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {quotations.map((q) => (
                    <TableRow key={q.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/app/sales/quotations/${q.id}`}
                          className="text-[var(--q-ink)] hover:underline"
                        >
                          {q.quotationNumber}
                        </Link>
                      </TableCell>
                      <TableCell>{q.quotationDate}</TableCell>
                      <TableCell>{q.validUntil ?? "—"}</TableCell>
                      <TableCell>{customerMap.get(q.customerId)?.name ?? "Customer"}</TableCell>
                      <TableCell className="text-xs text-[var(--q-ink-muted)]">
                        {q.supplyType.replaceAll("_", " ")}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(q.grandTotal)}
                      </TableCell>
                      <TableCell>
                        <SalesStatusBadge status={q.status} />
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
