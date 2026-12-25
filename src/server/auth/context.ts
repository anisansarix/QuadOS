import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";

import { getAuth } from "@/server/auth";
import { ForbiddenError, UnauthorizedError, type Permission } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { organizationMemberships, roles } from "@/server/db/schema";

export interface ServerSessionUser {
  id: string;
  email: string;
  name: string;
  emailVerified?: boolean;
  twoFactorEnabled?: boolean;
}

export interface ServerSession {
  sessionId: string;
  user: ServerSessionUser;
  activeOrganizationId: string | null;
}

export interface TenantContext {
  user: ServerSessionUser;
  organizationId: string;
  membershipId: string;
  role: {
    id: string;
    slug: string;
    name: string;
  };
  permissions: readonly Permission[];
}

export async function getServerSession(requestHeaders?: Headers): Promise<ServerSession | null> {
  const resolvedHeaders = requestHeaders ?? (await headers());
  const session = await getAuth().api.getSession({ headers: resolvedHeaders });
  if (!session?.user) {
    return null;
  }

  const activeOrganizationId =
    (session.session as { activeOrganizationId?: string | null }).activeOrganizationId ?? null;

  const userRecord = session.user as {
    id: string;
    email: string;
    name: string;
    emailVerified?: boolean;
    twoFactorEnabled?: boolean | null;
  };

  return {
    sessionId: session.session.id,
    user: {
      id: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      emailVerified: Boolean(userRecord.emailVerified),
      twoFactorEnabled: Boolean(userRecord.twoFactorEnabled),
    },
    activeOrganizationId,
  };
}

/**
 * Fail-closed tenant context resolver.
 * Verifies active Better Auth session AND active membership/role inside `withTenantTx`.
 */
export async function requireTenantContext(options?: {
  organizationId?: string;
  headers?: Headers;
}): Promise<TenantContext> {
  const session = await getServerSession(options?.headers);
  if (!session) {
    throw new UnauthorizedError();
  }

  const targetOrgId = options?.organizationId ?? session.activeOrganizationId;
  if (!targetOrgId) {
    throw new ForbiddenError("No active organization selected");
  }

  const membership = await withTenantTx(
    targetOrgId,
    async (tx) => {
      const [row] = await tx
        .select({
          membershipId: organizationMemberships.id,
          roleId: roles.id,
          roleSlug: roles.slug,
          roleName: roles.name,
          permissions: roles.permissions,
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
            eq(organizationMemberships.organizationId, targetOrgId),
            eq(organizationMemberships.userId, session.user.id),
            eq(organizationMemberships.status, "active"),
          ),
        )
        .limit(1);

      return row ?? null;
    },
    { userId: session.user.id },
  );

  if (!membership) {
    throw new ForbiddenError("User does not have active membership in the requested organization");
  }

  return {
    user: session.user,
    organizationId: targetOrgId,
    membershipId: membership.membershipId,
    role: {
      id: membership.roleId,
      slug: membership.roleSlug,
      name: membership.roleName,
    },
    permissions: membership.permissions as readonly Permission[],
  };
}
