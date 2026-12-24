import { and, asc, eq, sql } from "drizzle-orm";

import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { authUsers, organizationMemberships, roles } from "@/server/db/schema";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/http/errors";

export type MemberStatus = "active" | "invited" | "suspended";

async function assertNotLastActiveOwner(
  tx: Parameters<Parameters<typeof withTenantTx>[1]>[0],
  organizationId: string,
  targetMembershipId: string,
): Promise<void> {
  const activeOwners = await tx
    .select({ id: organizationMemberships.id })
    .from(organizationMemberships)
    .innerJoin(
      roles,
      and(
        eq(roles.organizationId, organizationMemberships.organizationId),
        eq(roles.id, organizationMemberships.roleId),
      ),
    )
    .where(
      and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.status, "active"),
        eq(roles.slug, "owner"),
      ),
    )
    .for("update");

  const remaining = activeOwners.filter((row) => row.id !== targetMembershipId);
  if (remaining.length === 0) {
    throw new ConflictError("Cannot demote or suspend the sole active owner of the organization");
  }
}

export async function listMembersAndRoles(ctx: TenantContext) {
  authorize(ctx, "member:read");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const members = await tx
      .select({
        membershipId: organizationMemberships.id,
        userId: organizationMemberships.userId,
        userName: authUsers.name,
        userEmail: authUsers.email,
        status: organizationMemberships.status,
        roleId: roles.id,
        roleSlug: roles.slug,
        roleName: roles.name,
        createdAt: organizationMemberships.createdAt,
      })
      .from(organizationMemberships)
      .innerJoin(authUsers, eq(authUsers.id, organizationMemberships.userId))
      .innerJoin(
        roles,
        and(
          eq(roles.organizationId, organizationMemberships.organizationId),
          eq(roles.id, organizationMemberships.roleId),
        ),
      )
      .where(eq(organizationMemberships.organizationId, ctx.organizationId))
      .orderBy(asc(authUsers.name));

    const availableRoles = await tx
      .select({
        id: roles.id,
        slug: roles.slug,
        name: roles.name,
        isSystem: roles.isSystem,
        permissions: roles.permissions,
      })
      .from(roles)
      .where(eq(roles.organizationId, ctx.organizationId))
      .orderBy(asc(roles.name));

    return { members, roles: availableRoles };
  });
}

export async function updateMemberRole(
  ctx: TenantContext,
  membershipId: string,
  roleId: string,
  requestId?: string,
) {
  authorize(ctx, "member:manage");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select({
        id: organizationMemberships.id,
        roleId: organizationMemberships.roleId,
        status: organizationMemberships.status,
        currentRoleSlug: roles.slug,
      })
      .from(organizationMemberships)
      .innerJoin(
        roles,
        and(
          eq(roles.organizationId, organizationMemberships.organizationId),
          eq(roles.id, organizationMemberships.roleId),
        ),
      )
      .where(
        and(
          eq(organizationMemberships.organizationId, ctx.organizationId),
          eq(organizationMemberships.id, membershipId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Member not found");
    }

    const [targetRole] = await tx
      .select({ id: roles.id, slug: roles.slug })
      .from(roles)
      .where(and(eq(roles.organizationId, ctx.organizationId), eq(roles.id, roleId)))
      .limit(1);

    if (!targetRole) {
      throw new NotFoundError("Role not found");
    }

    if (ctx.role.slug !== "owner") {
      if (existing.currentRoleSlug === "owner" || targetRole.slug === "owner") {
        throw new ForbiddenError("Only an organization owner can manage owner roles");
      }
    }

    if (
      existing.currentRoleSlug === "owner" &&
      existing.status === "active" &&
      targetRole.slug !== "owner"
    ) {
      await assertNotLastActiveOwner(tx, ctx.organizationId, membershipId);
    }

    const [updated] = await tx
      .update(organizationMemberships)
      .set({ roleId: targetRole.id, updatedAt: sql`NOW()` })
      .where(
        and(
          eq(organizationMemberships.organizationId, ctx.organizationId),
          eq(organizationMemberships.id, membershipId),
        ),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "member.role_updated",
      entityType: "organization_membership",
      entityId: membershipId,
      requestId,
      metadata: {
        fromRoleSlug: existing.currentRoleSlug,
        toRoleSlug: targetRole.slug,
      },
    });

    return updated!;
  });
}

export async function updateMemberStatus(
  ctx: TenantContext,
  membershipId: string,
  status: MemberStatus,
  requestId?: string,
) {
  authorize(ctx, "member:manage");
  return withTenantTx(ctx.organizationId, async (tx) => {
    const [existing] = await tx
      .select({
        id: organizationMemberships.id,
        status: organizationMemberships.status,
        currentRoleSlug: roles.slug,
      })
      .from(organizationMemberships)
      .innerJoin(
        roles,
        and(
          eq(roles.organizationId, organizationMemberships.organizationId),
          eq(roles.id, organizationMemberships.roleId),
        ),
      )
      .where(
        and(
          eq(organizationMemberships.organizationId, ctx.organizationId),
          eq(organizationMemberships.id, membershipId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new NotFoundError("Member not found");
    }

    if (ctx.role.slug !== "owner" && existing.currentRoleSlug === "owner") {
      throw new ForbiddenError("Only an organization owner can change an owner's status");
    }

    if (
      existing.currentRoleSlug === "owner" &&
      existing.status === "active" &&
      status !== "active"
    ) {
      await assertNotLastActiveOwner(tx, ctx.organizationId, membershipId);
    }

    const [updated] = await tx
      .update(organizationMemberships)
      .set({ status, updatedAt: sql`NOW()` })
      .where(
        and(
          eq(organizationMemberships.organizationId, ctx.organizationId),
          eq(organizationMemberships.id, membershipId),
        ),
      )
      .returning();

    await recordAuditLog(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.user.id,
      action: "member.status_updated",
      entityType: "organization_membership",
      entityId: membershipId,
      requestId,
      metadata: {
        fromStatus: existing.status,
        toStatus: status,
      },
    });

    return updated!;
  });
}
