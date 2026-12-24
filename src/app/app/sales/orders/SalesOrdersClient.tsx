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

interface SalesOrderRow {
  id: string;
  orderNumber: string;
  orderDate: string;
  expectedDeliveryDate: string | null;
  customerId: string;
  grandTotal: string;
  status: string;
}

export function SalesOrdersClient({
  companyId,
  roundingMode,
  orders,
  branches,
  customers,
  items,
  taxRates,
  canWrite,
}: {
  companyId: string;
  roundingMode: RoundingMode;
  orders: SalesOrderRow[];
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
  const [orderDate, setOrderDate] = useState(() => formatIstDate(new Date()));
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState("");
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
      const res = await fetch("/api/v1/sales/sales-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          branchId,
          customerId,
          orderDate,
          expectedDeliveryDate: expectedDeliveryDate || null,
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
        setError(json.error?.message ?? "Failed to create sales order.");
        return;
      }
      router.push(`/app/sales/orders/${json.data.id}`);
      router.refresh();
    } catch {
      setError("Network error while creating sales order.");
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
            {showCreate ? "Close Form" : "New Sales Order"}
          </Button>
        </div>
      ) : null}

      {showCreate && canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Create Sales Order</CardTitle>
            <CardDescription>Record a customer order before invoicing.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-5">
              {error ? <Alert variant="destructive">{error}</Alert> : null}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="so-branch">Branch</Label>
                  <Select
                    id="so-branch"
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
                  <Label htmlFor="so-customer">Customer</Label>
                  <Select
                    id="so-customer"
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
                  <Label htmlFor="so-pos">Place of Supply</Label>
                  <Select
                    id="so-pos"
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
                  <Label htmlFor="so-date">Order Date</Label>
                  <Input
                    id="so-date"
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="so-delivery">Expected Delivery</Label>
                  <Input
                    id="so-delivery"
                    type="date"
                    value={expectedDeliveryDate}
                    onChange={(e) => setExpectedDeliveryDate(e.target.value)}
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
                  <Label htmlFor="so-notes">Notes</Label>
                  <Input id="so-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="so-terms">Terms</Label>
                  <Input id="so-terms" value={terms} onChange={(e) => setTerms(e.target.value)} />
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={submitting || customers.length === 0}>
                  {submitting ? "Creating…" : "Save Sales Order"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Sales Order Register</CardTitle>
        </CardHeader>
        <CardContent>
          {orders.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
              No sales orders yet. Create an order or convert an accepted quotation.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Expected Delivery</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead className="text-right">Grand Total</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/app/sales/orders/${o.id}`}
                          className="text-[var(--q-ink)] hover:underline"
                        >
                          {o.orderNumber}
                        </Link>
                      </TableCell>
                      <TableCell>{o.orderDate}</TableCell>
                      <TableCell>{o.expectedDeliveryDate ?? "—"}</TableCell>
                      <TableCell>{customerMap.get(o.customerId)?.name ?? "Customer"}</TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(o.grandTotal)}
                      </TableCell>
                      <TableCell>
                        <SalesStatusBadge status={o.status} />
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
