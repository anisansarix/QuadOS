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
import { getIndianStateName, INDIAN_STATE_CODES, validateGstin } from "@/lib/india";
import { formatInrNumber } from "@/lib/money";

const STATE_OPTIONS = Object.entries(INDIAN_STATE_CODES);

export interface PartyItem {
  id: string;
  companyId: string;
  partyType: string;
  code: string;
  name: string;
  legalName: string | null;
  gstin: string | null;
  pan: string | null;
  stateCode: string;
  email: string | null;
  phone: string | null;
  creditLimit: string | null;
  paymentTermsDays: number;
  defaultTdsSection: string | null;
  defaultTdsRate: string | null;
  isActive: boolean;
}

export function PartiesClient({
  companyId,
  initialParties,
  canWrite,
}: {
  companyId: string;
  initialParties: PartyItem[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  const [partyType, setPartyType] = useState<"CUSTOMER" | "VENDOR" | "BOTH">("CUSTOMER");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [stateCode, setStateCode] = useState("27");
  const [gstin, setGstin] = useState("");
  const [pan, setPan] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [creditLimit, setCreditLimit] = useState("");
  const [paymentTermsDays, setPaymentTermsDays] = useState("0");
  const [defaultTdsSection, setDefaultTdsSection] = useState("");
  const [defaultTdsRate, setDefaultTdsRate] = useState("");
  const [isActive, setIsActive] = useState(true);

  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  const gstinPreview = gstin.trim() ? validateGstin(gstin, stateCode) : null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return initialParties.filter((p) => {
      if (typeFilter !== "ALL" && p.partyType !== typeFilter) return false;
      if (q) {
        const hay = `${p.code} ${p.name} ${p.gstin ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [initialParties, typeFilter, search]);

  function resetForm() {
    setEditingId(null);
    setPartyType("CUSTOMER");
    setCode("");
    setName("");
    setLegalName("");
    setStateCode("27");
    setGstin("");
    setPan("");
    setEmail("");
    setPhone("");
    setCreditLimit("");
    setPaymentTermsDays("0");
    setDefaultTdsSection("");
    setDefaultTdsRate("");
    setIsActive(true);
  }

  function startEdit(party: PartyItem) {
    setEditingId(party.id);
    setPartyType(party.partyType as "CUSTOMER" | "VENDOR" | "BOTH");
    setCode(party.code);
    setName(party.name);
    setLegalName(party.legalName ?? "");
    setStateCode(party.stateCode);
    setGstin(party.gstin ?? "");
    setPan(party.pan ?? "");
    setEmail(party.email ?? "");
    setPhone(party.phone ?? "");
    setCreditLimit(party.creditLimit ?? "");
    setPaymentTermsDays(String(party.paymentTermsDays));
    setDefaultTdsSection(party.defaultTdsSection ?? "");
    setDefaultTdsRate(party.defaultTdsRate ?? "");
    setIsActive(party.isActive);
    setMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (gstin.trim() && gstinPreview && !gstinPreview.valid) {
      setMessage({ type: "destructive", text: gstinPreview.reason });
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...(editingId ? {} : { companyId, code }),
        partyType,
        name,
        legalName: legalName.trim() || null,
        stateCode,
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
        pan: pan.trim() ? pan.trim().toUpperCase() : null,
        email: email.trim() || null,
        phone: phone.trim() || null,
        creditLimit: creditLimit.trim() || null,
        paymentTermsDays: Number(paymentTermsDays || "0"),
        defaultTdsSection: defaultTdsSection.trim() || null,
        defaultTdsRate: defaultTdsRate.trim() || null,
        isActive,
      };

      const url = editingId ? `/api/v1/masters/parties/${editingId}` : "/api/v1/masters/parties";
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
          text: body.error?.message ?? "Could not save party.",
        });
        return;
      }

      setMessage({
        type: "success",
        text: editingId ? "Party updated." : "Party created.",
      });
      resetForm();
      router.refresh();
    } catch {
      setMessage({ type: "destructive", text: "Network error while saving party." });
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
            <CardTitle>Parties Directory</CardTitle>
            <CardDescription>Customers, vendors, GSTINs, and TDS defaults.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Select
              aria-label="Filter by party type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="w-36"
            >
              <option value="ALL">All Types</option>
              <option value="CUSTOMER">Customer</option>
              <option value="VENDOR">Vendor</option>
              <option value="BOTH">Both</option>
            </Select>
            <Input
              aria-label="Search parties"
              placeholder="Search code, name, GSTIN..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-56"
            />
          </div>
        </CardHeader>
        <CardContent>
          {filtered.length === 0 ? (
            <p className="text-sm text-[var(--q-ink-muted)]">No parties found.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>GSTIN</TableHead>
                  <TableHead>Terms / TDS</TableHead>
                  <TableHead>Status</TableHead>
                  {canWrite ? <TableHead className="text-right">Action</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((party) => (
                  <TableRow key={party.id}>
                    <TableCell className="font-mono text-xs">{party.code}</TableCell>
                    <TableCell>
                      <p className="font-medium text-[var(--q-ink)]">{party.name}</p>
                      {party.creditLimit ? (
                        <p className="text-xs text-[var(--q-ink-subtle)]">
                          Limit ₹{formatInrNumber(party.creditLimit)}
                        </p>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{party.partyType}</Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      {party.stateCode} — {getIndianStateName(party.stateCode) ?? "Unknown"}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {party.gstin ?? "Unregistered"}
                    </TableCell>
                    <TableCell className="text-xs text-[var(--q-ink-muted)]">
                      {party.paymentTermsDays}d
                      {party.defaultTdsSection
                        ? ` • TDS ${party.defaultTdsSection}${party.defaultTdsRate ? ` (${party.defaultTdsRate}%)` : ""}`
                        : ""}
                    </TableCell>
                    <TableCell>
                      <Badge variant={party.isActive ? "success" : "secondary"}>
                        {party.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>
                    {canWrite ? (
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => startEdit(party)}>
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
            <CardTitle>{editingId ? "Edit Party" : "Add Party"}</CardTitle>
            <CardDescription>
              GSTIN is validated against the selected Indian state code.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="party-type">Party Type</Label>
                <Select
                  id="party-type"
                  value={partyType}
                  onChange={(e) => setPartyType(e.target.value as "CUSTOMER" | "VENDOR" | "BOTH")}
                >
                  <option value="CUSTOMER">Customer</option>
                  <option value="VENDOR">Vendor</option>
                  <option value="BOTH">Both</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-code">Party Code</Label>
                <Input
                  id="party-code"
                  required
                  disabled={Boolean(editingId)}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="CUST-001"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-name">Party Name</Label>
                <Input
                  id="party-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Acme Buyers Pvt Ltd"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-state">Indian State / UT</Label>
                <Select
                  id="party-state"
                  value={stateCode}
                  onChange={(e) => setStateCode(e.target.value)}
                >
                  {STATE_OPTIONS.map(([c, label]) => (
                    <option key={c} value={c}>
                      {c} — {label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-gstin">GSTIN (Optional)</Label>
                <Input
                  id="party-gstin"
                  maxLength={15}
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="27ABCDE1234F1Z5"
                />
                {gstinPreview ? (
                  <p
                    className={
                      gstinPreview.valid ? "text-xs text-emerald-700" : "text-xs text-red-600"
                    }
                  >
                    {gstinPreview.valid
                      ? `Valid GSTIN (State ${gstinPreview.stateCode})`
                      : gstinPreview.reason}
                  </p>
                ) : null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-pan">PAN (Optional)</Label>
                <Input
                  id="party-pan"
                  maxLength={10}
                  value={pan}
                  onChange={(e) => setPan(e.target.value.toUpperCase())}
                  placeholder="ABCDE1234F"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-email">Email (Optional)</Label>
                <Input
                  id="party-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-phone">Phone (Optional)</Label>
                <Input id="party-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-terms">Payment Terms (Days)</Label>
                <Input
                  id="party-terms"
                  type="number"
                  min={0}
                  max={365}
                  value={paymentTermsDays}
                  onChange={(e) => setPaymentTermsDays(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-credit-limit">Credit Limit INR (Optional)</Label>
                <Input
                  id="party-credit-limit"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  placeholder="500000.00"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-tds-section">Default TDS Section (Optional)</Label>
                <Input
                  id="party-tds-section"
                  value={defaultTdsSection}
                  onChange={(e) => setDefaultTdsSection(e.target.value.toUpperCase())}
                  placeholder="194C / 194J"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="party-tds-rate">Default TDS Rate % (Optional)</Label>
                <Input
                  id="party-tds-rate"
                  value={defaultTdsRate}
                  onChange={(e) => setDefaultTdsRate(e.target.value)}
                  placeholder="2.00"
                />
              </div>
              <div className="flex items-center justify-between gap-4 sm:col-span-3">
                <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--q-border)]"
                  />
                  Active
                </label>
                <div className="flex gap-2">
                  {editingId ? (
                    <Button type="button" variant="outline" onClick={resetForm}>
                      Cancel
                    </Button>
                  ) : null}
                  <Button type="submit" disabled={submitting}>
                    {submitting ? "Saving..." : editingId ? "Update Party" : "Add Party"}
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
