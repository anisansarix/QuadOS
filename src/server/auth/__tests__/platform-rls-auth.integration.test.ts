import crypto from "node:crypto";
import { config as loadEnv } from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { recordAuditLog } from "@/server/audit";
import { createAuth } from "@/server/auth";
import { SYSTEM_ROLES } from "@/server/auth/permissions";
import * as schema from "@/server/db/schema";
import {
  auditLogs,
  authAccounts,
  authUsers,
  branches,
  companies,
  organizationMemberships,
  organizations,
  roles,
  warehouses,
} from "@/server/db/schema";
import { createTenantTxRunner, createUserContextTxRunner } from "@/server/db/tenant";

loadEnv({ path: ".env.test.local", override: false, quiet: true });

function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.code === "string") return record.code;
  if (record.cause && typeof record.cause.code === "string") return record.cause.code;
  return undefined;
}

describe("Phase 3.1 Better Auth, platform RLS, audit immutability & composite FK (quados_test)", () => {
  const appUrl = process.env.TEST_DATABASE_URL;
  const migratorUrl = process.env.TEST_DATABASE_MIGRATION_URL;

  if (!appUrl || !migratorUrl) {
    throw new Error("TEST_DATABASE_URL and TEST_DATABASE_MIGRATION_URL must be set.");
  }

  const appPool = new Pool({ connectionString: appUrl, max: 4 });
  const migratorPool = new Pool({ connectionString: migratorUrl, max: 2 });
  const appDb = drizzle(appPool, { schema });
  const withTenantTx = createTenantTxRunner(appDb);
  const withUserContextTx = createUserContextTxRunner(appDb);
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const emailA = `owner-a-${runSuffix}@example.test`;
  const emailB = `owner-b-${runSuffix}@example.test`;
  const testPassword = `TestPass!${runSuffix}`;

  let userAId = "";
  let userBId = "";
  const orgAId = crypto.randomUUID();
  const orgBId = crypto.randomUUID();
  let companyAId = "";
  let branchAId = "";
  let warehouseAId = "";
  let auditLogAId = "";

  async function onboardOrgAsAppUser(params: {
    organizationId: string;
    userId: string;
    slugSuffix: string;
    companyName: string;
  }) {
    return withTenantTx(
      params.organizationId,
      async (tx) => {
        await tx.insert(organizations).values({
          id: params.organizationId,
          name: `${params.companyName} Org`,
          slug: `org-${params.slugSuffix}`,
        });

        const insertedRoles = await tx
          .insert(roles)
          .values(
            SYSTEM_ROLES.map((r) => ({
              organizationId: params.organizationId,
              slug: r.slug,
              name: r.name,
              isSystem: true,
              permissions: [...r.permissions],
            })),
          )
          .returning({ id: roles.id, slug: roles.slug });

        const ownerRole = insertedRoles.find((r) => r.slug === "owner");
        if (!ownerRole) throw new Error("Owner role missing during onboarding");

        await tx.insert(organizationMemberships).values({
          organizationId: params.organizationId,
          userId: params.userId,
          roleId: ownerRole.id,
          status: "active",
        });

        const [company] = await tx
          .insert(companies)
          .values({
            organizationId: params.organizationId,
            name: params.companyName,
            legalName: `${params.companyName} Pvt Ltd`,
          })
          .returning({ id: companies.id });

        const [branch] = await tx
          .insert(branches)
          .values({
            organizationId: params.organizationId,
            companyId: company!.id,
            name: "Head Office",
            code: "HO",
            stateCode: "27",
            isDefault: true,
          })
          .returning({ id: branches.id });

        const [warehouse] = await tx
          .insert(warehouses)
          .values({
            organizationId: params.organizationId,
            companyId: company!.id,
            branchId: branch!.id,
            name: "Main Warehouse",
            code: "MAIN",
            isDefault: true,
          })
          .returning({ id: warehouses.id });

        const auditId = await recordAuditLog(tx, {
          organizationId: params.organizationId,
          actorUserId: params.userId,
          action: "organization.created",
          entityType: "organization",
          entityId: params.organizationId,
          metadata: { source: "integration-test" },
        });

        return {
          companyId: company!.id,
          branchId: branch!.id,
          warehouseId: warehouse!.id,
          auditId,
        };
      },
      { userId: params.userId },
    );
  }

  beforeAll(async () => {
    const dbCheck = await migratorPool.query<{ db_name: string }>(
      "SELECT current_database() AS db_name",
    );
    const dbName = dbCheck.rows[0]?.db_name ?? "";
    if (!dbName.endsWith("_test")) {
      throw new Error(`Refusing to run integration tests against non-test database: ${dbName}`);
    }
  });

  afterAll(async () => {
    try {
      const orgIds = [orgAId, orgBId].filter(Boolean);
      const userIds = [userAId, userBId].filter(Boolean);

      if (orgIds.length > 0) {
        await migratorPool.query(`DELETE FROM audit_logs WHERE organization_id = ANY($1::uuid[])`, [
          orgIds,
        ]);
        await migratorPool.query(
          `DELETE FROM organization_memberships WHERE organization_id = ANY($1::uuid[])`,
          [orgIds],
        );
        await migratorPool.query(`DELETE FROM warehouses WHERE organization_id = ANY($1::uuid[])`, [
          orgIds,
        ]);
        await migratorPool.query(`DELETE FROM branches WHERE organization_id = ANY($1::uuid[])`, [
          orgIds,
        ]);
        await migratorPool.query(`DELETE FROM companies WHERE organization_id = ANY($1::uuid[])`, [
          orgIds,
        ]);
        await migratorPool.query(`DELETE FROM roles WHERE organization_id = ANY($1::uuid[])`, [
          orgIds,
        ]);
        await migratorPool.query(`DELETE FROM organizations WHERE id = ANY($1::uuid[])`, [orgIds]);
      }

      if (userIds.length > 0) {
        await migratorPool.query(`DELETE FROM auth_sessions WHERE user_id = ANY($1::uuid[])`, [
          userIds,
        ]);
        await migratorPool.query(`DELETE FROM auth_accounts WHERE user_id = ANY($1::uuid[])`, [
          userIds,
        ]);
        await migratorPool.query(`DELETE FROM auth_users WHERE id = ANY($1::uuid[])`, [userIds]);
      }
    } finally {
      await appPool.end();
      await migratorPool.end();
    }
  });

  it("1. signs up two users via Better Auth and hashes passwords (never plaintext)", async () => {
    const resA = await auth.api.signUpEmail({
      body: { name: "Owner A", email: emailA, password: testPassword },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "Owner B", email: emailB, password: testPassword },
    });

    userAId = resA.user.id;
    userBId = resB.user.id;

    expect(userAId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(userBId).toMatch(/^[0-9a-f-]{36}$/i);

    const [storedUser] = await appDb.select().from(authUsers).where(eq(authUsers.id, userAId));
    expect(storedUser?.email).toBe(emailA);

    const [storedAccount] = await appDb
      .select()
      .from(authAccounts)
      .where(eq(authAccounts.userId, userAId));
    expect(storedAccount?.password).toBeTruthy();
    expect(storedAccount?.password).not.toBe(testPassword);
  });

  it("2. onboards Org A and Org B strictly as quados_app with ZERO migrator/superuser privileges", async () => {
    const resultA = await onboardOrgAsAppUser({
      organizationId: orgAId,
      userId: userAId,
      slugSuffix: `a-${runSuffix}`,
      companyName: "Alpha Trading",
    });
    companyAId = resultA.companyId;
    branchAId = resultA.branchId;
    warehouseAId = resultA.warehouseId;
    auditLogAId = resultA.auditId;

    const resultB = await onboardOrgAsAppUser({
      organizationId: orgBId,
      userId: userBId,
      slugSuffix: `b-${runSuffix}`,
      companyName: "Beta Services",
    });

    expect(companyAId).toBeTruthy();
    expect(branchAId).toBeTruthy();
    expect(warehouseAId).toBeTruthy();
    expect(auditLogAId).toBeTruthy();
    expect(resultB.companyId).toBeTruthy();
  });

  it("3. scopes pre-tenant org discovery strictly to the authenticated user via withUserContextTx", async () => {
    const orgsForA = await withUserContextTx(userAId, async (tx) =>
      tx.select({ id: organizations.id }).from(organizations),
    );
    const orgsForB = await withUserContextTx(userBId, async (tx) =>
      tx.select({ id: organizations.id }).from(organizations),
    );

    expect(orgsForA.map((o) => o.id)).toEqual([orgAId]);
    expect(orgsForB.map((o) => o.id)).toEqual([orgBId]);
  });

  it("4. enforces cross-tenant RLS isolation across branches, warehouses, roles, memberships & audit_logs", async () => {
    const seenFromB = await withTenantTx(orgBId, async (tx) => ({
      branches: await tx.select({ id: branches.id }).from(branches),
      warehouses: await tx.select({ id: warehouses.id }).from(warehouses),
      roles: await tx.select({ orgId: roles.organizationId }).from(roles),
      memberships: await tx
        .select({ orgId: organizationMemberships.organizationId })
        .from(organizationMemberships),
      auditLogs: await tx.select({ id: auditLogs.id }).from(auditLogs),
    }));

    expect(seenFromB.branches.map((b) => b.id)).not.toContain(branchAId);
    expect(seenFromB.warehouses.map((w) => w.id)).not.toContain(warehouseAId);
    expect(seenFromB.roles.every((r) => r.orgId === orgBId)).toBe(true);
    expect(seenFromB.memberships.every((m) => m.orgId === orgBId)).toBe(true);
    expect(seenFromB.auditLogs.map((a) => a.id)).not.toContain(auditLogAId);
  });

  it("5. enforces audit_logs immutability (UPDATE/DELETE rejected for quados_app)", async () => {
    let updateErr: unknown;
    try {
      await withTenantTx(orgAId, async (tx) => {
        await tx.update(auditLogs).set({ action: "tampered" }).where(eq(auditLogs.id, auditLogAId));
      });
    } catch (err) {
      updateErr = err;
    }
    expect(updateErr).toBeDefined();
    expect(getPgErrorCode(updateErr)).toBe("42501");

    let deleteErr: unknown;
    try {
      await withTenantTx(orgAId, async (tx) => {
        await tx.delete(auditLogs).where(eq(auditLogs.id, auditLogAId));
      });
    } catch (err) {
      deleteErr = err;
    }
    expect(deleteErr).toBeDefined();
    expect(getPgErrorCode(deleteErr)).toBe("42501");

    const stillIntact = await withTenantTx(orgAId, async (tx) =>
      tx.select({ action: auditLogs.action }).from(auditLogs).where(eq(auditLogs.id, auditLogAId)),
    );
    expect(stillIntact).toEqual([{ action: "organization.created" }]);
  });

  it("6. rejects cross-tenant composite FK reference even under quados_migrator", async () => {
    let fkErr: unknown;
    try {
      await migratorPool.query(
        `INSERT INTO branches (organization_id, company_id, name, code, state_code)
         VALUES ($1, $2, 'Cross-Tenant Branch', 'XTB', '29')`,
        [orgBId, companyAId],
      );
    } catch (err) {
      fkErr = err;
    }
    expect(fkErr).toBeDefined();
    expect(getPgErrorCode(fkErr)).toBe("23503");
  });
});
