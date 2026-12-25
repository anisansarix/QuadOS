import { config as loadEnv } from "dotenv";
import { eq } from "drizzle-orm";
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

import { computeGstinCheckDigit } from "@/lib/india";
import {
  createGlAccount,
  createItem,
  createParty,
  createTaxRate,
  listGlAccounts,
  listItems,
  listParties,
  listTaxRates,
  updateGlAccount,
  updateItem,
  updateParty,
} from "@/modules/masters";
import { onboardOrganization } from "@/modules/platform";
import { getBalanceSheet } from "@/modules/reports";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb, withTenantTx } from "@/server/db";
import * as schema from "@/server/db/schema";
import {
  authSessions,
  companies,
  documentSequences,
  idempotencyKeys,
  roles,
} from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import { allocateDocumentNumber } from "@/server/finance/sequences";
import {
  ConflictError,
  ForbiddenError,
  getPgErrorCode,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";

function buildGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

describe("Phase 4.1a Masters, GST seeding, FY sequences, idempotency & RLS (quados_test)", () => {
  const migratorPool = new Pool({ connectionString: testMigratorUrl, max: 2 });
  const appDb = drizzle(new Pool({ connectionString: testAppUrl, max: 4 }), { schema });
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = `MastersTest!${runSuffix}`;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let orgAId = "";
  let companyAId = "";
  let branchAId = "";
  let gst18TaxRateAId = "";
  let itemAId = "";
  let partyAId = "";

  let orgBId = "";

  let ownerACtx: TenantContext;
  let viewerACtx: TenantContext;
  let ownerBCtx: TenantContext;

  beforeAll(async () => {
    const dbCheck = await migratorPool.query<{ db_name: string }>(
      "SELECT current_database() AS db_name",
    );
    const dbName = dbCheck.rows[0]?.db_name ?? "";
    if (!dbName.endsWith("_test")) {
      throw new Error(`Refusing to run integration tests against non-test database: ${dbName}`);
    }

    const resA = await auth.api.signUpEmail({
      body: { name: "Masters Owner A", email: `ma-${runSuffix}@example.test`, password },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "Masters Owner B", email: `mb-${runSuffix}@example.test`, password },
    });
    createdUserIds.push(resA.user.id, resB.user.id);

    const [sessA] = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.userId, resA.user.id));
    const [sessB] = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.userId, resB.user.id));

    const onboardA = await onboardOrganization(
      { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      sessA!.id,
      {
        organizationName: "Masters Org A",
        slug: `masters-a-${runSuffix}`,
        company: {
          name: "Masters Co A",
          legalName: "Masters Co A Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: { name: "HO A", code: "HOA", stateCode: "24" },
      },
    );
    orgAId = onboardA.organizationId;
    companyAId = onboardA.companyId;
    branchAId = onboardA.branchId;
    createdOrgIds.push(orgAId);

    const onboardB = await onboardOrganization(
      { id: resB.user.id, email: resB.user.email, name: resB.user.name },
      sessB!.id,
      {
        organizationName: "Masters Org B",
        slug: `masters-b-${runSuffix}`,
        company: {
          name: "Masters Co B",
          legalName: "Masters Co B LLP",
          financialYearStartMonth: 4,
          roundingMode: "exact_paise",
          moduleFlags: { inventory: false, services: true },
        },
        branch: { name: "HO B", code: "HOB", stateCode: "27" },
      },
    );
    orgBId = onboardB.organizationId;
    createdOrgIds.push(orgBId);

    const ownerPerms = SYSTEM_ROLES.find((r) => r.slug === "owner")!.permissions;
    const viewerPerms = SYSTEM_ROLES.find((r) => r.slug === "viewer")!.permissions;

    const rolesA = await withTenantTx(orgAId, async (tx) =>
      tx.select().from(roles).where(eq(roles.organizationId, orgAId)),
    );
    const ownerRoleA = rolesA.find((r) => r.slug === "owner")!;
    const viewerRoleA = rolesA.find((r) => r.slug === "viewer")!;

    ownerACtx = {
      user: { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      organizationId: orgAId,
      membershipId: onboardA.membershipId,
      role: { id: ownerRoleA.id, slug: "owner", name: "Owner" },
      permissions: ownerPerms as readonly Permission[],
    };
    viewerACtx = {
      user: { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      organizationId: orgAId,
      membershipId: onboardA.membershipId,
      role: { id: viewerRoleA.id, slug: "viewer", name: "Viewer" },
      permissions: viewerPerms as readonly Permission[],
    };
    ownerBCtx = {
      user: { id: resB.user.id, email: resB.user.email, name: resB.user.name },
      organizationId: orgBId,
      membershipId: onboardB.membershipId,
      role: { id: "", slug: "owner", name: "Owner" },
      permissions: ownerPerms as readonly Permission[],
    };
  });

  afterAll(async () => {
    try {
      if (createdOrgIds.length > 0) {
        await migratorPool.query(
          `DELETE FROM idempotency_keys WHERE organization_id = ANY($1::uuid[])`,
          [createdOrgIds],
        );
        await migratorPool.query(
          `DELETE FROM document_sequences WHERE organization_id = ANY($1::uuid[])`,
          [createdOrgIds],
        );
        await migratorPool.query(`DELETE FROM items WHERE organization_id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
        await migratorPool.query(`DELETE FROM parties WHERE organization_id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
        await migratorPool.query(`DELETE FROM tax_rates WHERE organization_id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
        await migratorPool.query(
          `DELETE FROM gl_accounts WHERE organization_id = ANY($1::uuid[])`,
          [createdOrgIds],
        );
        await migratorPool.query(`DELETE FROM audit_logs WHERE organization_id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
        await migratorPool.query(
          `DELETE FROM organization_memberships WHERE organization_id = ANY($1::uuid[])`,
          [createdOrgIds],
        );
        await migratorPool.query(`DELETE FROM warehouses WHERE organization_id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
        await migratorPool.query(`DELETE FROM branches WHERE organization_id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
        await migratorPool.query(`DELETE FROM companies WHERE organization_id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
        await migratorPool.query(`DELETE FROM roles WHERE organization_id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
        await migratorPool.query(`DELETE FROM organizations WHERE id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
      }

      if (createdUserIds.length > 0) {
        await migratorPool.query(`DELETE FROM auth_sessions WHERE user_id = ANY($1::uuid[])`, [
          createdUserIds,
        ]);
        await migratorPool.query(`DELETE FROM auth_accounts WHERE user_id = ANY($1::uuid[])`, [
          createdUserIds,
        ]);
        await migratorPool.query(`DELETE FROM auth_users WHERE id = ANY($1::uuid[])`, [
          createdUserIds,
        ]);
      }
    } finally {
      await migratorPool.end();
      await closeDbPool();
    }
  });

  it("1. auto-seeds 10 Indian GST tax_rates (incl. GST 2.0 slabs) and 21 core gl_accounts on onboarding strictly as quados_app", async () => {
    const rates = await listTaxRates(ownerACtx, { companyId: companyAId });
    expect(rates).toHaveLength(10);
    const gst18 = rates.find((r) => r.code === "GST_18");
    expect(gst18?.isDefault).toBe(true);
    const gst12 = rates.find((r) => r.code === "GST_12");
    const gst28 = rates.find((r) => r.code === "GST_28");
    const gst3 = rates.find((r) => r.code === "GST_3");
    const gst40 = rates.find((r) => r.code === "GST_40");
    expect(gst12?.effectiveTo).toBe("2025-09-21");
    expect(gst28?.effectiveTo).toBe("2025-09-21");
    expect(gst3).toBeDefined();
    expect(gst40?.effectiveFrom).toBe("2025-09-22");
    gst18TaxRateAId = gst18!.id;

    const accounts = await listGlAccounts(ownerACtx, { companyId: companyAId });
    expect(accounts).toHaveLength(21);
    expect(accounts.some((a) => a.systemRole === "AR")).toBe(true);
    expect(accounts.some((a) => a.systemRole === "TDS_RECEIVABLE")).toBe(true);
    expect(accounts.some((a) => a.systemRole === "CESS_INPUT")).toBe(true);
    expect(accounts.some((a) => a.systemRole === "CESS_OUTPUT")).toBe(true);
    expect(accounts.some((a) => a.systemRole === "ROUNDING_ADJUSTMENT")).toBe(true);
  });

  it("2. enforces unified GOODS/SERVICE inventory invariant and party GSTIN validation", async () => {
    await expect(
      createItem(ownerACtx, {
        companyId: companyAId,
        itemType: "SERVICE",
        sku: "SRV-BAD",
        name: "Invalid Service",
        hsnSacCode: "998314",
        unitOfMeasure: "HRS",
        trackInventory: true,
        salePrice: "1500.0000",
        purchasePrice: "0.0000",
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const goodItem = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "GOODS",
      sku: "GD-001",
      name: "Industrial Valve",
      hsnSacCode: "8481",
      unitOfMeasure: "NOS",
      trackInventory: true,
      defaultTaxRateId: gst18TaxRateAId,
      salePrice: "1250.5000",
      purchasePrice: "800.0000",
      isActive: true,
    });
    itemAId = goodItem.id;
    expect(goodItem.trackInventory).toBe(true);

    const validGstin = buildGstin("24ABCDE1234F1Z");
    const badGstin = `${validGstin.slice(0, 14)}${validGstin.endsWith("0") ? "1" : "0"}`;

    await expect(
      createParty(ownerACtx, {
        companyId: companyAId,
        partyType: "CUSTOMER",
        code: "CUST-BAD1",
        name: "Bad GSTIN Co",
        stateCode: "24",
        gstin: badGstin,
        paymentTermsDays: 30,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createParty(ownerACtx, {
        companyId: companyAId,
        partyType: "CUSTOMER",
        code: "CUST-BAD2",
        name: "Mismatch Co",
        stateCode: "27",
        gstin: validGstin,
        paymentTermsDays: 30,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const party = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "CUSTOMER",
      code: "CUST-001",
      name: "Apex Buyers Pvt Ltd",
      stateCode: "24",
      gstin: validGstin,
      paymentTermsDays: 30,
      isActive: true,
    });
    partyAId = party.id;
    expect(party.gstin).toBe(validGstin);
  });

  it("3. protects system GL accounts and enforces RBAC fail-closed for viewer role", async () => {
    const accounts = await listGlAccounts(ownerACtx, { companyId: companyAId });
    const arAccount = accounts.find((a) => a.systemRole === "AR")!;

    await expect(
      updateGlAccount(ownerACtx, arAccount.id, { isActive: false }),
    ).rejects.toBeInstanceOf(ConflictError);
    await expect(
      updateGlAccount(ownerACtx, arAccount.id, { accountType: "EXPENSE" }),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      createParty(viewerACtx, {
        companyId: companyAId,
        partyType: "VENDOR",
        code: "NOPE",
        name: "Denied Vendor",
        stateCode: "24",
        paymentTermsDays: 0,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      createItem(viewerACtx, {
        companyId: companyAId,
        itemType: "SERVICE",
        sku: "NOPE",
        name: "Denied Item",
        hsnSacCode: "9983",
        unitOfMeasure: "NOS",
        trackInventory: false,
        salePrice: "10.0000",
        purchasePrice: "0.0000",
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      createTaxRate(viewerACtx, {
        companyId: companyAId,
        code: "NOPE",
        name: "Denied Tax",
        taxType: "GST",
        ratePercent: "18.000",
        cgstPercent: "9.000",
        sgstPercent: "9.000",
        igstPercent: "18.000",
        cessPercent: "0.000",
        effectiveFrom: "2026-04-01",
        isDefault: false,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      createGlAccount(viewerACtx, {
        companyId: companyAId,
        code: "9999",
        name: "Denied Account",
        accountType: "EXPENSE",
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("4. allocates 10 concurrent SALES_INVOICE numbers gap-free, resets on new FY, and isolates OB", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        withTenantTx(orgAId, (tx) =>
          allocateDocumentNumber(tx, {
            organizationId: orgAId,
            companyId: companyAId,
            branchId: branchAId,
            documentType: "SALES_INVOICE",
            documentDate: "2026-05-15",
          }),
        ),
      ),
    );

    const numbers = results.map((r) => r.documentNumber).sort();
    expect(numbers).toEqual([
      "HOA-I/2627/0001",
      "HOA-I/2627/0002",
      "HOA-I/2627/0003",
      "HOA-I/2627/0004",
      "HOA-I/2627/0005",
      "HOA-I/2627/0006",
      "HOA-I/2627/0007",
      "HOA-I/2627/0008",
      "HOA-I/2627/0009",
      "HOA-I/2627/0010",
    ]);

    const nextFy = await withTenantTx(orgAId, (tx) =>
      allocateDocumentNumber(tx, {
        organizationId: orgAId,
        companyId: companyAId,
        branchId: branchAId,
        documentType: "SALES_INVOICE",
        documentDate: "2027-04-01",
      }),
    );
    expect(nextFy.documentNumber).toBe("HOA-I/2728/0001");

    const opening = await withTenantTx(orgAId, (tx) =>
      allocateDocumentNumber(tx, {
        organizationId: orgAId,
        companyId: companyAId,
        branchId: branchAId,
        documentType: "OPENING_BALANCE",
        documentDate: "2026-05-15",
      }),
    );
    expect(opening.documentNumber).toBe("OB/26-27/0001");
  });

  it("5. replays identical idempotency calls once and rejects payload mismatches", async () => {
    let executions = 0;
    const key = `idem-${runSuffix}`;
    const payload = { amount: "1000.0000", invoiceDate: "2026-05-15" };

    const first = await withTenantTx(orgAId, (tx) =>
      withIdempotency(tx, {
        organizationId: orgAId,
        operation: "sales_invoice.post",
        idempotencyKey: key,
        payload,
        execute: async () => {
          executions += 1;
          return { result: { posted: true, number: "INV/26-27/0001" } };
        },
      }),
    );
    expect(first.replayed).toBe(false);
    expect(executions).toBe(1);

    const replay = await withTenantTx(orgAId, (tx) =>
      withIdempotency(tx, {
        organizationId: orgAId,
        operation: "sales_invoice.post",
        idempotencyKey: key,
        payload,
        execute: async () => {
          executions += 1;
          return { result: { posted: true, number: "SHOULD_NOT_RUN" } };
        },
      }),
    );
    expect(replay.replayed).toBe(true);
    expect(replay.result).toEqual({ posted: true, number: "INV/26-27/0001" });
    expect(executions).toBe(1);

    await expect(
      withTenantTx(orgAId, (tx) =>
        withIdempotency(tx, {
          organizationId: orgAId,
          operation: "sales_invoice.post",
          idempotencyKey: key,
          payload: { amount: "9999.0000", invoiceDate: "2026-05-15" },
          execute: async () => ({ result: { posted: false } }),
        }),
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("6. enforces cross-tenant RLS and composite FK isolation across masters & finance tables", async () => {
    expect((await listParties(ownerBCtx)).every((p) => p.id !== partyAId)).toBe(true);
    expect((await listItems(ownerBCtx)).every((i) => i.id !== itemAId)).toBe(true);
    expect((await listTaxRates(ownerBCtx)).every((t) => t.id !== gst18TaxRateAId)).toBe(true);

    const [seqSeenByB, idemSeenByB] = await withTenantTx(orgBId, async (tx) =>
      Promise.all([tx.select().from(documentSequences), tx.select().from(idempotencyKeys)]),
    );
    expect(seqSeenByB).toHaveLength(0);
    expect(idemSeenByB).toHaveLength(0);

    await expect(updateParty(ownerBCtx, partyAId, { name: "Tampered" })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(updateItem(ownerBCtx, itemAId, { name: "Tampered" })).rejects.toBeInstanceOf(
      NotFoundError,
    );

    // Even as quados_migrator, composite FK prevents cross-tenant tax_rate reference
    let fkErr: unknown;
    try {
      const [companyB] = await migratorPool
        .query<{ id: string }>(`SELECT id FROM companies WHERE organization_id = $1 LIMIT 1`, [
          orgBId,
        ])
        .then((r) => r.rows);

      await migratorPool.query(
        `INSERT INTO items (organization_id, company_id, item_type, sku, name, hsn_sac_code, default_tax_rate_id)
         VALUES ($1, $2, 'GOODS', 'X-FK', 'Cross Tenant FK Item', '8481', $3)`,
        [orgBId, companyB!.id, gst18TaxRateAId],
      );
    } catch (err) {
      fkErr = err;
    }
    expect(fkErr).toBeDefined();
    expect(getPgErrorCode(fkErr)).toBe("23503");
  });

  it("7. honors company.financialYearStartMonth (July–June) in allocateDocumentNumber and getBalanceSheet", async () => {
    const [julCompany] = await withTenantTx(orgAId, (tx) =>
      tx
        .insert(companies)
        .values({
          organizationId: orgAId,
          name: "July FY Co",
          legalName: "July FY Co Pvt Ltd",
          financialYearStartMonth: 7,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: false, services: true },
        })
        .returning(),
    );

    const seqBefore = await withTenantTx(orgAId, (tx) =>
      allocateDocumentNumber(tx, {
        organizationId: orgAId,
        companyId: julCompany!.id,
        documentType: "SALES_INVOICE",
        documentDate: "2026-06-15",
      }),
    );
    const seqAfter = await withTenantTx(orgAId, (tx) =>
      allocateDocumentNumber(tx, {
        organizationId: orgAId,
        companyId: julCompany!.id,
        documentType: "SALES_INVOICE",
        documentDate: "2026-07-15",
      }),
    );

    expect(seqBefore.documentNumber).toBe("INV/25-26/0001");
    expect(seqBefore.financialYear).toBe("FY2025-26");
    expect(seqAfter.documentNumber).toBe("INV/26-27/0001");
    expect(seqAfter.financialYear).toBe("FY2026-27");

    const bsJune = await getBalanceSheet(ownerACtx, {
      companyId: julCompany!.id,
      asOfDate: "2026-06-15",
    });
    const bsJuly = await getBalanceSheet(ownerACtx, {
      companyId: julCompany!.id,
      asOfDate: "2026-07-15",
    });
    expect(bsJune.financialYear).toBe("FY2025-26");
    expect(bsJuly.financialYear).toBe("FY2026-27");
  });
});
