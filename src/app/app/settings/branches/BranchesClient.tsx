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
import { getIndianStateName, INDIAN_STATE_CODES, validateGstin } from "@/lib/india";

const STATE_OPTIONS = Object.entries(INDIAN_STATE_CODES);

export interface BranchItem {
  id: string;
  companyId: string;
  name: string;
  code: string;
  stateCode: string;
  gstin: string | null;
  city: string | null;
  isDefault: boolean;
  isActive: boolean;
}

export function BranchesClient({
  companies,
  branches,
  canCreate,
  canUpdate,
}: {
  companies: Array<{ id: string; name: string }>;
  branches: BranchItem[];
  canCreate: boolean;
  canUpdate: boolean;
}) {
  const router = useRouter();
  const [companyId, setCompanyId] = useState(companies[0]?.id ?? "");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [stateCode, setStateCode] = useState("27");
  const [gstin, setGstin] = useState("");
  const [city, setCity] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);

  const gstinPreview = gstin.trim() ? validateGstin(gstin, stateCode) : null;
  const companyMap = new Map(companies.map((c) => [c.id, c.name]));

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    if (gstin.trim() && gstinPreview && !gstinPreview.valid) {
      setMessage({ type: "destructive", text: gstinPreview.reason });
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/platform/branches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          name,
          code,
          stateCode,
          gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
          city: city.trim() || null,
          isDefault,
          isActive: true,
        }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: payload.error?.message ?? "Failed to create branch.",
        });
        return;
      }
      setName("");
      setCode("");
      setGstin("");
      setCity("");
      setIsDefault(false);
      setMessage({ type: "success", text: "Branch created." });
      router.refresh();
    } catch {
      setMessage({ type: "destructive", text: "Network error while creating branch." });
    } finally {
      setSubmitting(false);
    }
  }

  async function setBranchDefault(branchId: string) {
    setMessage(null);
    const response = await fetch(`/api/v1/platform/branches/${branchId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isDefault: true }),
    });
    const payload = (await response.json()) as { error?: { message?: string } };
    if (!response.ok) {
      setMessage({
        type: "destructive",
        text: payload.error?.message ?? "Could not update default branch.",
      });
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-6">
      {message ? <Alert variant={message.type}>{message.text}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Registered Branches</CardTitle>
          <CardDescription>
            State-level GST registrations and default Place of Supply origin.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Branch</TableHead>
                <TableHead>Company</TableHead>
                <TableHead>State</TableHead>
                <TableHead>GSTIN</TableHead>
                <TableHead>Status</TableHead>
                {canUpdate ? <TableHead className="text-right">Action</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {branches.map((branch) => (
                <TableRow key={branch.id}>
                  <TableCell>
                    <div className="flex items-center gap-2 font-medium">
                      <span>{branch.name}</span>
                      <span className="text-xs text-[var(--q-ink-subtle)]">({branch.code})</span>
                      {branch.isDefault ? <Badge variant="success">Default</Badge> : null}
                    </div>
                  </TableCell>
                  <TableCell>{companyMap.get(branch.companyId) ?? "—"}</TableCell>
                  <TableCell>
                    {branch.stateCode} — {getIndianStateName(branch.stateCode) ?? "Unknown"}
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {branch.gstin ?? "Unregistered"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={branch.isActive ? "secondary" : "outline"}>
                      {branch.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </TableCell>
                  {canUpdate ? (
                    <TableCell className="text-right">
                      {!branch.isDefault ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setBranchDefault(branch.id)}
                        >
                          Make Default
                        </Button>
                      ) : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle>Add Branch</CardTitle>
            <CardDescription>Register a new state branch or GSTIN.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="branch-company">Company</Label>
                <Select
                  id="branch-company"
                  value={companyId}
                  onChange={(e) => setCompanyId(e.target.value)}
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="branch-state">Indian State / UT</Label>
                <Select
                  id="branch-state"
                  value={stateCode}
                  onChange={(e) => setStateCode(e.target.value)}
                >
                  {STATE_OPTIONS.map(([codeValue, label]) => (
                    <option key={codeValue} value={codeValue}>
                      {codeValue} — {label}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="branch-name">Branch Name</Label>
                <Input
                  id="branch-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Mumbai Branch"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="branch-code">Branch Code</Label>
                <Input
                  id="branch-code"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="MUM"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="branch-gstin">GSTIN (Optional)</Label>
                <Input
                  id="branch-gstin"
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
                <Label htmlFor="branch-city">City (Optional)</Label>
                <Input
                  id="branch-city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Mumbai"
                />
              </div>
              <div className="flex items-center justify-between gap-4 sm:col-span-2">
                <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
                  <input
                    type="checkbox"
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                    className="h-4 w-4 rounded border-[var(--q-border)]"
                  />
                  Set as default branch
                </label>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Adding..." : "Add Branch"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
