"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import { PurchaseStatusBadge } from "@/components/purchases/PurchaseStatusBadge";
import {
  DocumentLineEditor,
  createEmptySalesLine,
  toSalesLinePayload,
  type CatalogItemOption,
  type SalesEditorLine,
  type TaxRateOption,
} from "@/components/sales/DocumentLineEditor";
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

interface PurchaseOrderRow {
  id: string;
  orderNumber: string;
  orderDate: string;
  expectedDeliveryDate: string | null;
  vendorId: string;
  supplyType: string;
  grandTotal: string;
  status: string;
}

export function PurchaseOrdersClient({
  companyId,
  roundingMode,
  orders,
  branches,
  warehouses,
  vendors,
  items,
  taxRates,
  canWrite,
}: {
  companyId: string;
  roundingMode: RoundingMode;
  orders: PurchaseOrderRow[];
  branches: Array<{
    id: string;
    name: string;
    code: string;
    stateCode: string;
    isDefault: boolean;
  }>;
  warehouses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  vendors: Array<{ id: string; name: string; code: string; stateCode: string }>;
  items: CatalogItemOption[];
  taxRates: TaxRateOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const defaultWarehouse = warehouses.find((w) => w.isDefault) ?? warehouses[0];
  const defaultTaxRate = taxRates.find((r) => r.code === "GST_18")?.id ?? taxRates[0]?.id ?? "";

  const [showCreate, setShowCreate] = useState(false);
  const [branchId, setBranchId] = useState(defaultBranch?.id ?? "");
  const [warehouseId, setWarehouseId] = useState(defaultWarehouse?.id ?? "");
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? "");
  const [orderDate, setOrderDate] = useState(() => formatIstDate(new Date()));
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState("");
  const [placeOfSupplyStateCode, setPlaceOfSupplyStateCode] = useState(
    defaultBranch?.stateCode ?? "24",
  );
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState("");
  const [lines, setLines] = useState<SalesEditorLine[]>(() => [
    createEmptySalesLine(defaultTaxRate),
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const vendorMap = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const selectedVendor = vendorMap.get(vendorId);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/purchases/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          branchId,
          warehouseId: warehouseId || null,
          vendorId,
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
        setError(json.error?.message ?? "Failed to create purchase order.");
        return;
      }
      router.push(`/app/purchases/orders/${json.data.id}`);
      router.refresh();
    } catch {
      setError("Network error while creating purchase order.");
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
            {showCreate ? "Close Form" : "New Purchase Order"}
          </Button>
        </div>
      ) : null}

      {showCreate && canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Create Purchase Order</CardTitle>
            <CardDescription>
              Select a vendor, receiving branch, and items (prefilled with purchase prices).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-5">
              {error ? <Alert variant="destructive">{error}</Alert> : null}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="po-vendor">Vendor</Label>
                  <Select
                    id="po-vendor"
                    value={vendorId}
                    onChange={(e) => setVendorId(e.target.value)}
                    required
                  >
                    {vendors.length === 0 ? <option value="">No vendors found</option> : null}
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.code})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="po-branch">Receiving Branch</Label>
                  <Select
                    id="po-branch"
                    value={branchId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setBranchId(nextId);
                      const branch = branches.find((b) => b.id === nextId);
                      if (branch) setPlaceOfSupplyStateCode(branch.stateCode);
                    }}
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
                  <Label htmlFor="po-pos">Place of Supply</Label>
                  <Select
                    id="po-pos"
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
                  <Label htmlFor="po-date">Order Date</Label>
                  <Input
                    id="po-date"
                    type="date"
                    value={orderDate}
                    onChange={(e) => setOrderDate(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="po-delivery">Expected Delivery</Label>
                  <Input
                    id="po-delivery"
                    type="date"
                    value={expectedDeliveryDate}
                    onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                  />
                </div>

                {warehouses.length > 0 ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="po-warehouse">Warehouse</Label>
                    <Select
                      id="po-warehouse"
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
                supplierStateCode={selectedVendor?.stateCode ?? "24"}
                placeOfSupplyStateCode={placeOfSupplyStateCode}
                roundingMode={roundingMode}
                lines={lines}
                onChange={setLines}
                priceMode="purchase"
                taxContextLabel="Input GST"
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="po-notes">Notes</Label>
                  <Input id="po-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="po-terms">Terms</Label>
                  <Input id="po-terms" value={terms} onChange={(e) => setTerms(e.target.value)} />
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={submitting || vendors.length === 0}>
                  {submitting ? "Creating…" : "Save Purchase Order"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Purchase Order Register</CardTitle>
        </CardHeader>
        <CardContent>
          {orders.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
              No purchase orders yet. Create your first purchase order to get started.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>PO #</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Expected Delivery</TableHead>
                    <TableHead>Vendor</TableHead>
                    <TableHead>Supply Type</TableHead>
                    <TableHead className="text-right">Grand Total</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {orders.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/app/purchases/orders/${o.id}`}
                          className="text-[var(--q-ink)] hover:underline"
                        >
                          {o.orderNumber}
                        </Link>
                      </TableCell>
                      <TableCell>{o.orderDate}</TableCell>
                      <TableCell>{o.expectedDeliveryDate ?? "—"}</TableCell>
                      <TableCell>{vendorMap.get(o.vendorId)?.name ?? "Vendor"}</TableCell>
                      <TableCell className="text-xs text-[var(--q-ink-muted)]">
                        {o.supplyType.replaceAll("_", " ")}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(o.grandTotal)}
                      </TableCell>
                      <TableCell>
                        <PurchaseStatusBadge status={o.status} />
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
