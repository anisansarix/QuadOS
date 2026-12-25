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
import { formatInrNumber, toDecimal } from "@/lib/money";
import { formatIstDate } from "@/lib/time";

interface PurchaseBillRow {
  id: string;
  billNumber: string | null;
  vendorBillNumber: string | null;
  billDate: string;
  dueDate: string;
  vendorName: string;
  grandTotal: string;
  tdsAmount: string;
  netPayable: string;
  balanceDue: string;
  status: string;
  paymentStatus: string;
}

export function PurchaseBillsClient({
  companyId,
  roundingMode,
  initialStatusFilter,
  bills,
  branches,
  warehouses,
  vendors,
  items,
  taxRates,
  canWrite,
}: {
  companyId: string;
  roundingMode: RoundingMode;
  initialStatusFilter: string;
  bills: PurchaseBillRow[];
  branches: Array<{
    id: string;
    name: string;
    code: string;
    stateCode: string;
    isDefault: boolean;
  }>;
  warehouses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  vendors: Array<{
    id: string;
    name: string;
    code: string;
    stateCode: string;
    defaultTdsSection?: string | null;
  }>;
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
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? "");
  const [vendorBillNumber, setVendorBillNumber] = useState("");
  const [vendorBillDate, setVendorBillDate] = useState(() => formatIstDate(new Date()));
  const [billDate, setBillDate] = useState(() => formatIstDate(new Date()));
  const [dueDate, setDueDate] = useState(() => formatIstDate(new Date()));
  const [placeOfSupplyStateCode, setPlaceOfSupplyStateCode] = useState(
    defaultBranch?.stateCode ?? "24",
  );
  const [tdsSection, setTdsSection] = useState(vendors[0]?.defaultTdsSection ?? "");
  const [tdsAmount, setTdsAmount] = useState("0.00");
  const [notes, setNotes] = useState("");
  const [terms, setTerms] = useState("");
  const [lines, setLines] = useState<SalesEditorLine[]>(() => [
    createEmptySalesLine(defaultTaxRate),
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const vendorMap = useMemo(() => new Map(vendors.map((v) => [v.id, v])), [vendors]);
  const selectedVendor = vendorMap.get(vendorId);

  const filteredBills = useMemo(() => {
    if (statusFilter === "ALL") return bills;
    return bills.filter((b) => b.status === statusFilter);
  }, [bills, statusFilter]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/purchases/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          branchId,
          warehouseId: warehouseId || null,
          vendorId,
          vendorBillNumber: vendorBillNumber.trim() || null,
          vendorBillDate: vendorBillDate || null,
          billDate,
          dueDate,
          placeOfSupplyStateCode,
          tdsSection: tdsSection.trim() || null,
          tdsAmount: toDecimal(tdsAmount || "0").toFixed(4),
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
        setError(json.error?.message ?? "Failed to create draft purchase bill.");
        return;
      }
      router.push(`/app/purchases/bills/${json.data.id}`);
      router.refresh();
    } catch {
      setError("Network error while creating draft purchase bill.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Label htmlFor="bill-status-filter" className="text-xs text-[var(--q-ink-subtle)]">
            Status
          </Label>
          <Select
            id="bill-status-filter"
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
            {showCreate ? "Close Form" : "New Purchase Bill"}
          </Button>
        ) : null}
      </div>

      {showCreate && canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>Create Draft Purchase Bill</CardTitle>
            <CardDescription>
              Drafts do not post stock-in or Input GST until posted. Duplicate vendor bill numbers
              are blocked on post.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-5">
              {error ? <Alert variant="destructive">{error}</Alert> : null}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="pb-vendor">Vendor</Label>
                  <Select
                    id="pb-vendor"
                    value={vendorId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setVendorId(nextId);
                      const v = vendorMap.get(nextId);
                      if (v?.defaultTdsSection && !tdsSection) {
                        setTdsSection(v.defaultTdsSection);
                      }
                    }}
                    required
                  >
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.code})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pb-branch">Receiving Branch</Label>
                  <Select
                    id="pb-branch"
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
                  <Label htmlFor="pb-pos">Place of Supply</Label>
                  <Select
                    id="pb-pos"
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
                  <Label htmlFor="pb-vendor-bill-no">Vendor Bill Number</Label>
                  <Input
                    id="pb-vendor-bill-no"
                    value={vendorBillNumber}
                    onChange={(e) => setVendorBillNumber(e.target.value)}
                    placeholder="SUP-INV-001"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pb-vendor-bill-date">Vendor Bill Date</Label>
                  <Input
                    id="pb-vendor-bill-date"
                    type="date"
                    value={vendorBillDate}
                    onChange={(e) => setVendorBillDate(e.target.value)}
                  />
                </div>

                {warehouses.length > 0 ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="pb-warehouse">Warehouse (Stock-In)</Label>
                    <Select
                      id="pb-warehouse"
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

                <div className="space-y-1.5">
                  <Label htmlFor="pb-bill-date">Bill Date</Label>
                  <Input
                    id="pb-bill-date"
                    type="date"
                    value={billDate}
                    onChange={(e) => setBillDate(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pb-due-date">Due Date</Label>
                  <Input
                    id="pb-due-date"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="pb-tds-section">Bill-Time TDS Section</Label>
                    <Input
                      id="pb-tds-section"
                      value={tdsSection}
                      onChange={(e) => setTdsSection(e.target.value)}
                      placeholder="194C"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="pb-tds-amount">Bill-Time TDS (INR)</Label>
                    <Input
                      id="pb-tds-amount"
                      type="number"
                      step="0.01"
                      min="0"
                      value={tdsAmount}
                      onChange={(e) => setTdsAmount(e.target.value)}
                    />
                  </div>
                </div>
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
                  <Label htmlFor="pb-notes">Notes</Label>
                  <Input id="pb-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="pb-terms">Terms</Label>
                  <Input id="pb-terms" value={terms} onChange={(e) => setTerms(e.target.value)} />
                </div>
              </div>

              <div className="flex justify-end">
                <Button type="submit" disabled={submitting || vendors.length === 0}>
                  {submitting ? "Saving…" : "Save Draft Purchase Bill"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Purchase Bill Register</CardTitle>
        </CardHeader>
        <CardContent>
          {filteredBills.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
              No purchase bills match the current filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bill #</TableHead>
                    <TableHead>Vendor Bill #</TableHead>
                    <TableHead>Bill Date</TableHead>
                    <TableHead>Due Date</TableHead>
                    <TableHead>Vendor</TableHead>
                    <TableHead className="text-right">Grand Total</TableHead>
                    <TableHead className="text-right">TDS</TableHead>
                    <TableHead className="text-right">Net Payable</TableHead>
                    <TableHead className="text-right">Balance Due</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Payment</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredBills.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="font-medium">
                        <Link
                          href={`/app/purchases/bills/${b.id}`}
                          className="text-[var(--q-ink)] hover:underline"
                        >
                          {b.billNumber ?? "DRAFT"}
                        </Link>
                      </TableCell>
                      <TableCell className="text-xs text-[var(--q-ink-muted)]">
                        {b.vendorBillNumber ?? "—"}
                      </TableCell>
                      <TableCell>{b.billDate}</TableCell>
                      <TableCell>{b.dueDate}</TableCell>
                      <TableCell>{b.vendorName}</TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(b.grandTotal)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(b.tdsAmount)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(b.netPayable)}
                      </TableCell>
                      <TableCell className="text-right font-mono">
                        ₹{formatInrNumber(b.balanceDue)}
                      </TableCell>
                      <TableCell>
                        <PurchaseStatusBadge status={b.status} />
                      </TableCell>
                      <TableCell>
                        <PurchaseStatusBadge status={b.paymentStatus} />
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
