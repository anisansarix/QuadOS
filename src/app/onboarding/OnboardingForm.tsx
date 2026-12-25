"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { INDIAN_STATE_CODES, validateGstin } from "@/lib/india";

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

const STATE_OPTIONS = Object.entries(INDIAN_STATE_CODES);

export function OnboardingForm() {
  const router = useRouter();
  const [organizationName, setOrganizationName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  const [companyName, setCompanyName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [pan, setPan] = useState("");
  const [fyStartMonth, setFyStartMonth] = useState("4");
  const [roundingMode, setRoundingMode] = useState<"nearest_rupee" | "exact_paise">(
    "nearest_rupee",
  );
  const [inventoryEnabled, setInventoryEnabled] = useState(true);
  const [servicesEnabled, setServicesEnabled] = useState(true);

  const [branchName, setBranchName] = useState("Head Office");
  const [branchCode, setBranchCode] = useState("HO");
  const [stateCode, setStateCode] = useState("27");
  const [gstin, setGstin] = useState("");
  const [city, setCity] = useState("");
  const [pincode, setPincode] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const gstinPreview = gstin.trim() ? validateGstin(gstin, stateCode) : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (gstin.trim() && gstinPreview && !gstinPreview.valid) {
      setError(gstinPreview.reason);
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/v1/platform/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationName,
          slug,
          company: {
            name: companyName || organizationName,
            legalName: legalName || companyName || organizationName,
            pan: pan.trim() ? pan.trim().toUpperCase() : null,
            financialYearStartMonth: Number(fyStartMonth),
            roundingMode,
            moduleFlags: {
              inventory: inventoryEnabled,
              services: servicesEnabled,
            },
          },
          branch: {
            name: branchName,
            code: branchCode,
            stateCode,
            gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
            city: city.trim() || null,
            pincode: pincode.trim() || null,
          },
        }),
      });

      const payload = (await response.json()) as {
        error?: { message?: string };
      };

      if (!response.ok) {
        setError(payload.error?.message ?? "Failed to create workspace.");
        return;
      }

      router.push("/app");
      router.refresh();
    } catch {
      setError("Network error while creating workspace.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>1. Organization</CardTitle>
          <CardDescription>Tenant workspace boundary for your business group.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="onb-org-name">Organization Name</Label>
            <Input
              id="onb-org-name"
              required
              value={organizationName}
              onChange={(e) => {
                const value = e.target.value;
                setOrganizationName(value);
                if (!slugEdited) {
                  setSlug(toSlug(value));
                }
              }}
              placeholder="Acme Distribution Group"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="onb-org-slug">Workspace Slug</Label>
            <Input
              id="onb-org-slug"
              required
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(toSlug(e.target.value));
              }}
              placeholder="acme-distribution"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>2. Primary Company &amp; Modules</CardTitle>
          <CardDescription>Legal entity configuration and active business modules.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="onb-company-name">Company Name</Label>
              <Input
                id="onb-company-name"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Acme Trading"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="onb-legal-name">Legal Name</Label>
              <Input
                id="onb-legal-name"
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Acme Trading Pvt Ltd"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="onb-pan">PAN (Optional)</Label>
              <Input
                id="onb-pan"
                maxLength={10}
                value={pan}
                onChange={(e) => setPan(e.target.value.toUpperCase())}
                placeholder="ABCDE1234F"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="onb-fy-month">Financial Year Start Month</Label>
              <Select
                id="onb-fy-month"
                value={fyStartMonth}
                onChange={(e) => setFyStartMonth(e.target.value)}
              >
                <option value="4">April (Indian FY)</option>
                <option value="1">January</option>
              </Select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="onb-rounding">Invoice Grand-Total Rounding</Label>
              <Select
                id="onb-rounding"
                value={roundingMode}
                onChange={(e) => setRoundingMode(e.target.value as "nearest_rupee" | "exact_paise")}
              >
                <option value="nearest_rupee">Nearest Rupee (default)</option>
                <option value="exact_paise">Exact Paise (2 decimals)</option>
              </Select>
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:gap-6">
            <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
              <input
                type="checkbox"
                checked={inventoryEnabled}
                onChange={(e) => setInventoryEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--q-border)]"
              />
              Inventory &amp; Warehouses (Trading / Wholesale)
            </label>
            <label className="flex items-center gap-2 text-sm text-[var(--q-ink)]">
              <input
                type="checkbox"
                checked={servicesEnabled}
                onChange={(e) => setServicesEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-[var(--q-border)]"
              />
              Services &amp; Agencies
            </label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>3. Primary Branch &amp; GSTIN</CardTitle>
          <CardDescription>
            State registration used for GST Place of Supply and invoice numbering.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="onb-branch-name">Branch Name</Label>
            <Input
              id="onb-branch-name"
              required
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="onb-branch-code">Branch Code</Label>
            <Input
              id="onb-branch-code"
              required
              value={branchCode}
              onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="onb-state-code">Indian State / UT</Label>
            <Select
              id="onb-state-code"
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
            >
              {STATE_OPTIONS.map(([code, label]) => (
                <option key={code} value={code}>
                  {code} — {label}
                </option>
              ))}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="onb-gstin">GSTIN (Optional)</Label>
            <Input
              id="onb-gstin"
              maxLength={15}
              value={gstin}
              onChange={(e) => setGstin(e.target.value.toUpperCase())}
              placeholder="27ABCDE1234F1Z5"
            />
            {gstinPreview ? (
              <p
                className={gstinPreview.valid ? "text-xs text-emerald-700" : "text-xs text-red-600"}
              >
                {gstinPreview.valid
                  ? `Valid GSTIN (State ${gstinPreview.stateCode}, PAN ${gstinPreview.pan})`
                  : gstinPreview.reason}
              </p>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="onb-city">City (Optional)</Label>
            <Input
              id="onb-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Mumbai"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="onb-pincode">Pincode (Optional)</Label>
            <Input
              id="onb-pincode"
              maxLength={6}
              value={pincode}
              onChange={(e) => setPincode(e.target.value)}
              placeholder="400001"
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" size="lg" disabled={submitting}>
          {submitting ? "Creating workspace..." : "Create Workspace"}
        </Button>
      </div>
    </form>
  );
}
