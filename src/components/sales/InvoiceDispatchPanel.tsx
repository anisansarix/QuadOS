"use client";

import { Download, Mail, RefreshCw } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useIdempotencyKey } from "@/lib/idempotency-client";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface SerializedDispatch {
  id: string;
  recipientEmail: string;
  subject: string;
  status: string;
  storageProvider: string | null;
  storageKey: string | null;
  emailProvider: string | null;
  providerMessageId: string | null;
  errorMessage: string | null;
  sentAt: string | null;
  createdAt: string;
}

function statusVariant(status: string): "success" | "destructive" | "outline" {
  if (status === "SENT") return "success";
  if (status === "FAILED") return "destructive";
  return "outline";
}

export function InvoiceDispatchPanel({
  invoiceId,
  invoiceNumber,
  defaultRecipientEmail,
  initialDispatches,
  canSend,
}: {
  invoiceId: string;
  invoiceNumber: string | null;
  defaultRecipientEmail: string | null;
  initialDispatches: SerializedDispatch[];
  canSend: boolean;
}) {
  const [dispatches, setDispatches] = useState<SerializedDispatch[]>(initialDispatches);
  const dispatchIdemKey = useIdempotencyKey();
  const [recipientEmail, setRecipientEmail] = useState(defaultRecipientEmail ?? "");
  const [subject, setSubject] = useState(`Tax Invoice ${invoiceNumber ?? invoiceId.slice(0, 8)}`);
  const [messageBody, setMessageBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function refreshDispatches() {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/v1/sales/invoices/${invoiceId}/dispatches`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: SerializedDispatch[] };
        if (Array.isArray(json.data)) {
          setDispatches(json.data);
        }
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const body = {
        recipientEmail: recipientEmail.trim(),
        subject: subject.trim() || undefined,
        messageBody: messageBody.trim() || null,
      };
      const idempotencyKey = dispatchIdemKey.getKey(
        JSON.stringify({ action: "invoice_dispatch", invoiceId, body }),
      );
      const res = await fetch(`/api/v1/sales/invoices/${invoiceId}/dispatches`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Failed to queue invoice email.");
        return;
      }
      dispatchIdemKey.reset();
      setSuccess("Invoice PDF archiving & email dispatch queued via background worker.");
      await refreshDispatches();
    } catch {
      setError("Network error while queueing invoice email.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-[var(--q-ink-muted)]" aria-hidden="true" />
            <CardTitle>Email Tax Invoice PDF</CardTitle>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={refreshDispatches}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            Refresh Status
          </Button>
        </div>
        <CardDescription>
          Queues a background job (`pg-boss`) to generate the immutable PDF, archive it in object
          storage, and email the customer.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {error ? <Alert variant="destructive">{error}</Alert> : null}
        {success ? <Alert variant="success">{success}</Alert> : null}

        {canSend ? (
          <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="dispatch-email">Recipient Email</Label>
              <Input
                id="dispatch-email"
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="billing@customer.in"
                required
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="dispatch-subject">Subject</Label>
              <Input
                id="dispatch-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="dispatch-message">Message (optional)</Label>
              <Input
                id="dispatch-message"
                value={messageBody}
                onChange={(e) => setMessageBody(e.target.value)}
                placeholder="Please find attached your GST Tax Invoice."
              />
            </div>
            <div className="flex justify-end sm:col-span-2">
              <Button type="submit" size="sm" disabled={busy}>
                <Mail className="h-4 w-4" aria-hidden="true" />
                {busy ? "Queueing…" : "Queue Invoice Email"}
              </Button>
            </div>
          </form>
        ) : null}

        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--q-ink)]">Dispatch History</h3>
          {dispatches.length === 0 ? (
            <p className="text-xs text-[var(--q-ink-subtle)]">No email dispatches queued yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Queued At (IST)</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead className="text-right">Archived Copy</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {dispatches.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="text-xs text-[var(--q-ink-muted)]">
                      {new Date(d.createdAt).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}
                    </TableCell>
                    <TableCell className="text-sm">{d.recipientEmail}</TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(d.status)}>{d.status}</Badge>
                      {d.errorMessage ? (
                        <p className="mt-1 text-xs text-red-600">{d.errorMessage}</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs text-[var(--q-ink-muted)]">
                      {d.emailProvider ?? "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {d.status === "SENT" && d.storageKey ? (
                        <Button asChild variant="outline" size="sm">
                          <a href={`/api/v1/sales/dispatches/${d.id}/pdf`}>
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            Archived PDF
                          </a>
                        </Button>
                      ) : (
                        <span className="text-xs text-[var(--q-ink-subtle)]">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
