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

interface InvoiceRow {
  id: string;
  invoiceNumber: string | null;
  invoiceDate: string;
  dueDate: string;
  customerName: string;
  placeOfSupplyStateCode: string;
  grandTotal: string;
  balanceDue: string;
  status: string;
  paymentStatus: string;
}

export function InvoicesClient({
  companyId,
  roundingMode,
  initialStatusFilter,
  invoices,
  branches,
  warehouses,
  customers,
  items,
  taxRates,
  canWrite,
}: {
  companyId: string;
  roundingMode: RoundingMode;
  initialStatusFilter: string;
  invoices: InvoiceRow[];
  branches: Array<{
    id: string;
    name: string;
    code: string;
    stateCode: string;
    isDefault: boolean;
  }>;
  warehouses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  customers: Array<{ id: string; name: string; code: string; stateCode: string }>;
  items: CatalogItemOption[];
  taxRates: TaxRateOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const defaultWarehouse = warehouses.find((w) => w.isDefault) ?? warehouses[0];
  const defaultTaxRate = taxRates.find((r) => r.code === "GST_18")?.id ?? taxRates[0]?.id ?? "";

  const [showCreate, setShowCreate] = useState(false);
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter);
  const [branchId, setBranchId] = useState(defaultBranch?.id ?? "");
  const [warehouseId, setWarehouseId] = useState(defaultWarehouse?.id ?? "");
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [invoiceDate, setInvoiceDate] = useState(() => formatIstDate(new Date()));
  const [dueDate, setDueDate] = useState(() => formatIstDate(new Date()));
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

  const filteredInvoices = useMemo(() => {
    if (statusFilter === "ALL") return invoices;
    return invoices.filter((inv) => inv.status === statusFilter);
  }, [invoices, statusFilter]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/sales/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          branchId,
          warehouseId: warehouseId || null,
          customerId,
          invoiceDate,
          dueDate,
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
        setError(json.error?.message ?? "Failed to create draft invoice.");
        return;
      }
      router.push(`/app/sales/invoices/${json.data.id}`);
      router.refresh();
    } catch {
      setError("Network error while creating draft invoice.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Label htmlFor="inv-status-filter" className="text-xs text-[var(--q-ink-subtle)]">
            Status
          </Label>
          <Select
            id="inv-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-36"
          >
            <option value="ALL">All</option>
            <option value="DRAFT">Draft</option>
            <option value="POSTED">Posted</option>
          </Select>
        </div>

        {canWrite ? (
          <Button
            type="button"
            variant={showCreate ? "outline" : "default"}
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? "Close Form" : "New Draft Invoice"}
          </Button>
        ) : null}
      </div>

      {showCreate && canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Create Draft Tax Invoice</CardTitle>
            <CardDescription>
              Drafts do not consume GST invoice numbers until posted.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-5">
              {error ? <Alert variant="destructive">{error}</Alert> : null}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="inv-branch">Branch</Label>
                  <Select
                    id="inv-branch"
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
                  <Label htmlFor="inv-customer">Customer</Label>
                  <Select
                    id="inv-customer"
                    value={customerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setCustomerId(nextId);
                      const cust = customerMap.get(nextId);
                      if (cust) setPlaceOfSupplyStateCode(cust.stateCode);
                    }}
                    required
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="inv-pos">Place of Supply</Label>
                  <Select
                    id="inv-pos"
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
                  <Label htmlFor="inv-date">Invoice Date</Label>
                  <Input
                    id="inv-date"
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="inv-due">Due Date</Label>
                  <Input
                    id="inv-due"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                  />
                </div>

                {warehouses.length > 0 ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="inv-warehouse">Warehouse (for tracked goods)</Label>
                    <Select
                      id="inv-warehouse"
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
                supplierStateCode={selectedBranch?.stateCode ?? "27"}
                placeOfSupplyStateCode={placeOfSupplyStateCode}
                roundingMode={roundingMode}
                lines={lines}
                onChange={setLines}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="inv-notes">Notes</Label>
                  <Input id="inv-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="inv-terms">Terms</Label>
                  <Input id="inv-terms" value={terms} onChange={(e) => setTerms(e.target.value)} />
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={submitting || customers.length === 0}>
                  {submitting ? "Saving…" : "Save Draft Invoice"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Invoice Register</CardTitle>
        </CardHeader>
        <CardContent>
          {filteredInvoices.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
              No sales invoices match the current filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Invoice #</TableHead>
                    <TableHead>Invoice Date</TableHead>
                    <TableHead>Due Date</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>POS</TableHead>
                    <TableHead className="text-right">Grand Total</TableHead>
                    <TableHead className="text-right">Balance Due</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Payment</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredInvoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/app/sales/invoices/${inv.id}`}
                          className="text-[var(--q-ink)] hover:underline"
                        >
                          {inv.invoiceNumber ?? "DRAFT"}
                        </Link>
                      </TableCell>
                      <TableCell>{inv.invoiceDate}</TableCell>
                      <TableCell>{inv.dueDate}</TableCell>
                      <TableCell>{inv.customerName}</TableCell>
                      <TableCell>{inv.placeOfSupplyStateCode}</TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(inv.grandTotal)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(inv.balanceDue)}
                      </TableCell>
                      <TableCell>
                        <SalesStatusBadge status={inv.status} />
                      </TableCell>
                      <TableCell>
                        <SalesStatusBadge status={inv.paymentStatus} />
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
