import crypto from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";

import type { CreateInvitationInput } from "@/modules/platform/schemas";
import { recordAuditLog } from "@/server/audit";
import { getAuth, getAuthBaseUrl } from "@/server/auth";
import type { ServerSessionUser, TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { getDb, withInvitationTokenTx, withTenantTx } from "@/server/db";
import {
  authSessions,
  authUsers,
  organizationInvitations,
  organizationMemberships,
  organizations,
  roles,
} from "@/server/db/schema";
import { getEmailProvider, type EmailProvider } from "@/server/email";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";
import { logger } from "@/lib/logger";

const INVITATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,200}$/;

export type InvitationEffectiveStatus = "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";

export function hashInvitationToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function assertValidRawToken(rawToken: string): string {
  const trimmed = rawToken.trim();
  if (!INVITATION_TOKEN_PATTERN.test(trimmed)) {
    throw new NotFoundError("Invitation not found or invalid");
  }
  return trimmed;
}

function resolveEffectiveStatus(status: string, expiresAt: Date): InvitationEffectiveStatus {
  if (status === "PENDING" && expiresAt.getTime() <= Date.now()) {
    return "EXPIRED";
  }
  if (
    status === "PENDING" ||
    status === "ACCEPTED" ||
    status === "REVOKED" ||
    status === "EXPIRED"
  ) {
    return status;
  }
  return "EXPIRED";
}

export async function createOrganizationInvitation(
  ctx: TenantContext,
  input: CreateInvitationInput,
  requestId?: string,
  deps?: { email?: EmailProvider },
) {
  authorize(ctx, "member:manage");

  const normalizedEmail = input.email.trim().toLowerCase();
  const expiresInDays = input.expiresInDays ?? 7;
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashInvitationToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);

  const created = await withTenantTx(
    ctx.organizationId,
    async (tx) => {
      const [org] = await tx
        .select({ id: organizations.id, name: organizations.name })
        .from(organizations)
        .where(eq(organizations.id, ctx.organizationId))
        .limit(1);

      if (!org) {
        throw new NotFoundError("Organization not found");
      }

      const [targetRole] = await tx
        .select({ id: roles.id, slug: roles.slug, name: roles.name })
        .from(roles)
        .where(and(eq(roles.organizationId, ctx.organizationId), eq(roles.id, input.roleId)))
        .limit(1);

      if (!targetRole) {
        throw new NotFoundError("Role not found");
      }

      if (ctx.role.slug !== "owner" && targetRole.slug === "owner") {
        throw new ForbiddenError("Only an organization owner can invite another owner");
      }

      // Check if an active member already uses this email in this organization.
      const [existingMember] = await tx
        .select({
          membershipId: organizationMemberships.id,
          status: organizationMemberships.status,
        })
        .from(organizationMemberships)
        .innerJoin(authUsers, eq(authUsers.id, organizationMemberships.userId))
        .where(
          and(
            eq(organizationMemberships.organizationId, ctx.organizationId),
            sql`lower(${authUsers.email}) = ${normalizedEmail}`,
          ),
        )
        .limit(1);

      if (existingMember && existingMember.status === "active") {
        throw new ConflictError("User is already an active member of this organization");
      }

      // Expire stale pending invitation or reject active duplicate.
      const [existingPending] = await tx
        .select({
          id: organizationInvitations.id,
          expiresAt: organizationInvitations.expiresAt,
        })
        .from(organizationInvitations)
        .where(
          and(
            eq(organizationInvitations.organizationId, ctx.organizationId),
            sql`lower(${organizationInvitations.email}) = ${normalizedEmail}`,
            eq(organizationInvitations.status, "PENDING"),
          ),
        )
        .for("update")
        .limit(1);

      if (existingPending) {
        if (existingPending.expiresAt.getTime() <= now.getTime()) {
          await tx
            .update(organizationInvitations)
            .set({ status: "EXPIRED", updatedAt: now })
            .where(
              and(
                eq(organizationInvitations.organizationId, ctx.organizationId),
                eq(organizationInvitations.id, existingPending.id),
              ),
            );
        } else {
          throw new ConflictError("An active invitation already exists for this email");
        }
      }

      const [inserted] = await tx
        .insert(organizationInvitations)
        .values({
          organizationId: ctx.organizationId,
          email: normalizedEmail,
          roleId: targetRole.id,
          tokenHash,
          status: "PENDING",
          expiresAt,
          invitedByUserId: ctx.user.id,
        })
        .returning({
          id: organizationInvitations.id,
          organizationId: organizationInvitations.organizationId,
          email: organizationInvitations.email,
          roleId: organizationInvitations.roleId,
          status: organizationInvitations.status,
          expiresAt: organizationInvitations.expiresAt,
          createdAt: organizationInvitations.createdAt,
        });

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "member.invitation_created",
        entityType: "organization_invitation",
        entityId: inserted!.id,
        requestId,
        metadata: {
          email: normalizedEmail,
          roleSlug: targetRole.slug,
          expiresAt: expiresAt.toISOString(),
        },
      });

      return {
        invitation: {
          ...inserted!,
          roleName: targetRole.name,
          roleSlug: targetRole.slug,
        },
        organizationName: org.name,
      };
    },
    { userId: ctx.user.id },
  );

  const inviteUrl = `${getAuthBaseUrl().replace(/\/+$/, "")}/invite/${rawToken}`;
  let emailSent = false;

  try {
    const emailProvider = deps?.email ?? getEmailProvider();
    await emailProvider.sendEmail({
      to: normalizedEmail,
      subject: `You are invited to join ${created.organizationName} on QuadOS`,
      text: [
        `Hello,`,
        "",
        `${ctx.user.name} has invited you to join ${created.organizationName} on QuadOS as ${created.invitation.roleName}.`,
        "",
        "Accept your invitation:",
        inviteUrl,
        "",
        `This invitation expires on ${expiresAt.toISOString().slice(0, 10)}.`,
      ].join("\n"),
    });
    emailSent = true;
  } catch (err) {
    logger.error(
      {
        err,
        event: "invitation.email_failed",
        organizationId: ctx.organizationId,
        invitationId: created.invitation.id,
      },
      "Failed to send organization invitation email",
    );
  }

  return {
    invitation: created.invitation,
    emailSent,
  };
}

export async function listOrganizationInvitations(ctx: TenantContext) {
  authorize(ctx, "member:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const rows = await tx
      .select({
        id: organizationInvitations.id,
        email: organizationInvitations.email,
        roleId: organizationInvitations.roleId,
        roleSlug: roles.slug,
        roleName: roles.name,
        status: organizationInvitations.status,
        expiresAt: organizationInvitations.expiresAt,
        acceptedAt: organizationInvitations.acceptedAt,
        revokedAt: organizationInvitations.revokedAt,
        createdAt: organizationInvitations.createdAt,
        invitedByName: authUsers.name,
        invitedByEmail: authUsers.email,
      })
      .from(organizationInvitations)
      .innerJoin(
        roles,
        and(
          eq(roles.organizationId, organizationInvitations.organizationId),
          eq(roles.id, organizationInvitations.roleId),
        ),
      )
      .leftJoin(authUsers, eq(authUsers.id, organizationInvitations.invitedByUserId))
      .where(eq(organizationInvitations.organizationId, ctx.organizationId))
      .orderBy(desc(organizationInvitations.createdAt));

    return rows.map((row) => ({
      ...row,
      status: resolveEffectiveStatus(row.status, row.expiresAt),
    }));
  });
}

export async function revokeOrganizationInvitation(
  ctx: TenantContext,
  invitationId: string,
  requestId?: string,
) {
  authorize(ctx, "member:manage");

  return withTenantTx(
    ctx.organizationId,
    async (tx) => {
      const [existing] = await tx
        .select({
          id: organizationInvitations.id,
          email: organizationInvitations.email,
          status: organizationInvitations.status,
          roleSlug: roles.slug,
        })
        .from(organizationInvitations)
        .innerJoin(
          roles,
          and(
            eq(roles.organizationId, organizationInvitations.organizationId),
            eq(roles.id, organizationInvitations.roleId),
          ),
        )
        .where(
          and(
            eq(organizationInvitations.organizationId, ctx.organizationId),
            eq(organizationInvitations.id, invitationId),
          ),
        )
        .for("update", { of: organizationInvitations })
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Invitation not found");
      }

      if (ctx.role.slug !== "owner" && existing.roleSlug === "owner") {
        throw new ForbiddenError("Only an organization owner can revoke an owner invitation");
      }

      if (existing.status === "ACCEPTED") {
        throw new ConflictError("Cannot revoke an invitation that has already been accepted");
      }
      if (existing.status === "REVOKED") {
        throw new ConflictError("Invitation is already revoked");
      }

      const now = new Date();
      const [updated] = await tx
        .update(organizationInvitations)
        .set({
          status: "REVOKED",
          revokedByUserId: ctx.user.id,
          revokedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(organizationInvitations.organizationId, ctx.organizationId),
            eq(organizationInvitations.id, invitationId),
          ),
        )
        .returning({
          id: organizationInvitations.id,
          email: organizationInvitations.email,
          status: organizationInvitations.status,
          revokedAt: organizationInvitations.revokedAt,
        });

      await recordAuditLog(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.user.id,
        action: "member.invitation_revoked",
        entityType: "organization_invitation",
        entityId: invitationId,
        requestId,
        metadata: { email: existing.email, roleSlug: existing.roleSlug },
      });

      return updated!;
    },
    { userId: ctx.user.id },
  );
}

export async function previewInvitationByToken(rawToken: string) {
  const validToken = assertValidRawToken(rawToken);
  const tokenHash = hashInvitationToken(validToken);

  const invite = await withInvitationTokenTx(tokenHash, async (tx) => {
    const [row] = await tx
      .select({
        id: organizationInvitations.id,
        organizationId: organizationInvitations.organizationId,
        email: organizationInvitations.email,
        roleId: organizationInvitations.roleId,
        status: organizationInvitations.status,
        expiresAt: organizationInvitations.expiresAt,
      })
      .from(organizationInvitations)
      .where(eq(organizationInvitations.tokenHash, tokenHash))
      .limit(1);

    return row ?? null;
  });

  if (!invite) {
    throw new NotFoundError("Invitation not found or invalid");
  }

  const orgAndRole = await withTenantTx(invite.organizationId, async (tx) => {
    const [org] = await tx
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, invite.organizationId))
      .limit(1);

    const [role] = await tx
      .select({ name: roles.name, slug: roles.slug })
      .from(roles)
      .where(and(eq(roles.organizationId, invite.organizationId), eq(roles.id, invite.roleId)))
      .limit(1);

    return { org, role };
  });

  const [existingUser] = await getDb()
    .select({ id: authUsers.id })
    .from(authUsers)
    .where(sql`lower(${authUsers.email}) = ${invite.email.toLowerCase()}`)
    .limit(1);

  return {
    organizationName: orgAndRole.org?.name ?? "Organization",
    roleName: orgAndRole.role?.name ?? "Member",
    invitedEmail: invite.email,
    status: resolveEffectiveStatus(invite.status, invite.expiresAt),
    expiresAt: invite.expiresAt.toISOString(),
    hasExistingAccount: Boolean(existingUser),
  };
}

async function consumeInvitationInTenantTx(params: {
  organizationId: string;
  tokenHash: string;
  userId: string;
  userEmail: string;
  sessionId: string | null;
  requestId?: string;
}) {
  const result = await withTenantTx(
    params.organizationId,
    async (tx) => {
      const [invite] = await tx
        .select({
          id: organizationInvitations.id,
          email: organizationInvitations.email,
          roleId: organizationInvitations.roleId,
          status: organizationInvitations.status,
          expiresAt: organizationInvitations.expiresAt,
        })
        .from(organizationInvitations)
        .where(
          and(
            eq(organizationInvitations.organizationId, params.organizationId),
            eq(organizationInvitations.tokenHash, params.tokenHash),
          ),
        )
        .for("update")
        .limit(1);

      if (!invite) {
        throw new NotFoundError("Invitation not found or invalid");
      }

      if (invite.status === "REVOKED") {
        throw new ConflictError("INVITATION_REVOKED: This invitation has been revoked");
      }
      if (invite.status === "ACCEPTED") {
        throw new ConflictError("INVITATION_ALREADY_ACCEPTED: This invitation was already used");
      }
      const now = new Date();
      if (invite.status === "EXPIRED" || invite.expiresAt.getTime() <= now.getTime()) {
        if (invite.status === "PENDING") {
          await tx
            .update(organizationInvitations)
            .set({ status: "EXPIRED", updatedAt: now })
            .where(eq(organizationInvitations.id, invite.id));
        }
        throw new ConflictError("INVITATION_EXPIRED: This invitation has expired");
      }

      if (params.userEmail.trim().toLowerCase() !== invite.email.trim().toLowerCase()) {
        throw new ForbiddenError(
          "INVITATION_EMAIL_MISMATCH: This invitation was sent to a different email address",
        );
      }

      const [existingMembership] = await tx
        .select({
          id: organizationMemberships.id,
          status: organizationMemberships.status,
        })
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, params.organizationId),
            eq(organizationMemberships.userId, params.userId),
          ),
        )
        .for("update")
        .limit(1);

      let membershipId: string;
      if (existingMembership) {
        if (existingMembership.status === "active") {
          throw new ConflictError("You are already an active member of this organization");
        }
        await tx
          .update(organizationMemberships)
          .set({ status: "active", roleId: invite.roleId, updatedAt: now })
          .where(eq(organizationMemberships.id, existingMembership.id));
        membershipId = existingMembership.id;
      } else {
        const [insertedMembership] = await tx
          .insert(organizationMemberships)
          .values({
            organizationId: params.organizationId,
            userId: params.userId,
            roleId: invite.roleId,
            status: "active",
          })
          .returning({ id: organizationMemberships.id });
        membershipId = insertedMembership!.id;
      }

      await tx
        .update(organizationInvitations)
        .set({
          status: "ACCEPTED",
          acceptedByUserId: params.userId,
          acceptedAt: now,
          updatedAt: now,
        })
        .where(eq(organizationInvitations.id, invite.id));

      await recordAuditLog(tx, {
        organizationId: params.organizationId,
        actorUserId: params.userId,
        action: "member.invitation_accepted",
        entityType: "organization_invitation",
        entityId: invite.id,
        requestId: params.requestId,
        metadata: { email: invite.email, membershipId, roleId: invite.roleId },
      });

      return {
        organizationId: params.organizationId,
        membershipId,
        roleId: invite.roleId,
      };
    },
    { userId: params.userId },
  );

  if (params.sessionId) {
    await getDb()
      .update(authSessions)
      .set({ activeOrganizationId: params.organizationId, updatedAt: new Date() })
      .where(and(eq(authSessions.id, params.sessionId), eq(authSessions.userId, params.userId)));
  }

  return result;
}

export async function acceptInvitationForExistingUser(
  user: Pick<ServerSessionUser, "id" | "email">,
  sessionId: string | null,
  rawToken: string,
  requestId?: string,
) {
  const validToken = assertValidRawToken(rawToken);
  const tokenHash = hashInvitationToken(validToken);

  const invite = await withInvitationTokenTx(tokenHash, async (tx) => {
    const [row] = await tx
      .select({
        organizationId: organizationInvitations.organizationId,
      })
      .from(organizationInvitations)
      .where(eq(organizationInvitations.tokenHash, tokenHash))
      .limit(1);

    return row ?? null;
  });

  if (!invite) {
    throw new NotFoundError("Invitation not found or invalid");
  }

  return consumeInvitationInTenantTx({
    organizationId: invite.organizationId,
    tokenHash,
    userId: user.id,
    userEmail: user.email,
    sessionId,
    requestId,
  });
}

export async function registerAndAcceptInvitation(
  input: { token: string; name: string; password: string },
  requestId?: string,
) {
  const validToken = assertValidRawToken(input.token);
  const tokenHash = hashInvitationToken(validToken);

  const invite = await withInvitationTokenTx(tokenHash, async (tx) => {
    const [row] = await tx
      .select({
        id: organizationInvitations.id,
        organizationId: organizationInvitations.organizationId,
        email: organizationInvitations.email,
        status: organizationInvitations.status,
        expiresAt: organizationInvitations.expiresAt,
      })
      .from(organizationInvitations)
      .where(eq(organizationInvitations.tokenHash, tokenHash))
      .limit(1);

    return row ?? null;
  });

  if (!invite) {
    throw new NotFoundError("Invitation not found or invalid");
  }
  if (invite.status === "REVOKED") {
    throw new ConflictError("INVITATION_REVOKED: This invitation has been revoked");
  }
  if (invite.status === "ACCEPTED") {
    throw new ConflictError("INVITATION_ALREADY_ACCEPTED: This invitation was already used");
  }
  if (invite.status === "EXPIRED" || invite.expiresAt.getTime() <= Date.now()) {
    throw new ConflictError("INVITATION_EXPIRED: This invitation has expired");
  }

  const [existingUser] = await getDb()
    .select({ id: authUsers.id })
    .from(authUsers)
    .where(sql`lower(${authUsers.email}) = ${invite.email.toLowerCase()}`)
    .limit(1);

  if (existingUser) {
    throw new ConflictError(
      "ACCOUNT_EXISTS_SIGN_IN_TO_ACCEPT: An account already exists for this email. Please sign in to accept the invitation.",
    );
  }

  const signUpResponse = await getAuth().api.signUpEmail({
    body: {
      name: input.name,
      email: invite.email,
      password: input.password,
    },
    asResponse: true,
  });

  if (!signUpResponse.ok) {
    const payload = (await signUpResponse.json().catch(() => ({}))) as { message?: string };
    throw new ValidationError(payload.message ?? "Could not create account for invitation");
  }

  const signUpBody = (await signUpResponse.json()) as {
    user: { id: string; email: string };
    token?: string;
  };

  // Mark email verified because possession of the high-entropy emailed invite token proves inbox control.
  await getDb()
    .update(authUsers)
    .set({ emailVerified: true, updatedAt: new Date() })
    .where(eq(authUsers.id, signUpBody.user.id));

  let sessionId: string | null = null;
  if (signUpBody.token) {
    const [sessionRow] = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.token, signUpBody.token))
      .limit(1);
    sessionId = sessionRow?.id ?? null;
  }

  const accepted = await consumeInvitationInTenantTx({
    organizationId: invite.organizationId,
    tokenHash,
    userId: signUpBody.user.id,
    userEmail: signUpBody.user.email,
    sessionId,
    requestId,
  });

  const setCookies =
    typeof signUpResponse.headers.getSetCookie === "function"
      ? signUpResponse.headers.getSetCookie()
      : [];

  return {
    ...accepted,
    setCookies,
  };
}
