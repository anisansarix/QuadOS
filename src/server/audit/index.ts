import { auditLogs } from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";

export interface AuditLogInput {
  organizationId: string;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Append an immutable audit log entry inside the caller's active `withTenantTx`.
 * `audit_logs` revokes UPDATE and DELETE from `quados_app` at the PostgreSQL level.
 */
export async function recordAuditLog(tx: TenantTransaction, entry: AuditLogInput): Promise<string> {
  const [created] = await tx
    .insert(auditLogs)
    .values({
      organizationId: entry.organizationId,
      actorUserId: entry.actorUserId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      requestId: entry.requestId ?? null,
      metadata: entry.metadata ?? {},
    })
    .returning({ id: auditLogs.id });

  return created!.id;
}
