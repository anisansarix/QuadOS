import crypto from "node:crypto";
import { config as loadEnv } from "dotenv";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

loadEnv({ path: ".env.test.local", override: false, quiet: true });

const testAppUrl = process.env.TEST_DATABASE_URL;
const testMigratorUrl = process.env.TEST_DATABASE_MIGRATION_URL;
if (!testAppUrl || !testMigratorUrl) {
  throw new Error("TEST_DATABASE_URL and TEST_DATABASE_MIGRATION_URL must be set.");
}
process.env.DATABASE_URL = testAppUrl;

import { extractTotpSecret } from "@/lib/auth-helpers";
import {
  acceptInvitationForExistingUser,
  createOrganizationInvitation,
  hashInvitationToken,
  listMembersAndRoles,
  listOrganizationInvitations,
  onboardOrganization,
  previewInvitationByToken,
  revokeOrganizationInvitation,
} from "@/modules/platform";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, authorize, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb, withInvitationTokenTx, withTenantTx } from "@/server/db";
import * as schema from "@/server/db/schema";
import {
  authSessions,
  authTwoFactors,
  authUsers,
  organizationInvitations,
  organizationMemberships,
} from "@/server/db/schema";
import type { EmailMessage, EmailProvider } from "@/server/email";
import { ConflictError, ForbiddenError } from "@/server/http/errors";

function decodeBase32(input: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = input.replace(/=+$/g, "").replace(/\s+/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const output: number[] = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) throw new Error(`Invalid base32 char: ${ch}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(output);
}

function generateTotpCode(base32Secret: string, timestampMs = Date.now()): string {
  const key = decodeBase32(base32Secret);
  const counter = Math.floor(timestampMs / 30_000);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const digest = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const binary =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff);
  return String(binary % 1_000_000).padStart(6, "0");
}

function createMockEmailProvider() {
  const sent: EmailMessage[] = [];
  const provider: EmailProvider = {
    providerName: "mock",
    async sendEmail(message) {
      sent.push(message);
      return { messageId: `mock-${sent.length}`, provider: "mock" };
    },
  };
  return { sent, provider };
}

function extractUrlToken(text: string, regex: RegExp): string {
  const match = text.match(regex);
  if (!match?.[1]) {
    throw new Error(`Could not extract token using ${regex} from email body:\n${text}`);
  }
  return decodeURIComponent(match[1]);
}

function extractCookieHeader(response: Response): string {
  const setCookies =
    typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return setCookies.map((c) => c.split(";")[0]!).join("; ");
}

describe("Step 4: B4 Invitations & B5 Auth Security (quados_test as quados_app)", () => {
  const runSuffix = crypto.randomBytes(4).toString("hex");
  const mockEmail = createMockEmailProvider();
  const auth = createAuth(getDb(), { emailProvider: mockEmail.provider });

  let ownerACtx: TenantContext;
  let orgAId: string;
  let orgCId: string;
  let ownerCCtx: TenantContext;
  let rolesA: Array<{ id: string; slug: string; name: string }>;

  let userAEmail: string;
  let userAPassword: string;
  let userBId: string;
  let userBEmail: string;
  let userCId: string;
  let userCEmail: string;

  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];

  beforeAll(async () => {
    userAEmail = `s4-owner-a-${runSuffix}@example.in`;
    userAPassword = "OwnerPassword#123";
    userBEmail = `s4-user-b-${runSuffix}@example.in`;
    userCEmail = `s4-user-c-${runSuffix}@example.in`;

    const signUpA = await auth.api.signUpEmail({
      body: { name: "Owner A", email: userAEmail, password: userAPassword },
    });
    createdUserIds.push(signUpA.user.id);

    const [sessionA] = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.userId, signUpA.user.id))
      .limit(1);

    const onboardA = await onboardOrganization(
      { id: signUpA.user.id, email: signUpA.user.email, name: signUpA.user.name },
      sessionA!.id,
      {
        organizationName: `Step4 Org A ${runSuffix}`,
        slug: `s4-org-a-${runSuffix}`,
        company: {
          name: "Step4 Co A",
          legalName: "Step4 Co A Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: { name: "Head Office", code: "HO", stateCode: "24" },
      },
    );
    orgAId = onboardA.organizationId;
    createdOrgIds.push(orgAId);

    const ownerRoleDef = SYSTEM_ROLES.find((r) => r.slug === "owner")!;
    ownerACtx = {
      user: { id: signUpA.user.id, email: signUpA.user.email, name: signUpA.user.name },
      organizationId: orgAId,
      membershipId: onboardA.membershipId,
      role: { id: crypto.randomUUID(), slug: "owner", name: "Owner" },
      permissions: ownerRoleDef.permissions as readonly Permission[],
    };

    const membersData = await listMembersAndRoles(ownerACtx);
    rolesA = membersData.roles;

    const signUpB = await auth.api.signUpEmail({
      body: { name: "User B", email: userBEmail, password: "UserBPass#123" },
    });
    userBId = signUpB.user.id;
    createdUserIds.push(userBId);

    const signUpC = await auth.api.signUpEmail({
      body: { name: "User C", email: userCEmail, password: "UserCPass#123" },
    });
    userCId = signUpC.user.id;
    createdUserIds.push(userCId);

    const [sessionC] = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.userId, signUpC.user.id))
      .limit(1);

    const onboardC = await onboardOrganization(
      { id: signUpC.user.id, email: signUpC.user.email, name: signUpC.user.name },
      sessionC!.id,
      {
        organizationName: `Step4 Org C ${runSuffix}`,
        slug: `s4-org-c-${runSuffix}`,
        company: {
          name: "Step4 Co C",
          legalName: "Step4 Co C Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: { name: "Head Office", code: "HO", stateCode: "27" },
      },
    );
    orgCId = onboardC.organizationId;
    createdOrgIds.push(orgCId);
    ownerCCtx = {
      user: { id: signUpC.user.id, email: signUpC.user.email, name: signUpC.user.name },
      organizationId: orgCId,
      membershipId: onboardC.membershipId,
      role: { id: crypto.randomUUID(), slug: "owner", name: "Owner" },
      permissions: ownerRoleDef.permissions as readonly Permission[],
    };
  });

  afterAll(async () => {
    const migratorPool = new Pool({ connectionString: testMigratorUrl });
    const adminDb = drizzle(migratorPool, { schema });
    try {
      for (const orgId of createdOrgIds) {
        await adminDb
          .delete(organizationInvitations)
          .where(eq(organizationInvitations.organizationId, orgId));
        await adminDb
          .delete(organizationMemberships)
          .where(eq(organizationMemberships.organizationId, orgId));
        await adminDb.delete(schema.auditLogs).where(eq(schema.auditLogs.organizationId, orgId));
        await adminDb.delete(schema.warehouses).where(eq(schema.warehouses.organizationId, orgId));
        await adminDb.delete(schema.branches).where(eq(schema.branches.organizationId, orgId));
        await adminDb.delete(schema.glAccounts).where(eq(schema.glAccounts.organizationId, orgId));
        await adminDb.delete(schema.taxRates).where(eq(schema.taxRates.organizationId, orgId));
        await adminDb.delete(schema.roles).where(eq(schema.roles.organizationId, orgId));
        await adminDb.delete(schema.companies).where(eq(schema.companies.organizationId, orgId));
        await adminDb.delete(schema.organizations).where(eq(schema.organizations.id, orgId));
      }
      for (const userId of createdUserIds) {
        await adminDb.delete(authTwoFactors).where(eq(authTwoFactors.userId, userId));
        await adminDb.delete(authSessions).where(eq(authSessions.userId, userId));
        await adminDb.delete(schema.authAccounts).where(eq(schema.authAccounts.userId, userId));
        await adminDb.delete(authUsers).where(eq(authUsers.id, userId));
      }
    } finally {
      await migratorPool.end();
      await closeDbPool();
    }
  });

  it("1. B4: enforces hashed token storage, FORCE RLS, owner-escalation guard, revoke/expire, mismatch, and acceptance", async () => {
    const accountantRole = rolesA.find((r) => r.slug === "accountant")!;
    const ownerRole = rolesA.find((r) => r.slug === "owner")!;
    const adminRole = rolesA.find((r) => r.slug === "admin")!;

    // Non-owner cannot invite an owner.
    const adminRoleDef = SYSTEM_ROLES.find((r) => r.slug === "admin")!;
    const adminCtx: TenantContext = {
      ...ownerACtx,
      role: { id: adminRole.id, slug: "admin", name: adminRole.name },
      permissions: adminRoleDef.permissions as readonly Permission[],
    };
    await expect(
      createOrganizationInvitation(
        adminCtx,
        { email: `esc-${runSuffix}@example.in`, roleId: ownerRole.id, expiresInDays: 7 },
        undefined,
        { email: mockEmail.provider },
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Owner invites User B with accountant role.
    mockEmail.sent.length = 0;
    const inviteRes = await createOrganizationInvitation(
      ownerACtx,
      { email: userBEmail, roleId: accountantRole.id, expiresInDays: 7 },
      "req-b4-1",
      { email: mockEmail.provider },
    );
    expect(inviteRes.emailSent).toBe(true);
    expect(mockEmail.sent).toHaveLength(1);
    const rawToken = extractUrlToken(mockEmail.sent[0]!.text, /\/invite\/([A-Za-z0-9_-]+)/);
    const expectedHash = hashInvitationToken(rawToken);

    // Verify DB stores ONLY token_hash (never raw token).
    const storedRow = await withTenantTx(orgAId, async (tx) => {
      const [row] = await tx
        .select({ tokenHash: organizationInvitations.tokenHash })
        .from(organizationInvitations)
        .where(eq(organizationInvitations.id, inviteRes.invitation.id));
      return row;
    });
    expect(storedRow?.tokenHash).toBe(expectedHash);
    expect(storedRow?.tokenHash).not.toBe(rawToken);

    // Cross-tenant RLS: Org C sees 0 invitations from Org A.
    const orgCInvites = await listOrganizationInvitations(ownerCCtx);
    expect(orgCInvites).toHaveLength(0);

    // Token-hash RLS: wrong hash sees 0 rows; valid hash sees ONLY that single row.
    const wrongHashRows = await withInvitationTokenTx("0".repeat(64), async (tx) =>
      tx.select().from(organizationInvitations),
    );
    expect(wrongHashRows).toHaveLength(0);

    const validHashRows = await withInvitationTokenTx(expectedHash, async (tx) =>
      tx.select({ id: organizationInvitations.id }).from(organizationInvitations),
    );
    expect(validHashRows).toHaveLength(1);
    expect(validHashRows[0]!.id).toBe(inviteRes.invitation.id);

    // Public preview resolves cleanly.
    const preview = await previewInvitationByToken(rawToken);
    expect(preview.invitedEmail).toBe(userBEmail);
    expect(preview.status).toBe("PENDING");
    expect(preview.hasExistingAccount).toBe(true);

    // Email mismatch rejected.
    await expect(
      acceptInvitationForExistingUser({ id: userCId, email: userCEmail }, null, rawToken),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Valid acceptance by User B succeeds and grants accountant role (denied member:manage).
    const accepted = await acceptInvitationForExistingUser(
      { id: userBId, email: userBEmail },
      null,
      rawToken,
      "req-b4-accept",
    );
    expect(accepted.organizationId).toBe(orgAId);
    expect(accepted.roleId).toBe(accountantRole.id);

    const accountantDef = SYSTEM_ROLES.find((r) => r.slug === "accountant")!;
    const userBCtx: TenantContext = {
      user: { id: userBId, email: userBEmail, name: "User B" },
      organizationId: orgAId,
      membershipId: accepted.membershipId,
      role: { id: accountantRole.id, slug: "accountant", name: accountantRole.name },
      permissions: accountantDef.permissions as readonly Permission[],
    };
    expect(() => authorize(userBCtx, "member:manage")).toThrow(ForbiddenError);

    // Reusing accepted token fails.
    await expect(
      acceptInvitationForExistingUser({ id: userBId, email: userBEmail }, null, rawToken),
    ).rejects.toBeInstanceOf(ConflictError);

    // Revoked invitation fails.
    mockEmail.sent.length = 0;
    const revInvite = await createOrganizationInvitation(
      ownerACtx,
      { email: `rev-${runSuffix}@example.in`, roleId: accountantRole.id, expiresInDays: 7 },
      undefined,
      { email: mockEmail.provider },
    );
    const revToken = extractUrlToken(mockEmail.sent[0]!.text, /\/invite\/([A-Za-z0-9_-]+)/);
    await revokeOrganizationInvitation(ownerACtx, revInvite.invitation.id);
    await expect(
      acceptInvitationForExistingUser(
        { id: crypto.randomUUID(), email: `rev-${runSuffix}@example.in` },
        null,
        revToken,
      ),
    ).rejects.toBeInstanceOf(ConflictError);

    // Expired invitation fails.
    mockEmail.sent.length = 0;
    const expInvite = await createOrganizationInvitation(
      ownerACtx,
      { email: `exp-${runSuffix}@example.in`, roleId: accountantRole.id, expiresInDays: 1 },
      undefined,
      { email: mockEmail.provider },
    );
    const expToken = extractUrlToken(mockEmail.sent[0]!.text, /\/invite\/([A-Za-z0-9_-]+)/);
    const migratorPool = new Pool({ connectionString: testMigratorUrl });
    try {
      await migratorPool.query(
        `UPDATE organization_invitations SET expires_at = now() - interval '2 hours' WHERE id = $1`,
        [expInvite.invitation.id],
      );
    } finally {
      await migratorPool.end();
    }
    await expect(
      acceptInvitationForExistingUser(
        { id: crypto.randomUUID(), email: `exp-${runSuffix}@example.in` },
        null,
        expToken,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("2. B5: password reset revokes all existing sessions and invalidates old password", async () => {
    const email = `s4-reset-${runSuffix}@example.in`;
    const oldPass = "OldPassword#123";
    const newPass = "NewPassword#456";

    const signUp = await auth.api.signUpEmail({
      body: { name: "Reset User", email, password: oldPass },
    });
    createdUserIds.push(signUp.user.id);

    // Create a second active session.
    await auth.api.signInEmail({ body: { email, password: oldPass } });

    const beforeSessions = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.userId, signUp.user.id));
    expect(beforeSessions.length).toBeGreaterThanOrEqual(1);

    mockEmail.sent.length = 0;
    await auth.api.requestPasswordReset({
      body: { email, redirectTo: "http://127.0.0.1:3000/reset-password" },
    });
    expect(mockEmail.sent).toHaveLength(1);
    const resetToken = extractUrlToken(
      mockEmail.sent[0]!.text,
      /\/reset-password\/([A-Za-z0-9._%-]+)/,
    );

    await auth.api.resetPassword({
      body: { token: resetToken, newPassword: newPass },
    });

    const afterSessions = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.userId, signUp.user.id));
    expect(afterSessions).toHaveLength(0);

    await expect(auth.api.signInEmail({ body: { email, password: oldPass } })).rejects.toThrow();

    const newSignIn = await auth.api.signInEmail({ body: { email, password: newPass } });
    expect(newSignIn.user.id).toBe(signUp.user.id);
  });

  it("3. B5: requireEmailVerification blocks unverified sign-in until verified", async () => {
    const verifyEmailMock = createMockEmailProvider();
    const strictAuth = createAuth(getDb(), {
      requireEmailVerification: true,
      emailProvider: verifyEmailMock.provider,
    });

    const email = `s4-verify-${runSuffix}@example.in`;
    const pass = "VerifyPass#123";

    const signUp = await strictAuth.api.signUpEmail({
      body: { name: "Verify User", email, password: pass },
    });
    createdUserIds.push(signUp.user.id);

    expect(verifyEmailMock.sent.length).toBeGreaterThanOrEqual(1);
    const verifyToken = extractUrlToken(
      verifyEmailMock.sent[0]!.text,
      /\/verify-email\?token=([A-Za-z0-9._%-]+)/,
    );

    // Blocked while unverified.
    await expect(strictAuth.api.signInEmail({ body: { email, password: pass } })).rejects.toThrow();

    // Verify email token.
    await strictAuth.api.verifyEmail({ query: { token: verifyToken } });

    const [userRow] = await getDb()
      .select({ emailVerified: authUsers.emailVerified })
      .from(authUsers)
      .where(eq(authUsers.id, signUp.user.id));
    expect(userRow?.emailVerified).toBe(true);

    // Now sign-in succeeds.
    const signIn = await strictAuth.api.signInEmail({ body: { email, password: pass } });
    expect(signIn.user.id).toBe(signUp.user.id);
  });

  it("4. B5: owner TOTP 2FA requires valid RFC-6238 code on sign-in", async () => {
    const email = `s4-2fa-${runSuffix}@example.in`;
    const pass = "TwoFactorPass#123";

    const signUpResp = await auth.api.signUpEmail({
      body: { name: "2FA Owner", email, password: pass },
      asResponse: true,
    });
    const signUpBody = (await signUpResp.json()) as { user: { id: string } };
    createdUserIds.push(signUpBody.user.id);
    const cookieHeader = extractCookieHeader(signUpResp);

    const enabled = await auth.api.enableTwoFactor({
      body: { password: pass },
      headers: new Headers({ cookie: cookieHeader }),
    });
    if (!("totpURI" in enabled)) {
      throw new Error("Expected TOTP setup payload from enableTwoFactor");
    }
    expect(enabled.totpURI).toContain("otpauth://totp/");
    expect(enabled.backupCodes.length).toBeGreaterThan(0);

    const secret = extractTotpSecret(enabled.totpURI);
    expect(secret).toBeTruthy();

    const [tfRow] = await getDb()
      .select({ id: authTwoFactors.id })
      .from(authTwoFactors)
      .where(eq(authTwoFactors.userId, signUpBody.user.id));
    expect(tfRow).toBeDefined();

    // Confirm initial setup with a valid TOTP code.
    const confirmCode = generateTotpCode(secret!);
    await auth.api.verifyTOTP({
      body: { code: confirmCode },
      headers: new Headers({ cookie: cookieHeader }),
    });

    const [userAfter] = await getDb()
      .select({ twoFactorEnabled: authUsers.twoFactorEnabled })
      .from(authUsers)
      .where(and(eq(authUsers.id, signUpBody.user.id)));
    expect(userAfter?.twoFactorEnabled).toBe(true);

    // Subsequent sign-in must trigger twoFactorRedirect.
    const signInResp = await auth.api.signInEmail({
      body: { email, password: pass },
      asResponse: true,
    });
    const signInBody = (await signInResp.json()) as { twoFactorRedirect?: boolean };
    expect(signInBody.twoFactorRedirect).toBe(true);
    const pendingCookie = extractCookieHeader(signInResp);

    // Invalid code fails.
    await expect(
      auth.api.verifyTOTP({
        body: { code: "000000" === confirmCode ? "999999" : "000000" },
        headers: new Headers({ cookie: pendingCookie }),
      }),
    ).rejects.toThrow();

    // Valid RFC-6238 code succeeds and returns a verified session.
    const verifyResp = await auth.api.verifyTOTP({
      body: { code: generateTotpCode(secret!) },
      headers: new Headers({ cookie: pendingCookie }),
      asResponse: true,
    });
    expect(verifyResp.ok).toBe(true);
    const verifyBody = (await verifyResp.json()) as { user?: { id: string } };
    expect(verifyBody.user?.id).toBe(signUpBody.user.id);
  });
});
