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

export interface CompanyRow {
  id: string;
  name: string;
  legalName: string;
  pan: string | null;
  financialYearStartMonth: number;
  roundingMode: string;
  moduleFlags: { inventory: boolean; services: boolean };
}

function CompanyEditorCard({ company, canUpdate }: { company: CompanyRow; canUpdate: boolean }) {
  const router = useRouter();
  const [name, setName] = useState(company.name);
  const [legalName, setLegalName] = useState(company.legalName);
  const [pan, setPan] = useState(company.pan ?? "");
  const [fyStartMonth, setFyStartMonth] = useState(String(company.financialYearStartMonth));
  const [roundingMode, setRoundingMode] = useState<"nearest_rupee" | "exact_paise">(
    company.roundingMode === "exact_paise" ? "exact_paise" : "nearest_rupee",
  );
  const [inventory, setInventory] = useState(Boolean(company.moduleFlags?.inventory));
  const [services, setServices] = useState(Boolean(company.moduleFlags?.services));
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );
  const [saving, setSaving] = useState(false);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setSaving(true);
    try {
      const response = await fetch(`/api/v1/platform/companies/${company.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          legalName,
          pan: pan.trim() ? pan.trim().toUpperCase() : null,
          financialYearStartMonth: Number(fyStartMonth),
          roundingMode,
          moduleFlags: { inventory, services },
        }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: payload.error?.message ?? "Failed to update company settings.",
        });
        return;
      }
      setMessage({ type: "success", text: "Company settings saved." });
      router.refresh();
    } catch {
      setMessage({ type: "destructive", text: "Network error while saving settings." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0">
        <div>
          <CardTitle>{company.name}</CardTitle>
          <CardDescription>{company.legalName}</CardDescription>
        </div>
        <div className="flex gap-1.5">
          {company.moduleFlags?.inventory ? <Badge variant="success">Inventory</Badge> : null}
          {company.moduleFlags?.services ? <Badge variant="default">Services</Badge> : null}
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-4">
          {message ? <Alert variant={message.type}>{message.text}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`company-name-${company.id}`}>Company Name</Label>
              <Input
                id={`company-name-${company.id}`}
                required
                disabled={!canUpdate}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`company-legal-${company.id}`}>Legal Name</Label>
              <Input
                id={`company-legal-${company.id}`}
                required
                disabled={!canUpdate}
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`company-pan-${company.id}`}>PAN</Label>
              <Input
                id={`company-pan-${company.id}`}
                maxLength={10}
                disabled={!canUpdate}
                value={pan}
                onChange={(e) => setPan(e.target.value.toUpperCase())}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`company-fy-${company.id}`}>FY Start Month</Label>
              <Select
                id={`company-fy-${company.id}`}
                disabled={!canUpdate}
                value={fyStartMonth}
                onChange={(e) => setFyStartMonth(e.target.value)}
              >
                <option value="4">April (Indian FY)</option>
                <option value="1">January</option>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`company-rounding-${company.id}`}>Rounding Mode</Label>
              <Select
                id={`company-rounding-${company.id}`}
                disabled={!canUpdate}
                value={roundingMode}
                onChange={(e) => setRoundingMode(e.target.value as "nearest_rupee" | "exact_paise")}
              >
                <option value="nearest_rupee">Nearest Rupee</option>
                <option value="exact_paise">Exact Paise</option>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:gap-6">
            <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
              <input
                type="checkbox"
                disabled={!canUpdate}
                checked={inventory}
                onChange={(e) => setInventory(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--q-border)]"
              />
              Inventory &amp; Warehouses
            </label>
            <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
              <input
                type="checkbox"
                disabled={!canUpdate}
                checked={services}
                onChange={(e) => setServices(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--q-border)]"
              />
              Services &amp; Agencies
            </label>
          </div>

          {canUpdate ? (
            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save Company Settings"}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-[var(--q-ink-subtle)]">
              Read-only access. Contact an Owner or Admin to modify company settings.
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

export function CompanySettingsClient({
  companies,
  canCreate,
  canUpdate,
}: {
  companies: CompanyRow[];
  canCreate: boolean;
  canUpdate: boolean;
}) {
  const router = useRouter();
  const [newName, setNewName] = useState("");
  const [newLegalName, setNewLegalName] = useState("");
  const [newPan, setNewPan] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function handleCreateCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const response = await fetch("/api/v1/platform/companies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName,
          legalName: newLegalName || newName,
          pan: newPan.trim() ? newPan.trim().toUpperCase() : null,
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setCreateError(payload.error?.message ?? "Could not create company.");
        return;
      }
      setNewName("");
      setNewLegalName("");
      setNewPan("");
      router.refresh();
    } catch {
      setCreateError("Network error while creating company.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-6">
      {companies.map((company) => (
        <CompanyEditorCard key={company.id} company={company} canUpdate={canUpdate} />
      ))}

      {canCreate ? (
        <Card>
          <CardHeader>
            <CardTitle>Add Another Company</CardTitle>
            <CardDescription>
              Create an additional legal entity (separate PAN) inside this organization.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateCompany} className="grid gap-4 sm:grid-cols-3">
              {createError ? (
                <div className="sm:col-span-3">
                  <Alert variant="destructive">{createError}</Alert>
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="new-company-name">Company Name</Label>
                <Input
                  id="new-company-name"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-company-legal">Legal Name</Label>
                <Input
                  id="new-company-legal"
                  value={newLegalName}
                  onChange={(e) => setNewLegalName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-company-pan">PAN (Optional)</Label>
                <Input
                  id="new-company-pan"
                  maxLength={10}
                  value={newPan}
                  onChange={(e) => setNewPan(e.target.value.toUpperCase())}
                />
              </div>
              <div className="flex justify-end sm:col-span-3">
                <Button type="submit" disabled={creating}>
                  {creating ? "Adding..." : "Add Company"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
