import { config as loadEnv } from "dotenv";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import * as schema from "@/server/db/schema";
import { companies, organizations } from "@/server/db/schema";
import { createTenantTxRunner } from "@/server/db/tenant";

loadEnv({ path: ".env.test.local", override: false, quiet: true });

function getPgErrorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) return undefined;
  const record = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof record.code === "string") return record.code;
  if (record.cause && typeof record.cause.code === "string") return record.cause.code;
  return undefined;
}

describe("PostgreSQL 16 RLS isolation and pool non-leakage (quados_test)", () => {
  const appUrl = process.env.TEST_DATABASE_URL;
  const migratorUrl = process.env.TEST_DATABASE_MIGRATION_URL;

  if (!appUrl || !migratorUrl) {
    throw new Error(
      "TEST_DATABASE_URL and TEST_DATABASE_MIGRATION_URL must be set (via .env.test.local or env).",
    );
  }

  const appPool = new Pool({ connectionString: appUrl, max: 4 });
  const migratorPool = new Pool({ connectionString: migratorUrl, max: 2 });
  const appDb = drizzle(appPool, { schema });
  const withTenantTx = createTenantTxRunner(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let orgAId = "";
  let orgBId = "";
  let companyAId = "";
  let companyBId = "";

  beforeAll(async () => {
    const dbCheck = await migratorPool.query<{ db_name: string }>(
      "SELECT current_database() AS db_name",
    );
    const dbName = dbCheck.rows[0]?.db_name ?? "";
    if (!dbName.endsWith("_test")) {
      throw new Error(`Refusing to run integration tests against non-test database: ${dbName}`);
    }

    // Seed two distinct organizations via migrator (test fixtures only)
    const orgARes = await migratorPool.query<{ id: string }>(
      `INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`,
      [`Test Org A ${runSuffix}`, `test-org-a-${runSuffix}`],
    );
    const orgBRes = await migratorPool.query<{ id: string }>(
      `INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`,
      [`Test Org B ${runSuffix}`, `test-org-b-${runSuffix}`],
    );

    orgAId = orgARes.rows[0]!.id;
    orgBId = orgBRes.rows[0]!.id;
  });

  afterAll(async () => {
    try {
      if (orgAId || orgBId) {
        await migratorPool.query(`DELETE FROM companies WHERE organization_id = ANY($1::uuid[])`, [
          [orgAId, orgBId].filter(Boolean),
        ]);
        await migratorPool.query(`DELETE FROM organizations WHERE id = ANY($1::uuid[])`, [
          [orgAId, orgBId].filter(Boolean),
        ]);
      }
    } finally {
      await appPool.end();
      await migratorPool.end();
    }
  });

  it("1. verifies runtime role is quados_app without superuser or BYPASSRLS privileges", async () => {
    const roleCheck = await appPool.query<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(
      `SELECT current_user, rolsuper, rolbypassrls
       FROM pg_roles
       WHERE rolname = current_user`,
    );

    const row = roleCheck.rows[0];
    expect(row).toBeDefined();
    expect(row?.current_user).toBe("quados_app");
    expect(row?.rolsuper).toBe(false);
    expect(row?.rolbypassrls).toBe(false);
  });

  it("2. fails closed without tenant context (0 rows on SELECT, 42501 on INSERT)", async () => {
    const visibleOrgs = await appDb.select().from(organizations);
    const visibleCompanies = await appDb.select().from(companies);
    expect(visibleOrgs).toHaveLength(0);
    expect(visibleCompanies).toHaveLength(0);

    let insertError: unknown;
    try {
      await appDb.insert(companies).values({
        organizationId: orgAId,
        name: "Unauthorized Co",
        legalName: "Unauthorized Co Pvt Ltd",
      });
    } catch (err) {
      insertError = err;
    }

    expect(insertError).toBeDefined();
    expect(getPgErrorCode(insertError)).toBe("42501");
  });

  it("3. isolates reads strictly across Tenant A and Tenant B", async () => {
    const createdA = await withTenantTx(orgAId, async (tx) => {
      const [row] = await tx
        .insert(companies)
        .values({
          organizationId: orgAId,
          name: `Alpha Trading ${runSuffix}`,
          legalName: `Alpha Trading Pvt Ltd`,
        })
        .returning({ id: companies.id });
      return row!;
    });
    companyAId = createdA.id;

    const createdB = await withTenantTx(orgBId, async (tx) => {
      const [row] = await tx
        .insert(companies)
        .values({
          organizationId: orgBId,
          name: `Beta Services ${runSuffix}`,
          legalName: `Beta Services LLP`,
        })
        .returning({ id: companies.id });
      return row!;
    });
    companyBId = createdB.id;

    const orgACompanies = await withTenantTx(orgAId, async (tx) => tx.select().from(companies));
    const orgBCompanies = await withTenantTx(orgBId, async (tx) => tx.select().from(companies));

    expect(orgACompanies.map((c) => c.id)).toEqual([companyAId]);
    expect(orgBCompanies.map((c) => c.id)).toEqual([companyBId]);

    const orgAReads = await withTenantTx(orgAId, async (tx) => tx.select().from(organizations));
    const orgBReads = await withTenantTx(orgBId, async (tx) => tx.select().from(organizations));
    expect(orgAReads.map((o) => o.id)).toEqual([orgAId]);
    expect(orgBReads.map((o) => o.id)).toEqual([orgBId]);
  });

  it("4. blocks cross-tenant UPDATE, DELETE, and forged INSERT", async () => {
    const updatedRows = await withTenantTx(orgBId, async (tx) =>
      tx
        .update(companies)
        .set({ name: "Tampered By B" })
        .where(eq(companies.id, companyAId))
        .returning({ id: companies.id }),
    );
    expect(updatedRows).toHaveLength(0);

    const deletedRows = await withTenantTx(orgBId, async (tx) =>
      tx.delete(companies).where(eq(companies.id, companyAId)).returning({ id: companies.id }),
    );
    expect(deletedRows).toHaveLength(0);

    let forgedInsertError: unknown;
    try {
      await withTenantTx(orgBId, async (tx) => {
        await tx.insert(companies).values({
          organizationId: orgAId,
          name: "Forged In B",
          legalName: "Forged Pvt Ltd",
        });
      });
    } catch (err) {
      forgedInsertError = err;
    }
    expect(forgedInsertError).toBeDefined();
    expect(getPgErrorCode(forgedInsertError)).toBe("42501");

    // Verify Org A's company remains completely intact
    const intactA = await withTenantTx(orgAId, async (tx) =>
      tx.select().from(companies).where(eq(companies.id, companyAId)),
    );
    expect(intactA).toHaveLength(1);
    expect(intactA[0]?.name).toBe(`Alpha Trading ${runSuffix}`);
  });

  it("5. prevents tenant context leakage across reused max:1 pooled connections", async () => {
    const singlePool = new Pool({ connectionString: appUrl, max: 1 });
    const singleDb = drizzle(singlePool, { schema });
    const singleWithTenantTx = createTenantTxRunner(singleDb);

    try {
      const seenA = await singleWithTenantTx(orgAId, async (tx) => tx.select().from(companies));
      expect(seenA.map((c) => c.id)).toEqual([companyAId]);

      const seenB = await singleWithTenantTx(orgBId, async (tx) => tx.select().from(companies));
      expect(seenB.map((c) => c.id)).toEqual([companyBId]);

      const settingRes = await singleDb.execute<{ setting: string | null }>(
        sql`SELECT current_setting('app.current_organization_id', true) AS setting`,
      );
      const settingValue = settingRes.rows[0]?.setting ?? null;
      expect(settingValue === null || settingValue === "").toBe(true);

      const leakedRows = await singleDb.select().from(companies);
      expect(leakedRows).toHaveLength(0);
    } finally {
      await singlePool.end();
    }
  });
});
