"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PeriodLockCard({
  companies,
  canManage,
}: {
  companies: Array<{
    id: string;
    name: string;
    booksLockedThrough: string | null;
    maxFuturePostingDays: number;
  }>;
  canManage: boolean;
}) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState(companies[0]?.id ?? "");
  const current = companies.find((c) => c.id === selectedId) ?? companies[0];
  const [lockedThrough, setLockedThrough] = useState(current?.booksLockedThrough ?? "");
  const [maxFutureDays, setMaxFutureDays] = useState(String(current?.maxFuturePostingDays ?? 30));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "destructive"; text: string } | null>(
    null,
  );

  function handleSelectCompany(id: string) {
    setSelectedId(id);
    const next = companies.find((c) => c.id === id);
    setLockedThrough(next?.booksLockedThrough ?? "");
    setMaxFutureDays(String(next?.maxFuturePostingDays ?? 30));
    setMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/v1/platform/companies/${current.id}/period-lock`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          booksLockedThrough: lockedThrough.trim() ? lockedThrough.trim() : null,
          maxFuturePostingDays: Number(maxFutureDays),
          reason,
        }),
      });
      const payload = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setMessage({
          type: "destructive",
          text: payload.error?.message ?? "Failed to update period lock.",
        });
        return;
      }
      setReason("");
      setMessage({ type: "success", text: "Accounting period lock updated." });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!current) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Accounting Period Lock &amp; Future-Date Guard</CardTitle>
        <CardDescription>
          Prevent backdated postings into closed months/FYs and cap far-future document dates.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {message ? <Alert variant={message.type}>{message.text}</Alert> : null}
        {companies.length > 1 ? (
          <div className="max-w-xs space-y-1.5">
            <Label htmlFor="period-lock-company">Company</Label>
            <select
              id="period-lock-company"
              value={selectedId}
              onChange={(e) => handleSelectCompany(e.target.value)}
              className="h-9 w-full rounded-[var(--q-radius)] border border-[var(--q-border)] bg-[var(--q-surface)] px-3 text-sm text-[var(--q-ink)]"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-6 text-sm">
          <div>
            <span className="text-[var(--q-ink-muted)]">Books Locked Through: </span>
            <span className="font-mono font-semibold text-[var(--q-ink)]">
              {current.booksLockedThrough ?? "Unlocked"}
            </span>
          </div>
          <div>
            <span className="text-[var(--q-ink-muted)]">Max Future Posting Days: </span>
            <span className="font-mono font-semibold text-[var(--q-ink)]">
              {current.maxFuturePostingDays} days
            </span>
          </div>
        </div>

        {canManage ? (
          <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="books-locked-through">Lock Through (blank = unlock)</Label>
              <Input
                id="books-locked-through"
                type="date"
                value={lockedThrough}
                onChange={(e) => setLockedThrough(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="max-future-days">Max Future Days (0–365)</Label>
              <Input
                id="max-future-days"
                type="number"
                min={0}
                max={365}
                required
                value={maxFutureDays}
                onChange={(e) => setMaxFutureDays(e.target.value)}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="period-lock-reason">Reason (Audit Log)</Label>
              <Input
                id="period-lock-reason"
                type="text"
                required
                minLength={3}
                placeholder="e.g., Closed FY2025-26 after GST/IT audit"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
            <div className="sm:col-span-4">
              <Button type="submit" disabled={busy}>
                {busy ? "Saving..." : "Update Period Lock"}
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-[var(--q-ink-subtle)]">
            Only organization owners or admins can lock or unlock accounting periods.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
