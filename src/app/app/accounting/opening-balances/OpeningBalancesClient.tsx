"use client";

import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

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
import { useIdempotencyKey } from "@/lib/idempotency-client";
import { formatInrNumber, toDecimal } from "@/lib/money";
import { formatIstDate } from "@/lib/time";

interface OpeningVoucherRow {
  id: string;
  entryNumber: string;
  entryDate: string;
  narration: string | null;
  totalDebit: string;
  totalCredit: string;
  lineCount: number;
}

interface GlLineDraft {
  key: string;
  glAccountId: string;
  partyId: string;
  debit: string;
  credit: string;
  description: string;
}

interface StockLineDraft {
  key: string;
  itemId: string;
  quantity: string;
  unitCost: string;
}

export function OpeningBalancesClient({
  companyId,
  hasInventoryModule,
  vouchers,
  glAccounts,
  parties,
  trackedGoods,
  branches,
  warehouses,
  canWriteAccounting,
  canWriteInventory,
}: {
  companyId: string;
  hasInventoryModule: boolean;
  vouchers: OpeningVoucherRow[];
  glAccounts: Array<{ id: string; code: string; name: string; systemRole: string | null }>;
  parties: Array<{ id: string; code: string; name: string; partyType: string }>;
  trackedGoods: Array<{ id: string; sku: string; name: string; purchasePrice: string }>;
  branches: Array<{ id: string; name: string; isDefault: boolean }>;
  warehouses: Array<{ id: string; name: string; code: string; isDefault: boolean }>;
  canWriteAccounting: boolean;
  canWriteInventory: boolean;
}) {
  const router = useRouter();
  const glIdemKey = useIdempotencyKey();
  const stockIdemKey = useIdempotencyKey();
  const defaultBranchId = branches.find((b) => b.isDefault)?.id ?? branches[0]?.id ?? "";
  const defaultWarehouseId = warehouses.find((w) => w.isDefault)?.id ?? warehouses[0]?.id ?? "";
  const bankAccountId =
    glAccounts.find((a) => a.systemRole === "BANK")?.id ?? glAccounts[0]?.id ?? "";

  const [tab, setTab] = useState<"gl" | "stock">("gl");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // GL voucher state
  const [glEntryDate, setGlEntryDate] = useState(() => formatIstDate(new Date()));
  const [glBranchId, setGlBranchId] = useState(defaultBranchId);
  const [glNarration, setGlNarration] = useState("");
  const [autoBalance, setAutoBalance] = useState(true);
  const [glLines, setGlLines] = useState<GlLineDraft[]>([
    {
      key: "gl-1",
      glAccountId: bankAccountId,
      partyId: "",
      debit: "0.00",
      credit: "0.00",
      description: "",
    },
  ]);

  // Stock voucher state
  const [stockDate, setStockDate] = useState(() => formatIstDate(new Date()));
  const [stockWarehouseId, setStockWarehouseId] = useState(defaultWarehouseId);
  const [stockNarration, setStockNarration] = useState("");
  const [stockLines, setStockLines] = useState<StockLineDraft[]>([
    {
      key: "stk-1",
      itemId: trackedGoods[0]?.id ?? "",
      quantity: "1",
      unitCost: trackedGoods[0] ? Number(trackedGoods[0].purchasePrice).toFixed(2) : "0.00",
    },
  ]);

  const glMap = useMemo(() => new Map(glAccounts.map((a) => [a.id, a])), [glAccounts]);
  const itemMap = useMemo(() => new Map(trackedGoods.map((i) => [i.id, i])), [trackedGoods]);

  const glTotals = useMemo(() => {
    let dr = toDecimal(0);
    let cr = toDecimal(0);
    for (const l of glLines) {
      dr = dr.plus(toDecimal(l.debit || "0"));
      cr = cr.plus(toDecimal(l.credit || "0"));
    }
    return { dr, cr, diff: dr.minus(cr) };
  }, [glLines]);

  const stockTotal = useMemo(() => {
    let total = toDecimal(0);
    for (const l of stockLines) {
      total = total.plus(toDecimal(l.quantity || "0").times(toDecimal(l.unitCost || "0")));
    }
    return total;
  }, [stockLines]);

  async function handlePostGl(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const payloadLines = glLines
        .filter((l) => Number(l.debit) > 0 || Number(l.credit) > 0)
        .map((l) => ({
          glAccountId: l.glAccountId,
          partyId: l.partyId || null,
          debit: toDecimal(l.debit || "0").toFixed(4),
          credit: toDecimal(l.credit || "0").toFixed(4),
          description: l.description.trim() || null,
        }));

      const body = {
        companyId,
        branchId: glBranchId || null,
        entryDate: glEntryDate,
        narration: glNarration.trim() || null,
        autoBalanceWithEquity: autoBalance,
        lines: payloadLines,
      };
      const idempotencyKey = glIdemKey.getKey(JSON.stringify({ action: "opening_gl", body }));
      const res = await fetch("/api/v1/accounting/opening-balances", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as {
        data?: { voucherNumber?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to post opening balance voucher.");
        return;
      }
      glIdemKey.reset();
      setSuccess(`Opening balance voucher posted as ${json.data?.voucherNumber ?? "OB/..."}.`);
      router.refresh();
    } catch {
      setError("Network error while posting opening balance voucher.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePostStock(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const body = {
        companyId,
        branchId: defaultBranchId || null,
        entryDate: stockDate,
        narration: stockNarration.trim() || null,
        lines: stockLines.map((l) => ({
          warehouseId: stockWarehouseId,
          itemId: l.itemId,
          quantity: toDecimal(l.quantity || "0").toFixed(4),
          unitCost: toDecimal(l.unitCost || "0").toFixed(4),
        })),
      };
      const idempotencyKey = stockIdemKey.getKey(JSON.stringify({ action: "opening_stock", body }));
      const res = await fetch("/api/v1/accounting/opening-stock", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as {
        data?: { voucherNumber?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to post opening stock.");
        return;
      }
      stockIdemKey.reset();
      setSuccess(`Opening stock voucher posted as ${json.data?.voucherNumber ?? "OB/..."}.`);
      router.refresh();
    } catch {
      setError("Network error while posting opening stock.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={tab === "gl" ? "default" : "outline"}
          onClick={() => {
            setTab("gl");
            setError(null);
            setSuccess(null);
          }}
        >
          Opening GL / AR / AP
        </Button>
        <Button
          type="button"
          size="sm"
          variant={tab === "stock" ? "default" : "outline"}
          onClick={() => {
            setTab("stock");
            setError(null);
            setSuccess(null);
          }}
        >
          Opening Stock Cutover
        </Button>
      </div>

      {error ? <Alert variant="destructive">{error}</Alert> : null}
      {success ? <Alert variant="success">{success}</Alert> : null}

      {tab === "gl" ? (
        <Card>
          <CardHeader>
            <CardTitle>Opening GL / AR / AP Balance Voucher</CardTitle>
            <CardDescription>
              Enter opening account balances. Any imbalance can be plugged automatically to Opening
              Balance Equity.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!canWriteAccounting ? (
              <Alert variant="default">You have read-only access to accounting vouchers.</Alert>
            ) : (
              <form onSubmit={handlePostGl} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="ob-gl-date">Entry Date</Label>
                    <Input
                      id="ob-gl-date"
                      type="date"
                      value={glEntryDate}
                      onChange={(e) => setGlEntryDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ob-gl-branch">Branch (Optional)</Label>
                    <Select
                      id="ob-gl-branch"
                      value={glBranchId}
                      onChange={(e) => setGlBranchId(e.target.value)}
                    >
                      <option value="">Company-wide</option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ob-gl-narration">Narration</Label>
                    <Input
                      id="ob-gl-narration"
                      value={glNarration}
                      onChange={(e) => setGlNarration(e.target.value)}
                      placeholder="FY opening balances cutover"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto rounded-md border border-[var(--q-border)]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="min-w-[220px]">GL Account</TableHead>
                        <TableHead className="min-w-[180px]">Party (AR/AP)</TableHead>
                        <TableHead className="w-32">Debit</TableHead>
                        <TableHead className="w-32">Credit</TableHead>
                        <TableHead className="min-w-[160px]">Description</TableHead>
                        <TableHead className="w-12" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {glLines.map((line, idx) => {
                        const acct = glMap.get(line.glAccountId);
                        const isPartyAccount =
                          acct?.systemRole === "AR" || acct?.systemRole === "AP";
                        return (
                          <TableRow key={line.key}>
                            <TableCell>
                              <Select
                                aria-label={`Opening Line ${idx + 1} GL Account`}
                                value={line.glAccountId}
                                onChange={(e) =>
                                  setGlLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx ? { ...l, glAccountId: e.target.value } : l,
                                    ),
                                  )
                                }
                              >
                                {glAccounts.map((a) => (
                                  <option key={a.id} value={a.id}>
                                    {a.code} — {a.name}
                                  </option>
                                ))}
                              </Select>
                            </TableCell>
                            <TableCell>
                              <Select
                                aria-label={`Opening Line ${idx + 1} Party`}
                                value={line.partyId}
                                disabled={!isPartyAccount}
                                onChange={(e) =>
                                  setGlLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx ? { ...l, partyId: e.target.value } : l,
                                    ),
                                  )
                                }
                              >
                                <option value="">{isPartyAccount ? "Select party…" : "—"}</option>
                                {parties.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} ({p.partyType})
                                  </option>
                                ))}
                              </Select>
                            </TableCell>
                            <TableCell>
                              <Input
                                aria-label={`Opening Line ${idx + 1} Debit`}
                                type="number"
                                step="0.01"
                                min="0"
                                value={line.debit}
                                onChange={(e) =>
                                  setGlLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx ? { ...l, debit: e.target.value } : l,
                                    ),
                                  )
                                }
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                aria-label={`Opening Line ${idx + 1} Credit`}
                                type="number"
                                step="0.01"
                                min="0"
                                value={line.credit}
                                onChange={(e) =>
                                  setGlLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx ? { ...l, credit: e.target.value } : l,
                                    ),
                                  )
                                }
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                aria-label={`Opening Line ${idx + 1} Description`}
                                value={line.description}
                                onChange={(e) =>
                                  setGlLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx ? { ...l, description: e.target.value } : l,
                                    ),
                                  )
                                }
                              />
                            </TableCell>
                            <TableCell>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={glLines.length <= 1}
                                onClick={() =>
                                  setGlLines((prev) => prev.filter((_, i) => i !== idx))
                                }
                              >
                                <Trash2
                                  className="h-4 w-4 text-[var(--q-ink-subtle)]"
                                  aria-hidden="true"
                                />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setGlLines((prev) => [
                        ...prev,
                        {
                          key: `gl-${Date.now()}`,
                          glAccountId: bankAccountId,
                          partyId: "",
                          debit: "0.00",
                          credit: "0.00",
                          description: "",
                        },
                      ])
                    }
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add Line
                  </Button>

                  <label
                    htmlFor="ob-auto-balance"
                    className="flex cursor-pointer items-center gap-2 text-sm text-[var(--q-ink-muted)]"
                  >
                    <input
                      id="ob-auto-balance"
                      type="checkbox"
                      checked={autoBalance}
                      onChange={(e) => setAutoBalance(e.target.checked)}
                    />
                    <span>Auto-balance difference to Opening Balance Equity</span>
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-[var(--q-border)] bg-[var(--q-canvas)] p-4 text-sm">
                  <div className="flex flex-wrap gap-6">
                    <span>
                      Total Debit:{" "}
                      <span className="font-mono font-semibold">
                        ₹{formatInrNumber(glTotals.dr.toFixed(4))}
                      </span>
                    </span>
                    <span>
                      Total Credit:{" "}
                      <span className="font-mono font-semibold">
                        ₹{formatInrNumber(glTotals.cr.toFixed(4))}
                      </span>
                    </span>
                    <span>
                      Imbalance:{" "}
                      <span className="font-mono font-semibold">
                        ₹{formatInrNumber(glTotals.diff.abs().toFixed(4))}
                      </span>
                    </span>
                  </div>
                  <Button type="submit" disabled={busy}>
                    {busy ? "Posting…" : "Post Opening Voucher"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Opening Stock Cutover</CardTitle>
            <CardDescription>
              Seed initial warehouse quantities and unit costs for inventory-tracked GOODS. Posts a
              matching Dr Inventory / Cr Opening Balance Equity journal.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!hasInventoryModule ? (
              <Alert variant="default">
                Inventory module is disabled for this company. Enable it in{" "}
                <Link href="/app/settings/company" className="underline">
                  Company Settings
                </Link>
                .
              </Alert>
            ) : !canWriteInventory || !canWriteAccounting ? (
              <Alert variant="default">
                Both inventory and accounting write permissions are required to post opening stock.
              </Alert>
            ) : trackedGoods.length === 0 ? (
              <Alert variant="default">
                No inventory-tracked GOODS items found. Create one under{" "}
                <Link href="/app/masters/items" className="underline">
                  Items &amp; Services
                </Link>
                .
              </Alert>
            ) : (
              <form onSubmit={handlePostStock} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="ob-stk-date">Movement Date</Label>
                    <Input
                      id="ob-stk-date"
                      type="date"
                      value={stockDate}
                      onChange={(e) => setStockDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ob-stk-wh">Warehouse</Label>
                    <Select
                      id="ob-stk-wh"
                      value={stockWarehouseId}
                      onChange={(e) => setStockWarehouseId(e.target.value)}
                      required
                    >
                      {warehouses.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name} ({w.code})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ob-stk-narration">Narration</Label>
                    <Input
                      id="ob-stk-narration"
                      value={stockNarration}
                      onChange={(e) => setStockNarration(e.target.value)}
                      placeholder="Opening stock cutover"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto rounded-md border border-[var(--q-border)]">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="min-w-[240px]">Tracked Goods Item</TableHead>
                        <TableHead className="w-32">Quantity</TableHead>
                        <TableHead className="w-36">Unit Cost (INR)</TableHead>
                        <TableHead className="w-36 text-right">Line Value</TableHead>
                        <TableHead className="w-12" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {stockLines.map((line, idx) => {
                        const lineVal = toDecimal(line.quantity || "0").times(
                          toDecimal(line.unitCost || "0"),
                        );
                        return (
                          <TableRow key={line.key}>
                            <TableCell>
                              <Select
                                aria-label={`Opening Stock Line ${idx + 1} Item`}
                                value={line.itemId}
                                onChange={(e) => {
                                  const nextItem = itemMap.get(e.target.value);
                                  setStockLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx
                                        ? {
                                            ...l,
                                            itemId: e.target.value,
                                            unitCost: nextItem
                                              ? Number(nextItem.purchasePrice).toFixed(2)
                                              : l.unitCost,
                                          }
                                        : l,
                                    ),
                                  );
                                }}
                              >
                                {trackedGoods.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.sku} — {item.name}
                                  </option>
                                ))}
                              </Select>
                            </TableCell>
                            <TableCell>
                              <Input
                                aria-label={`Opening Stock Line ${idx + 1} Quantity`}
                                type="number"
                                step="0.0001"
                                min="0.0001"
                                value={line.quantity}
                                onChange={(e) =>
                                  setStockLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx ? { ...l, quantity: e.target.value } : l,
                                    ),
                                  )
                                }
                                required
                              />
                            </TableCell>
                            <TableCell>
                              <Input
                                aria-label={`Opening Stock Line ${idx + 1} Unit Cost`}
                                type="number"
                                step="0.01"
                                min="0"
                                value={line.unitCost}
                                onChange={(e) =>
                                  setStockLines((prev) =>
                                    prev.map((l, i) =>
                                      i === idx ? { ...l, unitCost: e.target.value } : l,
                                    ),
                                  )
                                }
                                required
                              />
                            </TableCell>
                            <TableCell className="text-right font-mono font-medium">
                              ₹{formatInrNumber(lineVal.toFixed(4))}
                            </TableCell>
                            <TableCell>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={stockLines.length <= 1}
                                onClick={() =>
                                  setStockLines((prev) => prev.filter((_, i) => i !== idx))
                                }
                              >
                                <Trash2
                                  className="h-4 w-4 text-[var(--q-ink-subtle)]"
                                  aria-hidden="true"
                                />
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-[var(--q-border)] bg-[var(--q-canvas)] p-4">
                  <p className="text-sm">
                    Total Opening Stock Value:{" "}
                    <span className="font-mono font-semibold text-[var(--q-ink)]">
                      ₹{formatInrNumber(stockTotal.toFixed(4))}
                    </span>
                  </p>
                  <Button type="submit" disabled={busy}>
                    {busy ? "Posting…" : "Post Opening Stock"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Posted Opening Vouchers</CardTitle>
          <CardDescription>
            All cutover vouchers allocated from the dedicated OB sequence.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {vouchers.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--q-ink-subtle)]">
              No opening balance vouchers posted yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Voucher #</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Narration</TableHead>
                  <TableHead className="text-right">Lines</TableHead>
                  <TableHead className="text-right">Total Debit</TableHead>
                  <TableHead className="text-right">Total Credit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vouchers.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell className="font-mono font-medium">
                      <Badge variant="outline">{v.entryNumber}</Badge>
                    </TableCell>
                    <TableCell>{v.entryDate}</TableCell>
                    <TableCell className="text-sm text-[var(--q-ink-muted)]">
                      {v.narration ?? "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono">{v.lineCount}</TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(v.totalDebit)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      ₹{formatInrNumber(v.totalCredit)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
