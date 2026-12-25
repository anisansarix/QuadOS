"use client";

import { Download, ShieldCheck, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import type { ComplianceDocumentType, TransportMode, VehicleType } from "@/lib/gst-compliance";
import { useIdempotencyKey } from "@/lib/idempotency-client";

export interface SerializedComplianceStatus {
  einvoice: {
    id: string;
    status: string;
    irn: string | null;
    ackNumber: string | null;
    ackDate: string | null;
    irpProvider: string;
    cancelReasonCode: string | null;
    cancelRemarks: string | null;
    cancelledAt: string | null;
  } | null;
  ewayBill: {
    id: string;
    status: string;
    ewayBillNumber: string | null;
    ewayBillDate: string | null;
    validUntil: string | null;
    transportMode: string;
    distanceKm: number;
    transporterId: string | null;
    transporterName: string | null;
    transportDocNumber: string | null;
    transportDocDate: string | null;
    vehicleNumber: string | null;
    vehicleType: string;
    cancelReasonCode: string | null;
    cancelRemarks: string | null;
    cancelledAt: string | null;
  } | null;
  readiness: {
    eligible: boolean;
    issues: string[];
  };
  reportingWindow?: {
    severity: "ok" | "warning" | "overdue";
    daysOld: number;
    limitDays: number;
    message: string | null;
  };
  ewayBillAdvisory: {
    isThresholdExceeded: boolean;
    hasGoods: boolean;
    thresholdAmount: string;
  };
  gspProvider: {
    providerName: string;
    isLiveConfigured: boolean;
  };
  disclaimer: string;
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DocumentCompliancePanel({
  documentType,
  documentId,
  initialStatus,
  canPost,
}: {
  documentType: ComplianceDocumentType;
  documentId: string;
  initialStatus: SerializedComplianceStatus;
  canPost: boolean;
}) {
  const router = useRouter();
  const einvoiceIdemKey = useIdempotencyKey();
  const [status, setStatus] = useState<SerializedComplianceStatus>(initialStatus);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // IRN record form state
  const [irn, setIrn] = useState(initialStatus.einvoice?.irn ?? "");
  const [ackNumber, setAckNumber] = useState(initialStatus.einvoice?.ackNumber ?? "");
  const [ackDate, setAckDate] = useState(() => {
    if (initialStatus.einvoice?.ackDate) {
      return toDatetimeLocalValue(initialStatus.einvoice.ackDate);
    }
    return toDatetimeLocalValue(new Date().toISOString());
  });
  const [signedQrCode, setSignedQrCode] = useState("");
  const [irnCancelReason, setIrnCancelReason] = useState("1");
  const [irnCancelRemarks, setIrnCancelRemarks] = useState("");

  // E-Way Bill form state
  const [transportMode, setTransportMode] = useState<TransportMode>(
    (initialStatus.ewayBill?.transportMode as TransportMode) || "ROAD",
  );
  const [distanceKm, setDistanceKm] = useState(String(initialStatus.ewayBill?.distanceKm ?? 0));
  const [transporterId, setTransporterId] = useState(initialStatus.ewayBill?.transporterId ?? "");
  const [transporterName, setTransporterName] = useState(
    initialStatus.ewayBill?.transporterName ?? "",
  );
  const [transportDocNumber, setTransportDocNumber] = useState(
    initialStatus.ewayBill?.transportDocNumber ?? "",
  );
  const [transportDocDate, setTransportDocDate] = useState(
    initialStatus.ewayBill?.transportDocDate ?? "",
  );
  const [vehicleNumber, setVehicleNumber] = useState(initialStatus.ewayBill?.vehicleNumber ?? "");
  const [vehicleType, setVehicleType] = useState<VehicleType>(
    (initialStatus.ewayBill?.vehicleType as VehicleType) || "REGULAR",
  );
  const [ewayBillNumber, setEwayBillNumber] = useState(
    initialStatus.ewayBill?.ewayBillNumber ?? "",
  );
  const [ewayBillDate, setEwayBillDate] = useState(
    toDatetimeLocalValue(initialStatus.ewayBill?.ewayBillDate),
  );
  const [validUntil, setValidUntil] = useState(
    toDatetimeLocalValue(initialStatus.ewayBill?.validUntil),
  );
  const [ewbCancelReason, setEwbCancelReason] = useState("1");
  const [ewbCancelRemarks, setEwbCancelRemarks] = useState("");

  async function refreshStatus() {
    const res = await fetch(`/api/v1/compliance/documents/${documentType}/${documentId}`, {
      cache: "no-store",
    });
    if (res.ok) {
      const json = (await res.json()) as { data?: SerializedComplianceStatus };
      if (json.data) {
        setStatus(json.data);
      }
    }
    router.refresh();
  }

  async function handleRecordEinvoice(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const isoAckDate = ackDate ? new Date(ackDate).toISOString() : new Date().toISOString();
      const body = {
        documentType,
        documentId,
        irn: irn.trim(),
        ackNumber: ackNumber.trim(),
        ackDate: isoAckDate,
        signedQrCode: signedQrCode.trim(),
      };
      const idempotencyKey = einvoiceIdemKey.getKey(
        JSON.stringify({ action: "einvoice_record", body }),
      );
      const res = await fetch("/api/v1/compliance/einvoice/record", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to record E-Invoice acknowledgement.");
        return;
      }
      einvoiceIdemKey.reset();
      setSuccess("Official IRP E-Invoice acknowledgement recorded. PDFs now include the IRN QR.");
      await refreshStatus();
    } catch {
      setError("Network error while recording E-Invoice acknowledgement.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelEinvoice() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/v1/compliance/einvoice/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType,
          documentId,
          cancelReasonCode: irnCancelReason,
          cancelRemarks: irnCancelRemarks.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to cancel IRN record.");
        return;
      }
      setSuccess("E-Invoice IRN record marked as CANCELLED.");
      await refreshStatus();
    } catch {
      setError("Network error while cancelling IRN record.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveEwayBill(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/v1/compliance/eway-bill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType,
          documentId,
          transportMode,
          distanceKm: Number(distanceKm || 0),
          transporterId: transporterId.trim() || null,
          transporterName: transporterName.trim() || null,
          transportDocNumber: transportDocNumber.trim() || null,
          transportDocDate: transportDocDate || null,
          vehicleNumber: vehicleNumber.trim() || null,
          vehicleType,
          ewayBillNumber: ewayBillNumber.trim() || null,
          ewayBillDate: ewayBillDate ? new Date(ewayBillDate).toISOString() : null,
          validUntil: validUntil ? new Date(validUntil).toISOString() : null,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to save E-Way Bill details.");
        return;
      }
      setSuccess(
        ewayBillNumber.trim()
          ? "E-Way Bill number and transport details saved. PDFs now display the EWB metadata."
          : "E-Way Bill transport draft saved.",
      );
      await refreshStatus();
    } catch {
      setError("Network error while saving E-Way Bill details.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelEwayBill() {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch("/api/v1/compliance/eway-bill/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentType,
          documentId,
          cancelReasonCode: ewbCancelReason,
          cancelRemarks: ewbCancelRemarks.trim() || null,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to cancel E-Way Bill.");
        return;
      }
      setSuccess("E-Way Bill marked as CANCELLED.");
      await refreshStatus();
    } catch {
      setError("Network error while cancelling E-Way Bill.");
    } finally {
      setBusy(false);
    }
  }

  const einvoiceStatus = status.einvoice?.status ?? "NOT_GENERATED";
  const ewbStatus = status.ewayBill?.status ?? "NOT_CREATED";

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--q-ink-muted)]" aria-hidden="true" />
            <CardTitle>E-Invoice &amp; E-Way Bill Compliance</CardTitle>
          </div>
          <Badge variant={status.gspProvider.isLiveConfigured ? "success" : "outline"}>
            {status.gspProvider.isLiveConfigured
              ? `Live GSP: ${status.gspProvider.providerName}`
              : "Live GSP/ASP API: Not Configured (Manual NIC Portal Mode)"}
          </Badge>
        </div>
        <CardDescription>{status.disclaimer}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-6">
        {error ? <Alert variant="destructive">{error}</Alert> : null}
        {success ? <Alert variant="success">{success}</Alert> : null}

        {/* E-Invoice Section */}
        <section className="space-y-4 rounded-lg border border-[var(--q-border)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--q-ink)]">
                GST E-Invoice (NIC Schema v1.1)
              </h3>
              <Badge
                variant={
                  einvoiceStatus === "GENERATED"
                    ? "success"
                    : einvoiceStatus === "CANCELLED"
                      ? "destructive"
                      : "outline"
                }
              >
                {einvoiceStatus}
              </Badge>
            </div>
            {status.readiness.eligible ? (
              <Button asChild variant="outline" size="sm">
                <a
                  href={`/api/v1/compliance/einvoice/export?documentType=${documentType}&documentId=${documentId}`}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download NIC v1.1 JSON
                </a>
              </Button>
            ) : null}
          </div>

          {status.reportingWindow && status.reportingWindow.severity !== "ok" ? (
            <Alert
              variant={status.reportingWindow.severity === "overdue" ? "destructive" : "warning"}
            >
              <p className="font-medium">
                {status.reportingWindow.severity === "overdue"
                  ? "30-Day E-Invoice Reporting Window Exceeded"
                  : "Approaching 30-Day E-Invoice Reporting Limit"}
              </p>
              <p className="mt-1 text-xs">{status.reportingWindow.message}</p>
            </Alert>
          ) : null}

          {!status.readiness.eligible ? (
            <Alert variant="warning">
              <p className="font-medium">Not ready for NIC v1.1 B2B E-Invoice export:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
                {status.readiness.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </Alert>
          ) : null}

          {einvoiceStatus === "GENERATED" && status.einvoice ? (
            <div className="space-y-3 rounded-md bg-[var(--q-canvas)] p-3 text-xs">
              <p className="font-mono break-all text-[var(--q-ink)]">
                <span className="font-semibold">IRN:</span> {status.einvoice.irn}
              </p>
              <p className="text-[var(--q-ink-muted)]">
                <span className="font-semibold">Ack No.:</span> {status.einvoice.ackNumber} •{" "}
                <span className="font-semibold">Ack Date:</span>{" "}
                {status.einvoice.ackDate
                  ? new Date(status.einvoice.ackDate).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })
                  : "—"}
              </p>
              {canPost ? (
                <div className="flex flex-wrap items-end gap-2 border-t border-[var(--q-border)] pt-3">
                  <div className="space-y-1">
                    <Label htmlFor="irn-cancel-reason" className="text-xs">
                      Cancel Reason
                    </Label>
                    <Select
                      id="irn-cancel-reason"
                      value={irnCancelReason}
                      onChange={(e) => setIrnCancelReason(e.target.value)}
                    >
                      <option value="1">1 — Duplicate</option>
                      <option value="2">2 — Data Entry Mistake</option>
                      <option value="3">3 — Order Cancelled</option>
                      <option value="4">4 — Others</option>
                    </Select>
                  </div>
                  <div className="min-w-[180px] flex-1 space-y-1">
                    <Label htmlFor="irn-cancel-remarks" className="text-xs">
                      Remarks
                    </Label>
                    <Input
                      id="irn-cancel-remarks"
                      value={irnCancelRemarks}
                      onChange={(e) => setIrnCancelRemarks(e.target.value)}
                      placeholder="Optional portal reference"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={handleCancelEinvoice}
                  >
                    Cancel IRN Record
                  </Button>
                </div>
              ) : null}
            </div>
          ) : canPost ? (
            <form onSubmit={handleRecordEinvoice} className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="einvoice-irn">IRN (64-character hex)</Label>
                <Input
                  id="einvoice-irn"
                  value={irn}
                  onChange={(e) => setIrn(e.target.value)}
                  placeholder="64-character SHA-256 hex IRN from IRP"
                  className="font-mono text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="einvoice-ack-no">Ack Number</Label>
                <Input
                  id="einvoice-ack-no"
                  value={ackNumber}
                  onChange={(e) => setAckNumber(e.target.value)}
                  placeholder="e.g. 122310004567890"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="einvoice-ack-date">Ack Date &amp; Time</Label>
                <Input
                  id="einvoice-ack-date"
                  type="datetime-local"
                  value={ackDate}
                  onChange={(e) => setAckDate(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label htmlFor="einvoice-qr">Signed QR Code Payload (from IRP)</Label>
                <Input
                  id="einvoice-qr"
                  value={signedQrCode}
                  onChange={(e) => setSignedQrCode(e.target.value)}
                  placeholder="Paste the exact signed QR payload string returned by NIC/IRP"
                  required
                />
              </div>
              <div className="flex justify-end sm:col-span-2">
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? "Recording…" : "Record Official IRP Acknowledgement"}
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-xs text-[var(--q-ink-subtle)]">
              You need `sales:post` permission to record or cancel IRP acknowledgements.
            </p>
          )}
        </section>

        {/* E-Way Bill Section */}
        <section className="space-y-4 rounded-lg border border-[var(--q-border)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-[var(--q-ink-muted)]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[var(--q-ink)]">E-Way Bill</h3>
              <Badge
                variant={
                  ewbStatus === "GENERATED"
                    ? "success"
                    : ewbStatus === "CANCELLED"
                      ? "destructive"
                      : "outline"
                }
              >
                {ewbStatus}
              </Badge>
            </div>
            {status.ewayBill ? (
              <Button asChild variant="outline" size="sm">
                <a
                  href={`/api/v1/compliance/eway-bill/export?documentType=${documentType}&documentId=${documentId}`}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download NIC EWB JSON
                </a>
              </Button>
            ) : null}
          </div>

          <Alert variant={status.ewayBillAdvisory.isThresholdExceeded ? "warning" : "default"}>
            {status.ewayBillAdvisory.isThresholdExceeded
              ? `Consignment contains GOODS and meets/exceeds the general ₹${status.ewayBillAdvisory.thresholdAmount} E-Way Bill threshold. Verify applicability with your CA.`
              : status.ewayBillAdvisory.hasGoods
                ? `Consignment contains GOODS below the general ₹${status.ewayBillAdvisory.thresholdAmount} interstate threshold. Check state-specific rules if intrastate.`
                : "Pure SERVICE document: E-Way Bill is generally not required for services."}
          </Alert>

          {ewbStatus === "GENERATED" && status.ewayBill?.ewayBillNumber ? (
            <div className="space-y-3 rounded-md bg-[var(--q-canvas)] p-3 text-xs">
              <p className="font-mono text-[var(--q-ink)]">
                <span className="font-semibold">E-Way Bill #:</span>{" "}
                {status.ewayBill.ewayBillNumber}
                {status.ewayBill.vehicleNumber
                  ? ` • Vehicle: ${status.ewayBill.vehicleNumber}`
                  : ""}
                {` • Mode: ${status.ewayBill.transportMode} • Distance: ${status.ewayBill.distanceKm} km`}
              </p>
              {canPost ? (
                <div className="flex flex-wrap items-end gap-2 border-t border-[var(--q-border)] pt-3">
                  <div className="space-y-1">
                    <Label htmlFor="ewb-cancel-reason" className="text-xs">
                      Cancel Reason
                    </Label>
                    <Select
                      id="ewb-cancel-reason"
                      value={ewbCancelReason}
                      onChange={(e) => setEwbCancelReason(e.target.value)}
                    >
                      <option value="1">1 — Duplicate</option>
                      <option value="2">2 — Order Cancelled</option>
                      <option value="3">3 — Data Entry Mistake</option>
                      <option value="4">4 — Others</option>
                    </Select>
                  </div>
                  <div className="min-w-[180px] flex-1 space-y-1">
                    <Label htmlFor="ewb-cancel-remarks" className="text-xs">
                      Remarks
                    </Label>
                    <Input
                      id="ewb-cancel-remarks"
                      value={ewbCancelRemarks}
                      onChange={(e) => setEwbCancelRemarks(e.target.value)}
                      placeholder="Optional portal reference"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={busy}
                    onClick={handleCancelEwayBill}
                  >
                    Cancel E-Way Bill
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          {canPost && ewbStatus !== "GENERATED" ? (
            <form
              onSubmit={handleSaveEwayBill}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
            >
              <div className="space-y-1">
                <Label htmlFor="ewb-mode">Transport Mode</Label>
                <Select
                  id="ewb-mode"
                  value={transportMode}
                  onChange={(e) => setTransportMode(e.target.value as TransportMode)}
                >
                  <option value="ROAD">Road</option>
                  <option value="RAIL">Rail</option>
                  <option value="AIR">Air</option>
                  <option value="SHIP">Ship</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-distance">Distance (km)</Label>
                <Input
                  id="ewb-distance"
                  type="number"
                  min={0}
                  max={4000}
                  value={distanceKm}
                  onChange={(e) => setDistanceKm(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-vehicle">Vehicle Number</Label>
                <Input
                  id="ewb-vehicle"
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value)}
                  placeholder="MH12AB1234"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-vehicle-type">Vehicle Type</Label>
                <Select
                  id="ewb-vehicle-type"
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                >
                  <option value="REGULAR">Regular</option>
                  <option value="ODC">Over Dimensional Cargo (ODC)</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-transporter-id">Transporter GSTIN (optional)</Label>
                <Input
                  id="ewb-transporter-id"
                  value={transporterId}
                  onChange={(e) => setTransporterId(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-transporter-name">Transporter Name (optional)</Label>
                <Input
                  id="ewb-transporter-name"
                  value={transporterName}
                  onChange={(e) => setTransporterName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-doc-no">LR / Doc Number (optional)</Label>
                <Input
                  id="ewb-doc-no"
                  value={transportDocNumber}
                  onChange={(e) => setTransportDocNumber(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-doc-date">LR / Doc Date (optional)</Label>
                <Input
                  id="ewb-doc-date"
                  type="date"
                  value={transportDocDate}
                  onChange={(e) => setTransportDocDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-number">Official E-Way Bill # (12 digits)</Label>
                <Input
                  id="ewb-number"
                  value={ewayBillNumber}
                  onChange={(e) => setEwayBillNumber(e.target.value)}
                  placeholder="Optional until generated"
                  className="font-mono"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-date">EWB Date (optional)</Label>
                <Input
                  id="ewb-date"
                  type="datetime-local"
                  value={ewayBillDate}
                  onChange={(e) => setEwayBillDate(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ewb-valid-until">Valid Until (optional)</Label>
                <Input
                  id="ewb-valid-until"
                  type="datetime-local"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                />
              </div>
              <div className="flex items-end justify-end sm:col-span-2 lg:col-span-3">
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? "Saving…" : "Save E-Way Bill Details"}
                </Button>
              </div>
            </form>
          ) : null}
        </section>
      </CardContent>
    </Card>
  );
}
