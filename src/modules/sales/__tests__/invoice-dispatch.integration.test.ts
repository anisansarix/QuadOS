import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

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

import { createItem, createParty, listTaxRates } from "@/modules/masters";
import { listAuditLogs, onboardOrganization } from "@/modules/platform";
import {
  createDraftInvoice,
  downloadArchivedDispatchPdf,
  listInvoiceDispatches,
  postSalesInvoice,
  queueInvoiceEmailDispatch,
} from "@/modules/sales";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb, withTenantTx } from "@/server/db";
import * as schema from "@/server/db/schema";
import { authSessions, documentDispatches } from "@/server/db/schema";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/http/errors";
import { processSendInvoiceEmailJob } from "@/server/jobs/handlers/send-invoice-email";
import { startJobWorkers, stopJobWorkers } from "@/server/jobs/worker";
import { LocalStorageProvider } from "@/server/storage";

async function waitFor<T>(
  fn: () => Promise<T | null>,
  timeoutMs = 15_000,
  intervalMs = 250,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val !== null) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for pg-boss job completion`);
}

describe("Phase 5.3 pg-boss async invoice PDF archiving & email dispatch (quados_test)", () => {
  const migratorPool = new Pool({ connectionString: testMigratorUrl, max: 2 });
  const appDb = drizzle(new Pool({ connectionString: testAppUrl, max: 4 }), { schema });
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = `DispTest!${runSuffix}`;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];
  let tempStorageDir = "";

  let companyAId = "";
  let draftInvoiceId = "";
  let postedInvoiceId = "";
  let queuedDispatchId = "";
  let ownerACtx: TenantContext;
  let viewerACtx: TenantContext;
  let ownerBCtx: TenantContext;

  beforeAll(async () => {
    const dbCheck = await migratorPool.query<{ db_name: string }>(
      "SELECT current_database() AS db_name",
    );
    if (!(dbCheck.rows[0]?.db_name ?? "").endsWith("_test")) {
      throw new Error("Refusing to run integration tests against non-test database");
    }

    tempStorageDir = await mkdtemp(path.join(os.tmpdir(), "quados-dispatch-test-"));
    process.env.STORAGE_PROVIDER = "local";
    process.env.STORAGE_LOCAL_DIR = tempStorageDir;
    process.env.EMAIL_PROVIDER = "console";

    const resA = await auth.api.signUpEmail({
      body: { name: "Dispatch Owner A", email: `dispa-${runSuffix}@example.test`, password },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "Dispatch Owner B", email: `dispb-${runSuffix}@example.test`, password },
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
        organizationName: "Dispatch Org A",
        slug: `disp-a-${runSuffix}`,
        company: {
          name: "Dispatch Co A",
          legalName: "Dispatch Co A Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: false, services: true },
        },
        branch: { name: "HO A", code: "HOA", stateCode: "24" },
      },
    );

    const onboardB = await onboardOrganization(
      { id: resB.user.id, email: resB.user.email, name: resB.user.name },
      sessB!.id,
      {
        organizationName: "Dispatch Org B",
        slug: `disp-b-${runSuffix}`,
        company: {
          name: "Dispatch Co B",
          legalName: "Dispatch Co B LLP",
          financialYearStartMonth: 4,
          roundingMode: "exact_paise",
          moduleFlags: { inventory: false, services: true },
        },
        branch: { name: "HO B", code: "HOB", stateCode: "27" },
      },
    );

    companyAId = onboardA.companyId;
    createdOrgIds.push(onboardA.organizationId, onboardB.organizationId);

    const ownerPerms = SYSTEM_ROLES.find((r) => r.slug === "owner")!.permissions;
    const viewerPerms = SYSTEM_ROLES.find((r) => r.slug === "viewer")!.permissions;

    ownerACtx = {
      user: { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      organizationId: onboardA.organizationId,
      membershipId: onboardA.membershipId,
      role: { id: "", slug: "owner", name: "Owner" },
      permissions: ownerPerms as readonly Permission[],
    };
    viewerACtx = {
      ...ownerACtx,
      role: { id: "", slug: "viewer", name: "Viewer" },
      permissions: viewerPerms as readonly Permission[],
    };
    ownerBCtx = {
      user: { id: resB.user.id, email: resB.user.email, name: resB.user.name },
      organizationId: onboardB.organizationId,
      membershipId: onboardB.membershipId,
      role: { id: "", slug: "owner", name: "Owner" },
      permissions: ownerPerms as readonly Permission[],
    };

    const rates = await listTaxRates(ownerACtx, { companyId: companyAId });
    const gst18Id = rates.find((r) => r.code === "GST_18")!.id;

    const customer = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "CUSTOMER",
      code: "CUST-DISP",
      name: "Dispatch Client Pvt Ltd",
      stateCode: "27",
      email: "billing@dispatch-client.in",
      paymentTermsDays: 30,
      isActive: true,
    });

    const serviceItem = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "SERVICE",
      sku: "SRV-DISP",
      name: "Cloud ERP Subscription",
      hsnSacCode: "998314",
      unitOfMeasure: "MONTH",
      trackInventory: false,
      defaultTaxRateId: gst18Id,
      salePrice: "15000.0000",
      purchasePrice: "0.0000",
      isActive: true,
    });

    const draft = await createDraftInvoice(ownerACtx, {
      companyId: companyAId,
      branchId: onboardA.branchId,
      customerId: customer.id,
      invoiceDate: "2026-05-15",
      lines: [
        {
          itemId: serviceItem.id,
          itemType: "SERVICE",
          quantity: "1",
          unitPrice: "15000.00",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });
    draftInvoiceId = draft.id;

    const toPost = await createDraftInvoice(ownerACtx, {
      companyId: companyAId,
      branchId: onboardA.branchId,
      customerId: customer.id,
      invoiceDate: "2026-05-16",
      lines: [
        {
          itemId: serviceItem.id,
          itemType: "SERVICE",
          quantity: "1",
          unitPrice: "15000.00",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });
    postedInvoiceId = toPost.id;
    await postSalesInvoice(ownerACtx, postedInvoiceId, `disp-post-${runSuffix}`);
  });

  afterAll(async () => {
    await stopJobWorkers();
    const client = await migratorPool.connect();
    try {
      for (const orgId of createdOrgIds) {
        await client.query("DELETE FROM document_dispatches WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM audit_logs WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM idempotency_keys WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM document_sequences WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM sales_invoice_lines WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM sales_invoices WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM journal_lines WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM journal_entries WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM items WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM parties WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM tax_rates WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM gl_accounts WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM warehouses WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM branches WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM companies WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM organization_memberships WHERE organization_id = $1", [
          orgId,
        ]);
        await client.query("DELETE FROM roles WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM organizations WHERE id = $1", [orgId]);
      }
      for (const userId of createdUserIds) {
        await client.query("DELETE FROM auth_sessions WHERE user_id = $1", [userId]);
        await client.query("DELETE FROM auth_accounts WHERE user_id = $1", [userId]);
        await client.query("DELETE FROM auth_users WHERE id = $1", [userId]);
      }
    } finally {
      client.release();
      await migratorPool.end();
      await closeDbPool();
      if (tempStorageDir) {
        await rm(tempStorageDir, { recursive: true, force: true });
      }
    }
  });

  it("rejects queueing email dispatch on a DRAFT invoice", async () => {
    await expect(
      queueInvoiceEmailDispatch(
        ownerACtx,
        draftInvoiceId,
        { recipientEmail: "billing@dispatch-client.in" },
        `disp-draft-${runSuffix}`,
      ),
    ).rejects.toThrow(ConflictError);
  });

  it("queues idempotently, executes real pg-boss worker as quados_app, archives PDF, and writes audit logs", async () => {
    const key = `disp-queue-${runSuffix}`;
    const first = await queueInvoiceEmailDispatch(
      ownerACtx,
      postedInvoiceId,
      { recipientEmail: "billing@dispatch-client.in" },
      key,
    );
    expect(first.replayed).toBe(false);
    expect(first.result.status).toBe("QUEUED");
    expect(first.result.jobId).toBeTruthy();
    queuedDispatchId = first.result.id;

    // Idempotent replay does not enqueue a duplicate dispatch
    const replay = await queueInvoiceEmailDispatch(
      ownerACtx,
      postedInvoiceId,
      { recipientEmail: "billing@dispatch-client.in" },
      key,
    );
    expect(replay.replayed).toBe(true);
    expect(replay.result.id).toBe(queuedDispatchId);

    // Start real pg-boss worker strictly connected as quados_app
    await startJobWorkers();

    const completed = await waitFor(async () => {
      const rows = await listInvoiceDispatches(ownerACtx, postedInvoiceId);
      const match = rows.find((r) => r.id === queuedDispatchId);
      return match && match.status === "SENT" ? match : null;
    });

    expect(completed.status).toBe("SENT");
    expect(completed.providerMessageId).toMatch(/^console-/);
    expect(completed.emailProvider).toBe("console");
    expect(completed.storageProvider).toBe("local");
    expect(completed.storageKey?.startsWith(`orgs/${ownerACtx.organizationId}/`)).toBe(true);

    // Verify archived PDF bytes via downloadArchivedDispatchPdf
    const storage = new LocalStorageProvider(tempStorageDir);
    const archived = await downloadArchivedDispatchPdf(ownerACtx, queuedDispatchId, storage);
    expect(archived.buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(archived.buffer.byteLength).toBeGreaterThan(2048);

    const logs = await listAuditLogs(ownerACtx, { limit: 30, offset: 0 });
    expect(logs.entries.some((l) => l.action === "sales_invoice.email_queued")).toBe(true);
    expect(logs.entries.some((l) => l.action === "sales_invoice.emailed")).toBe(true);
  });

  it("enforces viewer RBAC denial and Org B cross-tenant RLS isolation", async () => {
    await expect(
      queueInvoiceEmailDispatch(
        viewerACtx,
        postedInvoiceId,
        { recipientEmail: "viewer@example.in" },
        `disp-viewer-${runSuffix}`,
      ),
    ).rejects.toThrow(ForbiddenError);

    await expect(listInvoiceDispatches(ownerBCtx, postedInvoiceId)).rejects.toThrow(NotFoundError);
    await expect(
      queueInvoiceEmailDispatch(
        ownerBCtx,
        postedInvoiceId,
        { recipientEmail: "attacker@example.in" },
        `disp-orgb-${runSuffix}`,
      ),
    ).rejects.toThrow(NotFoundError);
    await expect(downloadArchivedDispatchPdf(ownerBCtx, queuedDispatchId)).rejects.toThrow(
      NotFoundError,
    );
  });

  it("marks dispatch FAILED if enqueue throws and recovers stale PROCESSING leases only after lease expiry", async () => {
    // 1. Enqueue failure transitions row to FAILED instead of leaving it stranded in QUEUED
    await expect(
      queueInvoiceEmailDispatch(
        ownerACtx,
        postedInvoiceId,
        { recipientEmail: "retry@dispatch-client.in" },
        `disp-enq-fail-${runSuffix}`,
        undefined,
        {
          enqueue: async () => {
            throw new Error("Simulated pg-boss outage");
          },
        },
      ),
    ).rejects.toThrow("Simulated pg-boss outage");

    const afterFail = await listInvoiceDispatches(ownerACtx, postedInvoiceId);
    const failedRow = afterFail.find((r) => r.recipientEmail === "retry@dispatch-client.in");
    expect(failedRow).toBeTruthy();
    expect(failedRow!.status).toBe("FAILED");
    expect(failedRow!.errorMessage).toBe("Failed to enqueue background email job");

    // 2. Fresh PROCESSING row (< 5m) is skipped cleanly
    const leaseStart = new Date("2026-06-01T10:00:00.000Z");
    await withTenantTx(ownerACtx.organizationId, (tx) =>
      tx
        .update(documentDispatches)
        .set({ status: "PROCESSING", errorMessage: null, updatedAt: leaseStart })
        .where(eq(documentDispatches.id, failedRow!.id)),
    );

    const freshAttempt = await processSendInvoiceEmailJob(
      {
        organizationId: ownerACtx.organizationId,
        dispatchId: failedRow!.id,
        requestedByUserId: ownerACtx.user.id,
      },
      {
        now: () => new Date("2026-06-01T10:04:00.000Z"), // 4 min < 5 min lease
      },
    );
    expect(freshAttempt.status).toBe("SKIPPED");

    // 3. Stale PROCESSING row (>= 5m) is reclaimed and completed to SENT
    const storage = new LocalStorageProvider(tempStorageDir);
    const staleAttempt = await processSendInvoiceEmailJob(
      {
        organizationId: ownerACtx.organizationId,
        dispatchId: failedRow!.id,
        requestedByUserId: ownerACtx.user.id,
      },
      {
        storage,
        now: () => new Date("2026-06-01T10:06:00.000Z"), // 6 min >= 5 min lease
      },
    );
    expect(staleAttempt.status).toBe("SENT");

    const rowsAfterRecover = await listInvoiceDispatches(ownerACtx, postedInvoiceId);
    expect(rowsAfterRecover.find((r) => r.id === failedRow!.id)?.status).toBe("SENT");
  });
});
