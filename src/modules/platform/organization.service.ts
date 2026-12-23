import { and, asc, eq } from "drizzle-orm";

import { recordAuditLog } from "@/server/audit";
import { withTenantTx, withUserContextTx } from "@/server/db";
import { authSessions, organizationMemberships, organizations, roles } from "@/server/db/schema";
import { ForbiddenError } from "@/server/http/errors";

export interface UserOrganizationSummary {
  organizationId: string;
  name: string;
  slug: string;
  roleSlug: string;
  roleName: string;
}

export async function listUserOrganizations(userId: string): Promise<UserOrganizationSummary[]> {
  const memberships = await withUserContextTx(userId, async (tx) =>
    tx
      .select({
        organizationId: organizations.id,
        name: organizations.name,
        slug: organizations.slug,
        roleId: organizationMemberships.roleId,
      })
      .from(organizationMemberships)
      .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
      .where(
        and(
          eq(organizationMemberships.userId, userId),
          eq(organizationMemberships.status, "active"),
        ),
      )
      .orderBy(asc(organizations.name)),
  );

  // Resolve role metadata inside each organization's tenant transaction so `roles`
  // remains strictly isolated by app.current_organization_id without broadening its RLS policy.
  return Promise.all(
    memberships.map(async (m) => {
      const [role] = await withTenantTx(m.organizationId, async (tx) =>
        tx
          .select({ slug: roles.slug, name: roles.name })
          .from(roles)
          .where(and(eq(roles.organizationId, m.organizationId), eq(roles.id, m.roleId)))
          .limit(1),
      );
      return {
        organizationId: m.organizationId,
        name: m.name,
        slug: m.slug,
        roleSlug: role?.slug ?? "viewer",
        roleName: role?.name ?? "Viewer",
      };
    }),
  );
}

export async function switchActiveOrganization(
  userId: string,
  sessionId: string,
  targetOrganizationId: string,
  requestId?: string,
): Promise<{ activeOrganizationId: string }> {
  return withTenantTx(
    targetOrganizationId,
    async (tx) => {
      const [membership] = await tx
        .select({ id: organizationMemberships.id })
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, targetOrganizationId),
            eq(organizationMemberships.userId, userId),
            eq(organizationMemberships.status, "active"),
          ),
        )
        .limit(1);

      if (!membership) {
        throw new ForbiddenError("You do not have active membership in this organization");
      }

      await tx
        .update(authSessions)
        .set({ activeOrganizationId: targetOrganizationId, updatedAt: new Date() })
        .where(and(eq(authSessions.id, sessionId), eq(authSessions.userId, userId)));

      await recordAuditLog(tx, {
        organizationId: targetOrganizationId,
        actorUserId: userId,
        action: "session.organization_switched",
        entityType: "session",
        entityId: sessionId,
        requestId,
        metadata: { activeOrganizationId: targetOrganizationId },
      });

      return { activeOrganizationId: targetOrganizationId };
    },
    { userId },
  );
}
