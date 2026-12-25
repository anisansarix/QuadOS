"use client";

import { Plus, Trash2 } from "lucide-react";
import { useMemo } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { calculateDocumentTaxes, type RoundingMode, type TaxType } from "@/lib/gst";
import { isValidIndianStateCode } from "@/lib/india";
import { formatInrAmountInWords, formatInrNumber, toDecimal } from "@/lib/money";

export interface CatalogItemOption {
  id: string;
  sku: string;
  name: string;
  itemType: string;
  hsnSacCode: string;
  unitOfMeasure: string;
  salePrice: string;
  purchasePrice?: string;
  defaultTaxRateId: string | null;
}

export interface TaxRateOption {
  id: string;
  code: string;
  name: string;
  taxType: string;
  ratePercent: string;
  cgstPercent: string;
  sgstPercent: string;
  igstPercent: string;
  cessPercent: string;
}

export interface SalesEditorLine {
  key: string;
  itemId: string;
  itemType: "GOODS" | "SERVICE";
  description: string;
  hsnSacCode: string;
  unitOfMeasure: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  taxRateId: string;
}

export function createEmptySalesLine(defaultTaxRateId = ""): SalesEditorLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    itemId: "",
    itemType: "GOODS",
    description: "",
    hsnSacCode: "",
    unitOfMeasure: "NOS",
    quantity: "1",
    unitPrice: "0.00",
    discountAmount: "0.00",
    taxRateId: defaultTaxRateId,
  };
}

export function toSalesLinePayload(lines: SalesEditorLine[]) {
  return lines.map((line) => ({
    itemId: line.itemId ? line.itemId : null,
    itemType: line.itemType,
    description: line.description.trim() || undefined,
    hsnSacCode: line.hsnSacCode.trim().toUpperCase() || undefined,
    unitOfMeasure: line.unitOfMeasure.trim().toUpperCase() || "NOS",
    quantity: line.quantity.trim() || "1",
    unitPrice: line.unitPrice.trim() || "0",
    discountAmount: line.discountAmount.trim() || "0",
    taxRateId: line.taxRateId ? line.taxRateId : null,
  }));
}

export function DocumentLineEditor({
  items,
  taxRates,
  supplierStateCode,
  placeOfSupplyStateCode,
  roundingMode,
  lines,
  onChange,
  disabled = false,
  priceMode = "sale",
  taxContextLabel,
}: {
  items: CatalogItemOption[];
  taxRates: TaxRateOption[];
  supplierStateCode: string;
  placeOfSupplyStateCode: string;
  roundingMode: RoundingMode;
  lines: SalesEditorLine[];
  onChange: (lines: SalesEditorLine[]) => void;
  disabled?: boolean;
  priceMode?: "sale" | "purchase";
  taxContextLabel?: string;
}) {
  const taxRateMap = useMemo(() => new Map(taxRates.map((t) => [t.id, t])), [taxRates]);
  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const preview = useMemo(() => {
    if (
      lines.length === 0 ||
      !isValidIndianStateCode(supplierStateCode) ||
      !isValidIndianStateCode(placeOfSupplyStateCode)
    ) {
      return null;
    }

    try {
      const gstLines = lines.map((line) => {
        const rate = line.taxRateId ? taxRateMap.get(line.taxRateId) : undefined;
        const qty = line.quantity.trim() === "" ? "0" : line.quantity;
        const price = line.unitPrice.trim() === "" ? "0" : line.unitPrice;
        const discount = line.discountAmount.trim() === "" ? "0" : line.discountAmount;
        return {
          quantity: qty,
          unitPrice: price,
          discountAmount: discount,
          taxType: (rate?.taxType ?? "EXEMPT") as TaxType,
          cgstPercent: rate?.cgstPercent ?? "0",
          sgstPercent: rate?.sgstPercent ?? "0",
          igstPercent: rate?.igstPercent ?? "0",
          cessPercent: rate?.cessPercent ?? "0",
          hsnSacCode: line.hsnSacCode.trim() || "0000",
        };
      });

      return calculateDocumentTaxes({
        supplierStateCode,
        placeOfSupplyStateCode,
        roundingMode,
        lines: gstLines,
      });
    } catch {
      return null;
    }
  }, [lines, placeOfSupplyStateCode, roundingMode, supplierStateCode, taxRateMap]);

  function updateLine(index: number, patch: Partial<SalesEditorLine>) {
    onChange(lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  }

  function handleSelectItem(index: number, itemId: string) {
    const selected = itemMap.get(itemId);
    if (!selected) {
      updateLine(index, { itemId: "" });
      return;
    }
    const rawPrice =
      priceMode === "purchase"
        ? (selected.purchasePrice ?? selected.salePrice)
        : selected.salePrice;
    updateLine(index, {
      itemId: selected.id,
      itemType: selected.itemType === "SERVICE" ? "SERVICE" : "GOODS",
      description: selected.name,
      hsnSacCode: selected.hsnSacCode,
      unitOfMeasure: selected.unitOfMeasure,
      unitPrice: Number(rawPrice).toFixed(2),
      taxRateId: selected.defaultTaxRateId ?? lines[index]?.taxRateId ?? "",
    });
  }

  function handleAddLine() {
    const fallbackRate = taxRates.find((r) => r.code === "GST_18")?.id ?? taxRates[0]?.id ?? "";
    onChange([...lines, createEmptySalesLine(fallbackRate)]);
  }

  function handleRemoveLine(index: number) {
    if (lines.length <= 1) return;
    onChange(lines.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-[var(--q-ink)]">Line Items</h3>
          {preview ? (
            <Badge variant={preview.supplyType === "INTRA_STATE" ? "success" : "default"}>
              {preview.supplyType === "INTRA_STATE"
                ? "INTRA_STATE (CGST + SGST)"
                : "INTER_STATE (IGST)"}
            </Badge>
          ) : null}
          {taxContextLabel ? <Badge variant="outline">{taxContextLabel}</Badge> : null}
        </div>
        {!disabled ? (
          <Button type="button" variant="outline" size="sm" onClick={handleAddLine}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Line
          </Button>
        ) : null}
      </div>

      <div className="overflow-x-auto rounded-md border border-[var(--q-border)]">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="min-w-[200px]">Item / Description</TableHead>
              <TableHead className="w-28">Type / HSN-SAC</TableHead>
              <TableHead className="w-24">Qty / UoM</TableHead>
              <TableHead className="w-28">Unit Price</TableHead>
              <TableHead className="w-24">Discount</TableHead>
              <TableHead className="min-w-[140px]">Tax Rate</TableHead>
              <TableHead className="w-28 text-right">Line Total</TableHead>
              {!disabled ? <TableHead className="w-12" /> : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((line, index) => {
              const calc = preview?.lines[index];
              return (
                <TableRow key={line.key}>
                  <TableCell className="align-top">
                    <div className="space-y-1.5">
                      <Select
                        aria-label={`Line ${index + 1} Catalog Item`}
                        value={line.itemId}
                        disabled={disabled}
                        onChange={(e) => handleSelectItem(index, e.target.value)}
                      >
                        <option value="">Custom line item…</option>
                        {items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.sku} — {item.name}
                          </option>
                        ))}
                      </Select>
                      <Input
                        aria-label={`Line ${index + 1} Description`}
                        placeholder="Item or service description"
                        value={line.description}
                        disabled={disabled}
                        onChange={(e) => updateLine(index, { description: e.target.value })}
                      />
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="space-y-1.5">
                      <Select
                        aria-label={`Line ${index + 1} Item Type`}
                        value={line.itemType}
                        disabled={disabled}
                        onChange={(e) =>
                          updateLine(index, {
                            itemType: e.target.value === "SERVICE" ? "SERVICE" : "GOODS",
                          })
                        }
                      >
                        <option value="GOODS">GOODS</option>
                        <option value="SERVICE">SERVICE</option>
                      </Select>
                      <Input
                        aria-label={`Line ${index + 1} HSN/SAC`}
                        placeholder={line.itemType === "SERVICE" ? "SAC" : "HSN"}
                        value={line.hsnSacCode}
                        disabled={disabled}
                        onChange={(e) =>
                          updateLine(index, { hsnSacCode: e.target.value.toUpperCase() })
                        }
                      />
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="space-y-1.5">
                      <Input
                        aria-label={`Line ${index + 1} Quantity`}
                        type="number"
                        step="0.0001"
                        min="0.0001"
                        value={line.quantity}
                        disabled={disabled}
                        onChange={(e) => updateLine(index, { quantity: e.target.value })}
                      />
                      <Input
                        aria-label={`Line ${index + 1} UoM`}
                        placeholder="NOS"
                        value={line.unitOfMeasure}
                        disabled={disabled}
                        onChange={(e) =>
                          updateLine(index, { unitOfMeasure: e.target.value.toUpperCase() })
                        }
                      />
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    <Input
                      aria-label={`Line ${index + 1} Unit Price`}
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.unitPrice}
                      disabled={disabled}
                      onChange={(e) => updateLine(index, { unitPrice: e.target.value })}
                    />
                  </TableCell>
                  <TableCell className="align-top">
                    <Input
                      aria-label={`Line ${index + 1} Discount`}
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.discountAmount}
                      disabled={disabled}
                      onChange={(e) => updateLine(index, { discountAmount: e.target.value })}
                    />
                  </TableCell>
                  <TableCell className="align-top">
                    <Select
                      aria-label={`Line ${index + 1} Tax Rate`}
                      value={line.taxRateId}
                      disabled={disabled}
                      onChange={(e) => updateLine(index, { taxRateId: e.target.value })}
                    >
                      <option value="">No tax / Exempt</option>
                      {taxRates.map((rate) => (
                        <option key={rate.id} value={rate.id}>
                          {rate.code} ({Number(rate.ratePercent)}%)
                        </option>
                      ))}
                    </Select>
                    {calc ? (
                      <p className="mt-1 text-[11px] text-[var(--q-ink-subtle)]">
                        Tax: ₹{formatInrNumber(calc.taxTotal)}
                      </p>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right align-top font-mono text-sm font-medium text-[var(--q-ink)]">
                    {calc ? `₹${formatInrNumber(calc.lineTotal)}` : "—"}
                  </TableCell>
                  {!disabled ? (
                    <TableCell className="align-top">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={lines.length <= 1}
                        onClick={() => handleRemoveLine(index)}
                        aria-label={`Remove line ${index + 1}`}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--q-ink-subtle)]" aria-hidden="true" />
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {preview ? (
        <div className="grid gap-4 rounded-md border border-[var(--q-border)] bg-[var(--q-canvas)] p-4 md:grid-cols-2">
          <div className="space-y-1 text-xs text-[var(--q-ink-muted)]">
            <p className="font-medium text-[var(--q-ink)]">Amount in Words</p>
            <p>{formatInrAmountInWords(preview.grandTotal)}</p>
          </div>
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between text-[var(--q-ink-muted)]">
              <span>Subtotal</span>
              <span className="font-mono">₹{formatInrNumber(preview.subtotal)}</span>
            </div>
            {toDecimal(preview.totalDiscount).gt(0) ? (
              <div className="flex justify-between text-[var(--q-ink-muted)]">
                <span>Discount</span>
                <span className="font-mono">-₹{formatInrNumber(preview.totalDiscount)}</span>
              </div>
            ) : null}
            <div className="flex justify-between text-[var(--q-ink-muted)]">
              <span>Taxable Value</span>
              <span className="font-mono">₹{formatInrNumber(preview.totalTaxable)}</span>
            </div>
            {preview.supplyType === "INTRA_STATE" ? (
              <>
                <div className="flex justify-between text-[var(--q-ink-muted)]">
                  <span>CGST</span>
                  <span className="font-mono">₹{formatInrNumber(preview.totalCgst)}</span>
                </div>
                <div className="flex justify-between text-[var(--q-ink-muted)]">
                  <span>SGST</span>
                  <span className="font-mono">₹{formatInrNumber(preview.totalSgst)}</span>
                </div>
              </>
            ) : (
              <div className="flex justify-between text-[var(--q-ink-muted)]">
                <span>IGST</span>
                <span className="font-mono">₹{formatInrNumber(preview.totalIgst)}</span>
              </div>
            )}
            {toDecimal(preview.totalCess).gt(0) ? (
              <div className="flex justify-between text-[var(--q-ink-muted)]">
                <span>Cess</span>
                <span className="font-mono">₹{formatInrNumber(preview.totalCess)}</span>
              </div>
            ) : null}
            {!toDecimal(preview.roundOff).isZero() ? (
              <div className="flex justify-between text-[var(--q-ink-muted)]">
                <span>Round-Off ({roundingMode})</span>
                <span className="font-mono">₹{formatInrNumber(preview.roundOff)}</span>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-[var(--q-border)] pt-2 text-base font-semibold text-[var(--q-ink)]">
              <span>Grand Total</span>
              <span className="font-mono">₹{formatInrNumber(preview.grandTotal)}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
