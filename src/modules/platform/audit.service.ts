import { and, desc, eq } from "drizzle-orm";

import type { AuditLogQuery } from "@/modules/platform/schemas";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { auditLogs, authUsers } from "@/server/db/schema";

export async function listAuditLogs(ctx: TenantContext, query: AuditLogQuery) {
  authorize(ctx, "audit:read");
  const limit = Math.min(Math.max(query.limit, 1), 100);
  const offset = Math.max(query.offset, 0);

  return withTenantTx(ctx.organizationId, async (tx) => {
    const conditions = [eq(auditLogs.organizationId, ctx.organizationId)];
    if (query.entityType) {
      conditions.push(eq(auditLogs.entityType, query.entityType));
    }
    if (query.action) {
      conditions.push(eq(auditLogs.action, query.action));
    }

    const entries = await tx
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        requestId: auditLogs.requestId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
        actorUserId: auditLogs.actorUserId,
        actorName: authUsers.name,
        actorEmail: authUsers.email,
      })
      .from(auditLogs)
      .leftJoin(authUsers, eq(authUsers.id, auditLogs.actorUserId))
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset);

    return { entries, limit, offset };
  });
}
