"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
import { formatInrNumber } from "@/lib/money";

interface SummaryRow {
  id: string;
  itemId: string;
  sku: string;
  itemName: string;
  hsnSacCode: string;
  unitOfMeasure: string;
  warehouseId: string;
  warehouseCode: string;
  warehouseName: string;
  qtyOnHand: string;
  avgUnitCost: string;
  valuationAmount: string;
}

interface LedgerRow {
  id: string;
  movementDate: string;
  sourceDocType: string;
  sku: string;
  itemName: string;
  unitOfMeasure: string;
  warehouseCode: string;
  warehouseName: string;
  qtyDelta: string;
  unitCost: string;
  valueDelta: string;
  runningQty: string;
  runningAvgCost: string;
  runningValuation: string;
}

export function StockReportsClient({
  companyId,
  initialSummary,
  initialLedger,
  warehouses,
  trackedGoods,
}: {
  companyId: string;
  initialSummary: { rows: SummaryRow[]; totalQty: string; totalValuation: string };
  initialLedger: { rows: LedgerRow[] };
  warehouses: Array<{ id: string; code: string; name: string }>;
  trackedGoods: Array<{ id: string; sku: string; name: string }>;
}) {
  const [tab, setTab] = useState<"summary" | "ledger">("summary");
  const [warehouseId, setWarehouseId] = useState("");
  const [search, setSearch] = useState("");
  const [itemId, setItemId] = useState("");

  const [summary, setSummary] = useState(initialSummary);
  const [ledger, setLedger] = useState(initialLedger);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFilterSummary(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ companyId });
      if (warehouseId) qs.set("warehouseId", warehouseId);
      if (search.trim()) qs.set("search", search.trim());
      const res = await fetch(`/api/v1/reports/stock-summary?${qs.toString()}`);
      const json = (await res.json()) as {
        data?: { rows: SummaryRow[]; totalQty: string; totalValuation: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load stock summary.");
        return;
      }
      setSummary(json.data);
    } catch {
      setError("Network error while loading stock summary.");
    } finally {
      setLoading(false);
    }
  }

  async function handleFilterLedger(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ companyId, limit: "200" });
      if (warehouseId) qs.set("warehouseId", warehouseId);
      if (itemId) qs.set("itemId", itemId);
      const res = await fetch(`/api/v1/reports/stock-ledger?${qs.toString()}`);
      const json = (await res.json()) as {
        data?: { rows: LedgerRow[] };
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setError(json.error?.message ?? "Failed to load stock ledger.");
        return;
      }
      setLedger(json.data);
    } catch {
      setError("Network error while loading stock ledger.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Quantity On Hand</CardDescription>
            <CardTitle className="font-mono text-2xl">
              {formatInrNumber(summary.totalQty)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Inventory Valuation</CardDescription>
            <CardTitle className="font-mono text-2xl">
              ₹{formatInrNumber(summary.totalValuation)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={tab === "summary" ? "default" : "outline"}
          onClick={() => setTab("summary")}
        >
          Stock Summary
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "ledger" ? "default" : "outline"}
          onClick={() => setTab("ledger")}
        >
          Stock Ledger
        </Button>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      {tab === "summary" ? (
        <div className="space-y-6">
          <Card>
            <CardContent className="pt-6">
              <form onSubmit={handleFilterSummary} className="flex flex-wrap items-end gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="stk-wh">Warehouse</Label>
                  <Select
                    id="stk-wh"
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                  >
                    <option value="">All warehouses</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="stk-search">Search SKU / Name / HSN</Label>
                  <Input
                    id="stk-search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search items…"
                  />
                </div>
                <Button type="submit" disabled={loading}>
                  {loading ? "Loading…" : "Apply Filter"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Stock Summary</CardTitle>
            </CardHeader>
            <CardContent>
              {summary.rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
                  No stock balances recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>SKU</TableHead>
                        <TableHead>Item Name</TableHead>
                        <TableHead>HSN</TableHead>
                        <TableHead>Warehouse</TableHead>
                        <TableHead className="text-right">Qty On Hand</TableHead>
                        <TableHead className="text-right">Avg Unit Cost</TableHead>
                        <TableHead className="text-right">Valuation</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {summary.rows.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-mono text-xs">{r.sku}</TableCell>
                          <TableCell className="font-medium">{r.itemName}</TableCell>
                          <TableCell className="font-mono text-xs">{r.hsnSacCode}</TableCell>
                          <TableCell>{r.warehouseName}</TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.qtyOnHand)} {r.unitOfMeasure}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            ₹{formatInrNumber(r.avgUnitCost)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold">
                            ₹{formatInrNumber(r.valuationAmount)}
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
      ) : (
        <div className="space-y-6">
          <Card>
            <CardContent className="pt-6">
              <form onSubmit={handleFilterLedger} className="flex flex-wrap items-end gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="stkl-item">Item</Label>
                  <Select id="stkl-item" value={itemId} onChange={(e) => setItemId(e.target.value)}>
                    <option value="">All tracked goods</option>
                    {trackedGoods.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.sku} — {i.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="stkl-wh">Warehouse</Label>
                  <Select
                    id="stkl-wh"
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                  >
                    <option value="">All warehouses</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name} ({w.code})
                      </option>
                    ))}
                  </Select>
                </div>
                <Button type="submit" disabled={loading}>
                  {loading ? "Loading…" : "Load Movements"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Append-Only Stock Ledger</CardTitle>
            </CardHeader>
            <CardContent>
              {ledger.rows.length === 0 ? (
                <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
                  No stock movements found.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Source</TableHead>
                        <TableHead>Item</TableHead>
                        <TableHead>Warehouse</TableHead>
                        <TableHead className="text-right">Qty Delta</TableHead>
                        <TableHead className="text-right">Unit Cost</TableHead>
                        <TableHead className="text-right">Value Delta</TableHead>
                        <TableHead className="text-right">Running Qty</TableHead>
                        <TableHead className="text-right">Running Avg</TableHead>
                        <TableHead className="text-right">Running Value</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ledger.rows.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell>{r.movementDate}</TableCell>
                          <TableCell>
                            <Badge variant="outline">{r.sourceDocType}</Badge>
                          </TableCell>
                          <TableCell className="font-medium">
                            {r.sku} — {r.itemName}
                          </TableCell>
                          <TableCell>{r.warehouseName}</TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.qtyDelta)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            ₹{formatInrNumber(r.unitCost)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            ₹{formatInrNumber(r.valueDelta)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            {formatInrNumber(r.runningQty)}
                          </TableCell>
                          <TableCell className="text-right font-mono">
                            ₹{formatInrNumber(r.runningAvgCost)}
                          </TableCell>
                          <TableCell className="text-right font-mono font-medium">
                            ₹{formatInrNumber(r.runningValuation)}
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
      )}
    </div>
  );
}
