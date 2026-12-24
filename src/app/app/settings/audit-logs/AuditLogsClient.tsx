"use client";

import { useState, type FormEvent } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export interface AuditEntryView {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  timestampIst: string;
  metadataSummary: string;
}

export function AuditLogsClient({ initialEntries }: { initialEntries: AuditEntryView[] }) {
  const [entries, setEntries] = useState(initialEntries);
  const [actionFilter, setActionFilter] = useState("");
  const [entityFilter, setEntityFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: "50", offset: "0" });
      if (actionFilter.trim()) params.set("action", actionFilter.trim());
      if (entityFilter.trim()) params.set("entityType", entityFilter.trim());

      const response = await fetch(`/api/v1/platform/audit-logs?${params.toString()}`);
      const payload = (await response.json()) as {
        data?: {
          entries: Array<{
            id: string;
            action: string;
            entityType: string;
            entityId: string | null;
            actorName: string | null;
            actorEmail: string | null;
            createdAt: string;
            metadata: Record<string, unknown>;
          }>;
        };
        error?: { message?: string };
      };
      if (!response.ok || !payload.data) {
        setError(payload.error?.message ?? "Could not load audit logs.");
        return;
      }

      setEntries(
        payload.data.entries.map((entry) => ({
          id: entry.id,
          action: entry.action,
          entityType: entry.entityType,
          entityId: entry.entityId,
          actorName: entry.actorName,
          actorEmail: entry.actorEmail,
          timestampIst: new Intl.DateTimeFormat("en-IN", {
            timeZone: "Asia/Kolkata",
            dateStyle: "medium",
            timeStyle: "medium",
          }).format(new Date(entry.createdAt)),
          metadataSummary: JSON.stringify(entry.metadata ?? {}),
        })),
      );
    } catch {
      setError("Network error while filtering audit logs.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Filter Audit Events</CardTitle>
          <CardDescription>Immutable append-only activity log (times in IST).</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleFilter} className="flex flex-wrap items-end gap-3">
            <div className="w-full space-y-1.5 sm:w-56">
              <Label htmlFor="audit-action-filter">Action</Label>
              <Input
                id="audit-action-filter"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                placeholder="company.updated"
              />
            </div>
            <div className="w-full space-y-1.5 sm:w-48">
              <Label htmlFor="audit-entity-filter">Entity Type</Label>
              <Input
                id="audit-entity-filter"
                value={entityFilter}
                onChange={(e) => setEntityFilter(e.target.value)}
                placeholder="branch"
              />
            </div>
            <Button type="submit" disabled={loading}>
              {loading ? "Filtering..." : "Apply Filter"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {error ? <Alert variant="destructive">{error}</Alert> : null}

      <Card>
        <CardContent className="pt-5">
          {entries.length === 0 ? (
            <p className="text-sm text-[var(--q-ink-muted)]">No audit entries matched.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp (IST)</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="text-xs whitespace-nowrap text-[var(--q-ink-muted)]">
                      {entry.timestampIst}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-xs">
                        {entry.action}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      <span className="font-medium">{entry.entityType}</span>
                    </TableCell>
                    <TableCell className="text-xs">
                      {entry.actorEmail ?? entry.actorName ?? "System"}
                    </TableCell>
                    <TableCell className="max-w-xs truncate font-mono text-xs text-[var(--q-ink-muted)]">
                      {entry.metadataSummary}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
