import { format } from "date-fns";

import { AuditLogsClient } from "@/app/app/settings/audit-logs/AuditLogsClient";
import { Alert } from "@/components/ui/alert";
import { toIstDate } from "@/lib/time";
import { listAuditLogs } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function AuditLogsPage() {
  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("audit:read")) {
    return <Alert variant="destructive">You do not have permission to view the audit log.</Alert>;
  }

  const { entries } = await listAuditLogs(ctx, { limit: 50, offset: 0 });
  const viewEntries = entries.map((entry) => ({
    id: entry.id,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    actorName: entry.actorName,
    actorEmail: entry.actorEmail,
    timestampIst: `${format(toIstDate(entry.createdAt), "dd MMM yyyy, HH:mm:ss")} IST`,
    metadataSummary: JSON.stringify(entry.metadata ?? {}),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
          Audit Log
        </h1>
        <p className="text-sm text-[var(--q-ink-muted)]">
          Immutable, tenant-scoped trail of security and configuration events.
        </p>
      </div>
      <AuditLogsClient initialEntries={viewEntries} />
    </div>
  );
}
