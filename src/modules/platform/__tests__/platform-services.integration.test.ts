import { config as loadEnv } from "dotenv";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

loadEnv({ path: ".env.test.local", override: false, quiet: true });

// Ensure runtime db pool targets quados_test strictly (never quados_dev)
const testAppUrl = process.env.TEST_DATABASE_URL;
const testMigratorUrl = process.env.TEST_DATABASE_MIGRATION_URL;
if (!testAppUrl || !testMigratorUrl) {
  throw new Error("TEST_DATABASE_URL and TEST_DATABASE_MIGRATION_URL must be set.");
}
process.env.DATABASE_URL = testAppUrl;

import { computeGstinCheckDigit } from "@/lib/india";
import {
  createBranch,
  createWarehouse,
  listAuditLogs,
  listBranches,
  listCompanies,
  listMembersAndRoles,
  listUserOrganizations,
  onboardOrganization,
  switchActiveOrganization,
  updateBranch,
  updateCompanySettings,
  updateMember,
  updateMemberRole,
  updateMemberStatus,
  updateWarehouse,
} from "@/modules/platform";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb, withTenantTx } from "@/server/db";
import * as schema from "@/server/db/schema";
import {
  authSessions,
  branches,
  companies,
  organizationMemberships,
  roles,
  warehouses,
} from "@/server/db/schema";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";

function buildGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

describe("Phase 3.2 platform module services (quados_test as quados_app)", () => {
  const migratorPool = new Pool({ connectionString: testMigratorUrl, max: 2 });
  const appDb = drizzle(new Pool({ connectionString: testAppUrl, max: 4 }), { schema });
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = `PlatformTest!${runSuffix}`;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let userA: { id: string; email: string; name: string };
  let sessionAId = "";
  let userB: { id: string; email: string; name: string };
  let sessionBId = "";
  let userViewer: { id: string; email: string; name: string };

  let tradingOrgId = "";
  let tradingCompanyId = "";
  let tradingDefaultBranchId = "";
  let tradingWarehouseId = "";
  let tradingOwnerMembershipId = "";

  let servicesOrgId = "";
  let servicesCompanyId = "";

  let viewerMembershipId = "";
  let ownerRoleId = "";
  let viewerRoleId = "";

  let tradingOwnerCtx: TenantContext;
  let tradingViewerCtx: TenantContext;
  let servicesOwnerCtx: TenantContext;

  beforeAll(async () => {
    const dbCheck = await migratorPool.query<{ db_name: string }>(
      "SELECT current_database() AS db_name",
    );
    const dbName = dbCheck.rows[0]?.db_name ?? "";
    if (!dbName.endsWith("_test")) {
      throw new Error(`Refusing to run integration tests against non-test database: ${dbName}`);
    }

    const resA = await auth.api.signUpEmail({
      body: { name: "Trader Owner", email: `trader-${runSuffix}@example.test`, password },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "Agency Owner", email: `agency-${runSuffix}@example.test`, password },
    });
    const resV = await auth.api.signUpEmail({
      body: { name: "Viewer User", email: `viewer-${runSuffix}@example.test`, password },
    });

    userA = { id: resA.user.id, email: resA.user.email, name: resA.user.name };
    userB = { id: resB.user.id, email: resB.user.email, name: resB.user.name };
    userViewer = { id: resV.user.id, email: resV.user.email, name: resV.user.name };
    createdUserIds.push(userA.id, userB.id, userViewer.id);

    const [sessA] = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.userId, userA.id));
    const [sessB] = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.userId, userB.id));

    sessionAId = sessA!.id;
    sessionBId = sessB!.id;
  });

  afterAll(async () => {
    try {
      if (createdOrgIds.length > 0) {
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
        await migratorPool.query(`DELETE FROM tax_rates WHERE organization_id = ANY($1::uuid[])`, [
          createdOrgIds,
        ]);
        await migratorPool.query(
          `DELETE FROM gl_accounts WHERE organization_id = ANY($1::uuid[])`,
          [createdOrgIds],
        );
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

  it("1. atomically onboards Trading (with warehouse) and Services (without warehouse) orgs", async () => {
    const mhGstin = buildGstin("27ABCDE1234F1Z");

    const tradingResult = await onboardOrganization(userA, sessionAId, {
      organizationName: "Alpha Trading Org",
      slug: `alpha-trading-${runSuffix}`,
      company: {
        name: "Alpha Trading",
        legalName: "Alpha Trading Pvt Ltd",
        pan: "ABCDE1234F",
        financialYearStartMonth: 4,
        roundingMode: "nearest_rupee",
        moduleFlags: { inventory: true, services: false },
      },
      branch: {
        name: "Mumbai HO",
        code: "MUM",
        stateCode: "27",
        gstin: mhGstin,
        city: "Mumbai",
        pincode: "400001",
      },
    });
    tradingOrgId = tradingResult.organizationId;
    tradingCompanyId = tradingResult.companyId;
    tradingDefaultBranchId = tradingResult.branchId;
    tradingWarehouseId = tradingResult.warehouseId!;
    tradingOwnerMembershipId = tradingResult.membershipId;
    createdOrgIds.push(tradingOrgId);

    expect(tradingResult.warehouseId).toBeTruthy();

    const [sessAAfter] = await getDb()
      .select({ activeOrganizationId: authSessions.activeOrganizationId })
      .from(authSessions)
      .where(eq(authSessions.id, sessionAId));
    expect(sessAAfter?.activeOrganizationId).toBe(tradingOrgId);

    const servicesResult = await onboardOrganization(userB, sessionBId, {
      organizationName: "Beta Agency Org",
      slug: `beta-agency-${runSuffix}`,
      company: {
        name: "Beta Digital",
        legalName: "Beta Digital LLP",
        pan: "AAPFU0939F",
        financialYearStartMonth: 4,
        roundingMode: "exact_paise",
        moduleFlags: { inventory: false, services: true },
      },
      branch: {
        name: "Bengaluru Office",
        code: "BLR",
        stateCode: "29",
      },
    });
    servicesOrgId = servicesResult.organizationId;
    servicesCompanyId = servicesResult.companyId;
    createdOrgIds.push(servicesOrgId);

    expect(servicesResult.warehouseId).toBeNull();

    // Seed viewer membership in Trading Org for RBAC tests
    const rolesInTrading = await withTenantTx(tradingOrgId, async (tx) =>
      tx.select().from(roles).where(eq(roles.organizationId, tradingOrgId)),
    );
    expect(rolesInTrading).toHaveLength(6);

    ownerRoleId = rolesInTrading.find((r) => r.slug === "owner")!.id;
    viewerRoleId = rolesInTrading.find((r) => r.slug === "viewer")!.id;

    const [viewerMembership] = await withTenantTx(tradingOrgId, async (tx) =>
      tx
        .insert(organizationMemberships)
        .values({
          organizationId: tradingOrgId,
          userId: userViewer.id,
          roleId: viewerRoleId,
          status: "active",
        })
        .returning({ id: organizationMemberships.id }),
    );
    viewerMembershipId = viewerMembership!.id;

    const ownerPerms = SYSTEM_ROLES.find((r) => r.slug === "owner")!.permissions;
    const viewerPerms = SYSTEM_ROLES.find((r) => r.slug === "viewer")!.permissions;

    tradingOwnerCtx = {
      user: userA,
      organizationId: tradingOrgId,
      membershipId: tradingOwnerMembershipId,
      role: { id: ownerRoleId, slug: "owner", name: "Owner" },
      permissions: ownerPerms as readonly Permission[],
    };
    tradingViewerCtx = {
      user: userViewer,
      organizationId: tradingOrgId,
      membershipId: viewerMembershipId,
      role: { id: viewerRoleId, slug: "viewer", name: "Viewer" },
      permissions: viewerPerms as readonly Permission[],
    };
    servicesOwnerCtx = {
      user: userB,
      organizationId: servicesOrgId,
      membershipId: servicesResult.membershipId,
      role: { id: "", slug: "owner", name: "Owner" },
      permissions: ownerPerms as readonly Permission[],
    };

    const auditLogsTrading = await listAuditLogs(tradingOwnerCtx, { limit: 20, offset: 0 });
    expect(auditLogsTrading.entries.some((e) => e.action === "organization.created")).toBe(true);

    const warehousesInServices = await withTenantTx(servicesOrgId, async (tx) =>
      tx.select().from(warehouses).where(eq(warehouses.organizationId, servicesOrgId)),
    );
    expect(warehousesInServices).toHaveLength(0);
  });

  it("2. isolates organization switching and rejects non-member switching", async () => {
    const secondTradingOrg = await onboardOrganization(userA, sessionAId, {
      organizationName: "Alpha Secondary Org",
      slug: `alpha-secondary-${runSuffix}`,
      company: {
        name: "Alpha Two",
        legalName: "Alpha Two Pvt Ltd",
        financialYearStartMonth: 4,
        roundingMode: "nearest_rupee",
        moduleFlags: { inventory: true, services: true },
      },
      branch: {
        name: "Pune HO",
        code: "PNQ",
        stateCode: "27",
      },
    });
    createdOrgIds.push(secondTradingOrg.organizationId);

    const userAOrgs = await listUserOrganizations(userA.id);
    expect(userAOrgs.map((o) => o.organizationId).sort()).toEqual(
      [tradingOrgId, secondTradingOrg.organizationId].sort(),
    );

    await switchActiveOrganization(userA.id, sessionAId, tradingOrgId);
    const [afterSwitch] = await getDb()
      .select({ activeOrganizationId: authSessions.activeOrganizationId })
      .from(authSessions)
      .where(eq(authSessions.id, sessionAId));
    expect(afterSwitch?.activeOrganizationId).toBe(tradingOrgId);

    await expect(
      switchActiveOrganization(userA.id, sessionAId, servicesOrgId),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const [afterDenied] = await getDb()
      .select({ activeOrganizationId: authSessions.activeOrganizationId })
      .from(authSessions)
      .where(eq(authSessions.id, sessionAId));
    expect(afterDenied?.activeOrganizationId).toBe(tradingOrgId);
  });

  it("3. enforces RBAC fail-closed for viewer role across platform services", async () => {
    const companiesSeen = await listCompanies(tradingViewerCtx);
    expect(companiesSeen).toHaveLength(1);
    const branchesSeen = await listBranches(tradingViewerCtx);
    expect(branchesSeen).toHaveLength(1);

    await expect(
      updateCompanySettings(tradingViewerCtx, tradingCompanyId, { name: "No Access" }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      createBranch(tradingViewerCtx, {
        companyId: tradingCompanyId,
        name: "Unauthorized Branch",
        code: "NOPE",
        stateCode: "29",
        isDefault: false,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      createWarehouse(tradingViewerCtx, {
        companyId: tradingCompanyId,
        name: "Unauthorized WH",
        code: "NOPE",
        isDefault: false,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      updateMemberRole(tradingViewerCtx, tradingOwnerMembershipId, viewerRoleId),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(listAuditLogs(tradingViewerCtx, { limit: 10, offset: 0 })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("4. validates GSTIN checksum/state match and switches default branch atomically", async () => {
    const mhGstin = buildGstin("27ABCDE1234F1Z");
    const tamperedGstin = `${mhGstin.slice(0, 14)}${mhGstin.endsWith("0") ? "1" : "0"}`;

    await expect(
      createBranch(tradingOwnerCtx, {
        companyId: tradingCompanyId,
        name: "Bad Checksum",
        code: "BAD1",
        stateCode: "27",
        gstin: tamperedGstin,
        isDefault: false,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      createBranch(tradingOwnerCtx, {
        companyId: tradingCompanyId,
        name: "State Mismatch",
        code: "BAD2",
        stateCode: "29",
        gstin: mhGstin,
        isDefault: false,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const gjGstin = buildGstin("24ABCDE1234F1Z");
    const secondBranch = await createBranch(tradingOwnerCtx, {
      companyId: tradingCompanyId,
      name: "Ahmedabad Branch",
      code: "AMD",
      stateCode: "24",
      gstin: gjGstin,
      isDefault: true,
      isActive: true,
    });

    const allBranches = await withTenantTx(tradingOrgId, async (tx) =>
      tx.select().from(branches).where(eq(branches.companyId, tradingCompanyId)),
    );
    const defaults = allBranches.filter((b) => b.isDefault);
    expect(defaults).toHaveLength(1);
    expect(defaults[0]?.id).toBe(secondBranch.id);

    const oldDefault = allBranches.find((b) => b.id === tradingDefaultBranchId);
    expect(oldDefault?.isDefault).toBe(false);

    await expect(
      updateBranch(tradingOwnerCtx, secondBranch.id, { isActive: false }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Permit Indian GST state code '97' (Other Territory) per migration 0015
    const otherTerritoryBranch = await createBranch(tradingOwnerCtx, {
      companyId: tradingCompanyId,
      name: "Other Territory Desk",
      code: "OT97",
      stateCode: "97",
      isDefault: false,
      isActive: true,
    });
    expect(otherTerritoryBranch.stateCode).toBe("97");
  });

  it("5. protects last active owner and permits demotion once a second owner exists", async () => {
    await expect(
      updateMemberRole(tradingOwnerCtx, tradingOwnerMembershipId, viewerRoleId),
    ).rejects.toBeInstanceOf(ConflictError);

    await expect(
      updateMemberStatus(tradingOwnerCtx, tradingOwnerMembershipId, "suspended"),
    ).rejects.toBeInstanceOf(ConflictError);

    // Promote viewer to second owner
    await updateMemberRole(tradingOwnerCtx, viewerMembershipId, ownerRoleId);

    // Now demoting the original owner succeeds
    await updateMemberRole(tradingOwnerCtx, tradingOwnerMembershipId, viewerRoleId);

    const { members } = await listMembersAndRoles(tradingOwnerCtx);
    expect(members.find((m) => m.membershipId === viewerMembershipId)?.roleSlug).toBe("owner");
    expect(members.find((m) => m.membershipId === tradingOwnerMembershipId)?.roleSlug).toBe(
      "viewer",
    );

    // Block admin role from promoting self to owner or suspending an owner
    const allRoles = await withTenantTx(tradingOrgId, async (tx) =>
      tx.select().from(roles).where(eq(roles.organizationId, tradingOrgId)),
    );
    const adminRole = allRoles.find((r) => r.slug === "admin")!;
    const adminPerms = SYSTEM_ROLES.find((r) => r.slug === "admin")!.permissions;
    const tradingAdminCtx: TenantContext = {
      user: userA,
      organizationId: tradingOrgId,
      membershipId: tradingOwnerMembershipId,
      role: { id: adminRole.id, slug: "admin", name: "Admin" },
      permissions: adminPerms as readonly Permission[],
    };
    await expect(
      updateMemberRole(tradingAdminCtx, tradingOwnerMembershipId, ownerRoleId),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      updateMemberStatus(tradingAdminCtx, viewerMembershipId, "suspended"),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Atomic updateMember rollback: demote viewer back to viewer while suspending sole active owner
    await updateMemberRole(tradingOwnerCtx, tradingOwnerMembershipId, viewerRoleId);
    await expect(
      updateMember(tradingOwnerCtx, viewerMembershipId, {
        roleId: viewerRoleId,
        status: "suspended",
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    const { members: afterRollback } = await listMembersAndRoles(tradingOwnerCtx);
    expect(afterRollback.find((m) => m.membershipId === viewerMembershipId)?.roleId).toBe(
      ownerRoleId,
    );
    expect(afterRollback.find((m) => m.membershipId === viewerMembershipId)?.status).toBe("active");

    const logs = await listAuditLogs(tradingOwnerCtx, {
      action: "member.role_updated",
      limit: 10,
      offset: 0,
    });
    expect(logs.entries.length).toBeGreaterThanOrEqual(2);
  });

  it("6. isolates updates and audit logs across organizations (NotFoundError on foreign UUIDs)", async () => {
    await expect(
      updateCompanySettings(servicesOwnerCtx, tradingCompanyId, { name: "Cross-Tenant Hack" }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await expect(
      updateBranch(servicesOwnerCtx, tradingDefaultBranchId, { name: "Cross-Tenant Branch" }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await expect(
      updateWarehouse(servicesOwnerCtx, tradingWarehouseId, { name: "Cross-Tenant WH" }),
    ).rejects.toBeInstanceOf(NotFoundError);

    const [intactCompany] = await withTenantTx(tradingOrgId, async (tx) =>
      tx.select({ name: companies.name }).from(companies).where(eq(companies.id, tradingCompanyId)),
    );
    expect(intactCompany?.name).toBe("Alpha Trading");

    const servicesLogs = await listAuditLogs(servicesOwnerCtx, { limit: 50, offset: 0 });
    expect(servicesLogs.entries.every((e) => e.entityId !== tradingCompanyId)).toBe(true);
    expect(servicesCompanyId).toBeTruthy();
  });
});
