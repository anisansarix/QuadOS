"use client";

import { useRouter } from "next/navigation";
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

export interface TaxRateRow {
  id: string;
  code: string;
  name: string;
  taxType: string;
  ratePercent: string;
  cgstPercent: string;
  sgstPercent: string;
  igstPercent: string;
  cessPercent: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  isDefault: boolean;
  isActive: boolean;
}

export function TaxRatesClient({
  companyId,
  initialRates,
  canWrite,
}: {
  companyId: string;
  initialRates: TaxRateRow[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [taxType, setTaxType] = useState<"GST" | "EXEMPT" | "NIL_RATED" | "NON_GST">("GST");
  const [ratePercent, setRatePercent] = useState("18.000");
  const [cgstPercent, setCgstPercent] = useState("9.000");
  const [sgstPercent, setSgstPercent] = useState("9.000");
  const [igstPercent, setIgstPercent] = useState("18.000");
  const [cessPercent, setCessPercent] = useState("0.000");
  const [effectiveFrom, setEffectiveFrom] = useState("2026-04-01");
  const [effectiveTo, setEffectiveTo] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  function autoSplitGstRate(nextRate: string) {
    setRatePercent(nextRate);
    const num = Number(nextRate);
    if (!Number.isNaN(num) && num >= 0 && taxType === "GST") {
      const half = (num / 2).toFixed(3);
      setCgstPercent(half);
      setSgstPercent(half);
      setIgstPercent(num.toFixed(3));
    }
  }

  function resetForm() {
    setEditingId(null);
    setCode("");
    setName("");
    setTaxType("GST");
    setRatePercent("18.000");
    setCgstPercent("9.000");
    setSgstPercent("9.000");
    setIgstPercent("18.000");
    setCessPercent("0.000");
    setEffectiveFrom("2026-04-01");
    setEffectiveTo("");
    setIsDefault(false);
    setIsActive(true);
  }

  function startEdit(rate: TaxRateRow) {
    setEditingId(rate.id);
    setCode(rate.code);
    setName(rate.name);
    setTaxType(rate.taxType as "GST" | "EXEMPT" | "NIL_RATED" | "NON_GST");
    setRatePercent(rate.ratePercent);
    setCgstPercent(rate.cgstPercent);
    setSgstPercent(rate.sgstPercent);
    setIgstPercent(rate.igstPercent);
    setCessPercent(rate.cessPercent);
    setEffectiveFrom(rate.effectiveFrom);
    setEffectiveTo(rate.effectiveTo ?? "");
    setIsDefault(rate.isDefault);
    setIsActive(rate.isActive);
    setMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setSubmitting(true);
    try {
      const url = editingId
        ? `/api/v1/masters/tax-rates/${editingId}`
        : "/api/v1/masters/tax-rates";
      const method = editingId ? "PATCH" : "POST";
      const bodyPayload = editingId
        ? {
            name,
            effectiveTo: effectiveTo.trim() || null,
            isDefault,
            isActive,
          }
        : {
            companyId,
            code,
            name,
            taxType,
            ratePercent,
            cgstPercent,
            sgstPercent,
            igstPercent,
            cessPercent,
            effectiveFrom,
            effectiveTo: effectiveTo.trim() || null,
            isDefault,
            isActive,
          };

      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyPayload),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: body.error?.message ?? "Could not save tax rate.",
        });
        return;
      }

      setMessage({
        type: "success",
        text: editingId ? "Tax rate updated." : "Tax rate created.",
      });
      resetForm();
      router.refresh();
    } catch {
      setMessage({ type: "destructive", text: "Network error while saving tax rate." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>GST Tax Slabs</CardTitle>
          <CardDescription>
            Effective-dated tax rates copied from Indian GST system templates plus custom rules.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Rate %</TableHead>
                <TableHead>Split (CGST / SGST / IGST / Cess)</TableHead>
                <TableHead>Effective Window</TableHead>
                <TableHead>Status</TableHead>
                {canWrite ? <TableHead className="text-right">Action</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {initialRates.map((rate) => (
                <TableRow key={rate.id}>
                  <TableCell className="font-mono text-xs font-medium">{rate.code}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{rate.name}</span>
                      {rate.isDefault ? <Badge variant="success">Default</Badge> : null}
                      {rate.effectiveFrom === "2025-09-22" ? (
                        <Badge variant="outline">GST 2.0</Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">{rate.taxType}</Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {Number(rate.ratePercent)}%
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--q-ink-muted)]">
                    {Number(rate.cgstPercent)}% / {Number(rate.sgstPercent)}% /{" "}
                    {Number(rate.igstPercent)}% / {Number(rate.cessPercent)}%
                  </TableCell>
                  <TableCell className="text-xs text-[var(--q-ink-muted)]">
                    {rate.effectiveFrom} → {rate.effectiveTo ?? "Open"}
                  </TableCell>
                  <TableCell>
                    {rate.effectiveTo &&
                    rate.effectiveTo < new Date().toISOString().slice(0, 10) ? (
                      <Badge variant="warning">Expired</Badge>
                    ) : (
                      <Badge variant={rate.isActive ? "secondary" : "outline"}>
                        {rate.isActive ? "Active" : "Inactive"}
                      </Badge>
                    )}
                  </TableCell>
                  {canWrite ? (
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => startEdit(rate)}>
                        Edit
                      </Button>
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>{editingId ? "Edit Tax Rate" : "Add Custom Tax Rate"}</CardTitle>
            <CardDescription>
              Create an effective-dated GST slab (CGST + SGST must equal IGST and Rate %).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="tax-code">Code</Label>
                <Input
                  id="tax-code"
                  required
                  disabled={Boolean(editingId)}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="GST_18_CESS"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-name">Name</Label>
                <Input
                  id="tax-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="GST 18% + 1% Cess"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-type">Tax Type</Label>
                <Select
                  id="tax-type"
                  disabled={Boolean(editingId)}
                  value={taxType}
                  onChange={(e) => {
                    const next = e.target.value as "GST" | "EXEMPT" | "NIL_RATED" | "NON_GST";
                    setTaxType(next);
                    if (next !== "GST") {
                      setRatePercent("0.000");
                      setCgstPercent("0.000");
                      setSgstPercent("0.000");
                      setIgstPercent("0.000");
                    }
                  }}
                >
                  <option value="GST">GST</option>
                  <option value="EXEMPT">EXEMPT</option>
                  <option value="NIL_RATED">NIL_RATED</option>
                  <option value="NON_GST">NON_GST</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-rate">Rate %</Label>
                <Input
                  id="tax-rate"
                  required
                  disabled={Boolean(editingId)}
                  value={ratePercent}
                  onChange={(e) => autoSplitGstRate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-cgst">CGST %</Label>
                <Input
                  id="tax-cgst"
                  required
                  disabled={Boolean(editingId)}
                  value={cgstPercent}
                  onChange={(e) => setCgstPercent(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-sgst">SGST %</Label>
                <Input
                  id="tax-sgst"
                  required
                  disabled={Boolean(editingId)}
                  value={sgstPercent}
                  onChange={(e) => setSgstPercent(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-igst">IGST %</Label>
                <Input
                  id="tax-igst"
                  required
                  disabled={Boolean(editingId)}
                  value={igstPercent}
                  onChange={(e) => setIgstPercent(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-cess">Cess %</Label>
                <Input
                  id="tax-cess"
                  required
                  disabled={Boolean(editingId)}
                  value={cessPercent}
                  onChange={(e) => setCessPercent(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-effective-from">Effective From</Label>
                <Input
                  id="tax-effective-from"
                  type="date"
                  required
                  disabled={Boolean(editingId)}
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="tax-effective-to">Effective To (Optional)</Label>
                <Input
                  id="tax-effective-to"
                  type="date"
                  value={effectiveTo}
                  onChange={(e) => setEffectiveTo(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4 sm:col-span-3">
                <div className="flex items-center gap-6">
                  <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
                    <input
                      type="checkbox"
                      checked={isDefault}
                      onChange={(e) => setIsDefault(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--q-border)]"
                    />
                    Default rate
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
                    {submitting ? "Saving..." : editingId ? "Update Tax Rate" : "Add Tax Rate"}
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
