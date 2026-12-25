"use client";

import { useRouter } from "next/navigation";
import { useState, type ChangeEvent, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CompanyPdfSettings } from "@/lib/pdf-settings";

const MAX_LOGO_BYTES = 150 * 1024;

export function PdfSettingsClient({
  companyId,
  companyName,
  initialSettings,
  canUpdate,
}: {
  companyId: string;
  companyName: string;
  initialSettings: CompanyPdfSettings;
  canUpdate: boolean;
}) {
  const router = useRouter();
  const [accentColor, setAccentColor] = useState(initialSettings.accentColor);
  const [headerTitle, setHeaderTitle] = useState(initialSettings.headerTitle);
  const [tagline, setTagline] = useState(initialSettings.tagline ?? "");
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(
    initialSettings.logoDataUrl ?? null,
  );
  const [showHsnSummary, setShowHsnSummary] = useState(initialSettings.showHsnSummary);
  const [showBankDetails, setShowBankDetails] = useState(initialSettings.showBankDetails);
  const [showUpiQr, setShowUpiQr] = useState(initialSettings.showUpiQr);
  const [showSignatureBlock, setShowSignatureBlock] = useState(initialSettings.showSignatureBlock);
  const [showNotesAndTerms, setShowNotesAndTerms] = useState(initialSettings.showNotesAndTerms);
  const [bankName, setBankName] = useState(initialSettings.bankDetails?.bankName ?? "");
  const [accountHolderName, setAccountHolderName] = useState(
    initialSettings.bankDetails?.accountHolderName ?? "",
  );
  const [accountNumber, setAccountNumber] = useState(
    initialSettings.bankDetails?.accountNumber ?? "",
  );
  const [ifscCode, setIfscCode] = useState(initialSettings.bankDetails?.ifscCode ?? "");
  const [branchName, setBranchName] = useState(initialSettings.bankDetails?.branchName ?? "");
  const [upiId, setUpiId] = useState(initialSettings.upiId ?? "");
  const [authorizedSignatoryLabel, setAuthorizedSignatoryLabel] = useState(
    initialSettings.authorizedSignatoryLabel,
  );
  const [footerNote, setFooterNote] = useState(initialSettings.footerNote ?? "");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function handleLogoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);

    if (!["image/png", "image/jpeg", "image/jpg"].includes(file.type)) {
      setError("Logo must be a PNG or JPEG image.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError("Logo file must be 150 KB or smaller.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setLogoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canUpdate) return;
    setSaving(true);
    setError(null);
    setSuccess(null);

    const payload = {
      accentColor: accentColor.trim(),
      headerTitle: headerTitle.trim(),
      tagline: tagline.trim() || null,
      logoDataUrl: logoDataUrl || null,
      showHsnSummary,
      showBankDetails,
      showUpiQr,
      showSignatureBlock,
      showNotesAndTerms,
      bankDetails: {
        bankName: bankName.trim() || null,
        accountHolderName: accountHolderName.trim() || null,
        accountNumber: accountNumber.trim() || null,
        ifscCode: ifscCode.trim().toUpperCase() || null,
        branchName: branchName.trim() || null,
      },
      upiId: upiId.trim() || null,
      authorizedSignatoryLabel: authorizedSignatoryLabel.trim(),
      footerNote: footerNote.trim() || null,
    };

    try {
      const res = await fetch(`/api/v1/platform/companies/${companyId}/pdf-settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to update PDF template settings.");
        return;
      }
      setSuccess("Invoice PDF template settings saved.");
      router.refresh();
    } catch {
      setError("Network error while saving PDF settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <form onSubmit={handleSubmit} className="space-y-6 lg:col-span-2">
        {error ? <Alert variant="destructive">{error}</Alert> : null}
        {success ? <Alert variant="success">{success}</Alert> : null}

        <Card>
          <CardHeader>
            <CardTitle>Branding &amp; Header</CardTitle>
            <CardDescription>
              Configure accent color, document title, tagline, and optional embedded logo (no remote
              image URLs).
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pdf-accent-color">Accent Color</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick accent color"
                  value={/^#[0-9A-Fa-f]{6}$/.test(accentColor) ? accentColor : "#0F172A"}
                  disabled={!canUpdate}
                  onChange={(e) => setAccentColor(e.target.value.toUpperCase())}
                  className="h-9 w-12 cursor-pointer rounded border border-[var(--q-border)] bg-white p-0.5"
                />
                <Input
                  id="pdf-accent-color"
                  value={accentColor}
                  disabled={!canUpdate}
                  onChange={(e) => setAccentColor(e.target.value)}
                  placeholder="#0F172A"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pdf-header-title">Header Title</Label>
              <Input
                id="pdf-header-title"
                value={headerTitle}
                disabled={!canUpdate}
                onChange={(e) => setHeaderTitle(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pdf-tagline">Tagline (optional)</Label>
              <Input
                id="pdf-tagline"
                value={tagline}
                disabled={!canUpdate}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="Authorized Distributor • Pan-India Logistics"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="pdf-logo">Company Logo (PNG/JPEG, max 150 KB)</Label>
              <div className="flex flex-wrap items-center gap-3">
                <Input
                  id="pdf-logo"
                  type="file"
                  accept="image/png,image/jpeg"
                  disabled={!canUpdate}
                  onChange={handleLogoChange}
                  className="max-w-xs"
                />
                {logoDataUrl ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!canUpdate}
                    onClick={() => setLogoDataUrl(null)}
                  >
                    Remove Logo
                  </Button>
                ) : null}
              </div>
              {logoDataUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={logoDataUrl}
                  alt="Company logo preview"
                  className="mt-2 h-14 w-auto rounded border border-[var(--q-border)] bg-white object-contain p-1"
                />
              ) : null}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Section Visibility</CardTitle>
            <CardDescription>Toggle which blocks appear on generated PDFs.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {[
              {
                id: "toggle-hsn",
                label: "Show HSN/SAC Summary",
                checked: showHsnSummary,
                set: setShowHsnSummary,
              },
              {
                id: "toggle-bank",
                label: "Show Bank Details",
                checked: showBankDetails,
                set: setShowBankDetails,
              },
              {
                id: "toggle-upi",
                label: "Show UPI QR Code (Posted & Unpaid)",
                checked: showUpiQr,
                set: setShowUpiQr,
              },
              {
                id: "toggle-signature",
                label: "Show Signature Block",
                checked: showSignatureBlock,
                set: setShowSignatureBlock,
              },
              {
                id: "toggle-notes",
                label: "Show Notes & Terms",
                checked: showNotesAndTerms,
                set: setShowNotesAndTerms,
              },
            ].map((item) => (
              <label
                key={item.id}
                htmlFor={item.id}
                className="flex cursor-pointer items-center gap-2 rounded-md border border-[var(--q-border)] px-3 py-2 text-sm"
              >
                <input
                  id={item.id}
                  type="checkbox"
                  checked={item.checked}
                  disabled={!canUpdate}
                  onChange={(e) => item.set(e.target.checked)}
                />
                <span>{item.label}</span>
              </label>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Bank Details &amp; UPI</CardTitle>
            <CardDescription>Printed on invoices for NEFT/RTGS/UPI settlement.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pdf-bank-name">Bank Name</Label>
              <Input
                id="pdf-bank-name"
                value={bankName}
                disabled={!canUpdate}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="HDFC Bank"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pdf-account-holder">Account Holder Name</Label>
              <Input
                id="pdf-account-holder"
                value={accountHolderName}
                disabled={!canUpdate}
                onChange={(e) => setAccountHolderName(e.target.value)}
                placeholder={companyName}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pdf-account-number">Account Number</Label>
              <Input
                id="pdf-account-number"
                value={accountNumber}
                disabled={!canUpdate}
                onChange={(e) => setAccountNumber(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pdf-ifsc">IFSC Code</Label>
              <Input
                id="pdf-ifsc"
                value={ifscCode}
                disabled={!canUpdate}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                placeholder="HDFC0001234"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pdf-bank-branch">Branch Name</Label>
              <Input
                id="pdf-bank-branch"
                value={branchName}
                disabled={!canUpdate}
                onChange={(e) => setBranchName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pdf-upi-id">UPI ID (VPA)</Label>
              <Input
                id="pdf-upi-id"
                value={upiId}
                disabled={!canUpdate}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="business@okhdfcbank"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Signatory &amp; Footer</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pdf-signatory">Authorized Signatory Label</Label>
              <Input
                id="pdf-signatory"
                value={authorizedSignatoryLabel}
                disabled={!canUpdate}
                onChange={(e) => setAuthorizedSignatoryLabel(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pdf-footer">Footer Note</Label>
              <Input
                id="pdf-footer"
                value={footerNote}
                disabled={!canUpdate}
                onChange={(e) => setFooterNote(e.target.value)}
              />
            </div>
          </CardContent>
        </Card>

        {canUpdate ? (
          <div className="flex justify-end">
            <Button type="submit" disabled={saving || !canUpdate}>
              {saving ? "Saving…" : "Save PDF Settings"}
            </Button>
          </div>
        ) : null}
      </form>

      <div className="space-y-3">
        <Card className="sticky top-6 overflow-hidden">
          <div
            className="h-2 w-full"
            style={{
              backgroundColor: /^#[0-9A-Fa-f]{6}$/.test(accentColor) ? accentColor : "#0F172A",
            }}
          />
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1">
                {logoDataUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img src={logoDataUrl} alt="Preview logo" className="h-8 w-auto object-contain" />
                ) : null}
                <p className="text-sm font-semibold text-[var(--q-ink)]">{companyName}</p>
                {tagline ? (
                  <p className="text-[11px] text-[var(--q-ink-subtle)]">{tagline}</p>
                ) : null}
              </div>
              <span
                className="text-xs font-bold tracking-wide uppercase"
                style={{
                  color: /^#[0-9A-Fa-f]{6}$/.test(accentColor) ? accentColor : "#0F172A",
                }}
              >
                {headerTitle || "TAX INVOICE"}
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-[11px] text-[var(--q-ink-muted)]">
            <div className="rounded border border-[var(--q-border)] p-2">
              <div className="flex justify-between font-medium text-[var(--q-ink)]">
                <span>Item Description</span>
                <span>Amount</span>
              </div>
              <div className="mt-1 flex justify-between">
                <span>Consulting Services</span>
                <span>₹1,18,000.00</span>
              </div>
            </div>

            {showHsnSummary ? (
              <div className="rounded bg-[var(--q-canvas)] p-2 text-[10px]">
                HSN/SAC Summary Table: Enabled
              </div>
            ) : null}

            {showBankDetails && (bankName || accountNumber || ifscCode) ? (
              <div className="space-y-0.5 rounded border border-[var(--q-border)] p-2">
                <p className="font-medium text-[var(--q-ink)]">Bank Details</p>
                {bankName ? <p>{bankName}</p> : null}
                {accountNumber ? <p>A/C: {accountNumber}</p> : null}
                {ifscCode ? <p>IFSC: {ifscCode}</p> : null}
              </div>
            ) : null}

            {showUpiQr ? (
              <div className="rounded border border-dashed border-[var(--q-border)] p-2 text-center text-[10px]">
                UPI QR: {upiId ? upiId : "Configure UPI ID to render QR"}
              </div>
            ) : null}

            {showSignatureBlock ? (
              <div className="pt-4 text-right text-[10px] font-medium text-[var(--q-ink-muted)]">
                {authorizedSignatoryLabel || "Authorized Signatory"}
              </div>
            ) : null}

            {footerNote ? (
              <p className="border-t border-[var(--q-border)] pt-2 text-center text-[10px] text-[var(--q-ink-subtle)]">
                {footerNote}
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
