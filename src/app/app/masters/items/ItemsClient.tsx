"use client";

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
import { formatInrNumber } from "@/lib/money";

export interface CatalogItem {
  id: string;
  itemType: string;
  sku: string;
  name: string;
  description: string | null;
  hsnSacCode: string;
  unitOfMeasure: string;
  trackInventory: boolean;
  defaultTaxRateId: string | null;
  salePrice: string;
  purchasePrice: string;
  defaultTdsSection: string | null;
  defaultTdsRate: string | null;
  isActive: boolean;
}

export interface TaxRateOption {
  id: string;
  code: string;
  name: string;
  ratePercent: string;
}

export function ItemsClient({
  companyId,
  inventoryEnabled,
  initialItems,
  taxRates,
  canWrite,
}: {
  companyId: string;
  inventoryEnabled: boolean;
  initialItems: CatalogItem[];
  taxRates: TaxRateOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  const [itemType, setItemType] = useState<"GOODS" | "SERVICE">("GOODS");
  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [hsnSacCode, setHsnSacCode] = useState("");
  const [unitOfMeasure, setUnitOfMeasure] = useState("NOS");
  const [trackInventory, setTrackInventory] = useState(inventoryEnabled);
  const [defaultTaxRateId, setDefaultTaxRateId] = useState(taxRates[0]?.id ?? "");
  const [salePrice, setSalePrice] = useState("0");
  const [purchasePrice, setPurchasePrice] = useState("0");
  const [defaultTdsSection, setDefaultTdsSection] = useState("");
  const [defaultTdsRate, setDefaultTdsRate] = useState("");
  const [isActive, setIsActive] = useState(true);

  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  const taxRateMap = useMemo(
    () => new Map(taxRates.map((t) => [t.id, `${t.code} (${Number(t.ratePercent)}%)`])),
    [taxRates],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return initialItems.filter((item) => {
      if (typeFilter !== "ALL" && item.itemType !== typeFilter) return false;
      if (q) {
        const hay = `${item.sku} ${item.name} ${item.hsnSacCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [initialItems, typeFilter, search]);

  function resetForm() {
    setEditingId(null);
    setItemType("GOODS");
    setSku("");
    setName("");
    setHsnSacCode("");
    setUnitOfMeasure("NOS");
    setTrackInventory(inventoryEnabled);
    setDefaultTaxRateId(taxRates[0]?.id ?? "");
    setSalePrice("0");
    setPurchasePrice("0");
    setDefaultTdsSection("");
    setDefaultTdsRate("");
    setIsActive(true);
  }

  function startEdit(item: CatalogItem) {
    setEditingId(item.id);
    setItemType(item.itemType as "GOODS" | "SERVICE");
    setSku(item.sku);
    setName(item.name);
    setHsnSacCode(item.hsnSacCode);
    setUnitOfMeasure(item.unitOfMeasure);
    setTrackInventory(item.itemType === "GOODS" ? item.trackInventory : false);
    setDefaultTaxRateId(item.defaultTaxRateId ?? "");
    setSalePrice(item.salePrice);
    setPurchasePrice(item.purchasePrice);
    setDefaultTdsSection(item.defaultTdsSection ?? "");
    setDefaultTdsRate(item.defaultTdsRate ?? "");
    setIsActive(item.isActive);
    setMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setSubmitting(true);
    try {
      const payload = {
        ...(editingId ? {} : { companyId, itemType, sku }),
        name,
        hsnSacCode,
        unitOfMeasure,
        trackInventory: itemType === "GOODS" ? trackInventory : false,
        defaultTaxRateId: defaultTaxRateId || null,
        salePrice: salePrice.trim() || "0",
        purchasePrice: purchasePrice.trim() || "0",
        defaultTdsSection: itemType === "SERVICE" ? defaultTdsSection.trim() || null : null,
        defaultTdsRate: itemType === "SERVICE" ? defaultTdsRate.trim() || null : null,
        isActive,
      };

      const url = editingId ? `/api/v1/masters/items/${editingId}` : "/api/v1/masters/items";
      const method = editingId ? "PATCH" : "POST";

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: body.error?.message ?? "Could not save item.",
        });
        return;
      }

      setMessage({ type: "success", text: editingId ? "Item updated." : "Item created." });
      resetForm();
      router.refresh();
    } catch {
      setMessage({ type: "destructive", text: "Network error while saving item." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Catalog</CardTitle>
            <CardDescription>Unified Goods (HSN) and Services (SAC) master.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select
              aria-label="Filter by item type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-36"
            >
              <option value="ALL">All Types</option>
              <option value="GOODS">Goods</option>
              <option value="SERVICE">Service</option>
            </Select>
            <Input
              aria-label="Search items"
              placeholder="Search SKU, name, HSN/SAC..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-56"
            />
          </div>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <p className="text-sm text-[var(--q-ink-muted)]">No items found.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>SKU</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>HSN / SAC</TableHead>
                  <TableHead>Tax Rate</TableHead>
                  <TableHead className="text-right">Sale Price</TableHead>
                  <TableHead className="text-right">Purchase</TableHead>
                  <TableHead>Tracking / TDS</TableHead>
                  {canWrite ? <TableHead className="text-right">Action</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-mono text-xs">{item.sku}</TableCell>
                    <TableCell className="font-medium">{item.name}</TableCell>
                    <TableCell>
                      <Badge variant={item.itemType === "GOODS" ? "default" : "secondary"}>
                        {item.itemType}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {item.hsnSacCode} ({item.unitOfMeasure})
                    </TableCell>
                    <TableCell className="text-xs">
                      {item.defaultTaxRateId ? (taxRateMap.get(item.defaultTaxRateId) ?? "—") : "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      ₹{formatInrNumber(item.salePrice)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      ₹{formatInrNumber(item.purchasePrice)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {item.itemType === "GOODS" ? (
                        <Badge variant={item.trackInventory ? "success" : "outline"}>
                          {item.trackInventory ? "Tracked" : "Non-tracked"}
                        </Badge>
                      ) : item.defaultTdsSection ? (
                        `TDS ${item.defaultTdsSection}${item.defaultTdsRate ? ` (${item.defaultTdsRate}%)` : ""}`
                      ) : (
                        "Service"
                      )}
                    </TableCell>
                    {canWrite ? (
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => startEdit(item)}>
                          Edit
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>{editingId ? "Edit Item / Service" : "Add Item / Service"}</CardTitle>
            <CardDescription>
              Services automatically disable inventory tracking and expose TDS defaults.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="item-type">Item Type</Label>
                <Select
                  id="item-type"
                  disabled={Boolean(editingId)}
                  value={itemType}
                  onChange={(e) => {
                    const nextType = e.target.value as "GOODS" | "SERVICE";
                    setItemType(nextType);
                    if (nextType === "SERVICE") {
                      setTrackInventory(false);
                      if (unitOfMeasure === "NOS") setUnitOfMeasure("HRS");
                    } else if (inventoryEnabled) {
                      setTrackInventory(true);
                    }
                  }}
                >
                  <option value="GOODS">Goods</option>
                  <option value="SERVICE">Service</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-sku">SKU</Label>
                <Input
                  id="item-sku"
                  required
                  disabled={Boolean(editingId)}
                  value={sku}
                  onChange={(e) => setSku(e.target.value.toUpperCase())}
                  placeholder={itemType === "GOODS" ? "LAP-001" : "SRV-001"}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-name">Name</Label>
                <Input
                  id="item-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={itemType === "GOODS" ? "Business Laptop" : "Consulting Retainer"}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-hsn-sac">
                  {itemType === "SERVICE" ? "SAC Code" : "HSN Code"}
                </Label>
                <Input
                  id="item-hsn-sac"
                  required
                  value={hsnSacCode}
                  onChange={(e) => setHsnSacCode(e.target.value.toUpperCase())}
                  placeholder={itemType === "SERVICE" ? "998314" : "8471"}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-uom">Unit of Measure</Label>
                <Input
                  id="item-uom"
                  required
                  value={unitOfMeasure}
                  onChange={(e) => setUnitOfMeasure(e.target.value.toUpperCase())}
                  placeholder="NOS"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-tax-rate">Default Tax Rate</Label>
                <Select
                  id="item-tax-rate"
                  value={defaultTaxRateId}
                  onChange={(e) => setDefaultTaxRateId(e.target.value)}
                >
                  <option value="">None</option>
                  {taxRates.map((rate) => (
                    <option key={rate.id} value={rate.id}>
                      {rate.code} — {rate.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-sale-price">Sale Price (INR)</Label>
                <Input
                  id="item-sale-price"
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="item-purchase-price">Purchase Price (INR)</Label>
                <Input
                  id="item-purchase-price"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                />
              </div>

              {itemType === "SERVICE" ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="item-tds-section">Default TDS Section (Optional)</Label>
                    <Input
                      id="item-tds-section"
                      value={defaultTdsSection}
                      onChange={(e) => setDefaultTdsSection(e.target.value.toUpperCase())}
                      placeholder="194J"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="item-tds-rate">Default TDS Rate % (Optional)</Label>
                    <Input
                      id="item-tds-rate"
                      value={defaultTdsRate}
                      onChange={(e) => setDefaultTdsRate(e.target.value)}
                      placeholder="10.00"
                    />
                  </div>
                </>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-4 sm:col-span-3">
                <div className="flex flex-wrap items-center gap-6">
                  <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
                    <input
                      type="checkbox"
                      checked={itemType === "GOODS" ? trackInventory : false}
                      disabled={itemType === "SERVICE"}
                      onChange={(e) => setTrackInventory(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--q-border)]"
                    />
                    Track Inventory
                  </label>
                  <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
                    <input
                      type="checkbox"
                      checked={isActive}
                      onChange={(e) => setIsActive(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--q-border)]"
                    />
                    Active
                  </label>
                </div>
                <div className="flex gap-2">
                  {editingId ? (
                    <Button type="button" variant="outline" onClick={resetForm}>
                      Cancel
                    </Button>
                  ) : null}
                  <Button type="submit" disabled={submitting}>
                    {submitting ? "Saving..." : editingId ? "Update Item" : "Add Item"}
                  </Button>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
