"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useIdempotencyKey } from "@/lib/idempotency-client";
import { formatIstDate } from "@/lib/time";

export function InlineVoidDocumentForm({
  endpoint,
  documentLabel,
  defaultDate,
  onSuccess,
  onCancel,
}: {
  endpoint: string;
  documentLabel: string;
  defaultDate?: string;
  onSuccess?: () => void;
  onCancel: () => void;
}) {
  const router = useRouter();
  const idemKey = useIdempotencyKey();
  const [voidDate, setVoidDate] = useState(defaultDate || formatIstDate(new Date()));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const bodyJson = JSON.stringify({ voidDate, reason: reason.trim() });
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idemKey.getKey(`${endpoint}:${bodyJson}`),
        },
        body: bodyJson,
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? `Failed to void ${documentLabel}.`);
        return;
      }
      idemKey.reset();
      onSuccess?.();
      router.refresh();
    } catch {
      setError(`Network error while voiding ${documentLabel}.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Void {documentLabel}</CardTitle>
        <CardDescription>
          Posts an append-only REVERSAL journal (and stock reversal if applicable). Original records
          remain immutable.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? <Alert variant="destructive">{error}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="inline-void-date">Void Date</Label>
              <Input
                id="inline-void-date"
                type="date"
                required
                value={voidDate}
                onChange={(e) => setVoidDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="inline-void-reason">Reason</Label>
              <Input
                id="inline-void-reason"
                type="text"
                required
                minLength={3}
                placeholder={`Reason for voiding ${documentLabel}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" size="sm" disabled={busy}>
              {busy ? "Voiding..." : `Confirm Void ${documentLabel}`}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
