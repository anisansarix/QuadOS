import crypto from "node:crypto";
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
import { createParty, listTaxRates } from "@/modules/masters";
import { onboardOrganization } from "@/modules/platform";
import { createDraftPurchaseBill, postPurchaseBill, recordPaymentMade } from "@/modules/purchases";
import { getPartyAgingReport } from "@/modules/reports";
import {
  createDraftInvoice,
  listInvoicesPaginated,
  postSalesInvoice,
  recordPaymentReceipt,
} from "@/modules/sales";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb, withTenantTx } from "@/server/db";
import * as schema from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import { runIdempotencyKeysCleanup } from "@/server/jobs/handlers/cleanup-idempotency-keys";

describe("Step 6: Cursor pagination, point-in-time aging & idempotency cleanup (quados_test as quados_app)", () => {
  const runSuffix = crypto.randomBytes(4).toString("hex");
  const auth = createAuth(getDb());

  let ownerCtx: TenantContext;
  let orgId: string;
  let companyId: string;
  let branchId: string;
  let customerId: string;
  let vendorId: string;
  let gst18Id: string;
  let userId: string;

  beforeAll(async () => {
    const signUp = await auth.api.signUpEmail({
      body: {
        name: "Step6 Owner",
        email: `s6-owner-${runSuffix}@example.in`,
        password: "Password#1234",
      },
    });
    userId = signUp.user.id;
    const [sess] = await getDb()
      .select({ id: schema.authSessions.id })
      .from(schema.authSessions)
      .where(eq(schema.authSessions.userId, userId))
      .limit(1);

    const onboard = await onboardOrganization(
      { id: userId, email: signUp.user.email, name: signUp.user.name },
      sess!.id,
      {
        organizationName: `Step6 Org ${runSuffix}`,
        slug: `s6-org-${runSuffix}`,
        company: {
          name: "Step6 Co",
          legalName: "Step6 Co Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: {
          name: "Head Office",
          code: "HO",
          stateCode: "24",
          gstin: `24AABCS6789F1Z${computeGstinCheckDigit("24AABCS6789F1Z")}`,
        },
      },
    );
    orgId = onboard.organizationId;
    companyId = onboard.companyId;
    branchId = onboard.branchId;

    const ownerRole = SYSTEM_ROLES.find((r) => r.slug === "owner")!;
    ownerCtx = {
      user: { id: userId, email: signUp.user.email, name: signUp.user.name },
      organizationId: orgId,
      membershipId: onboard.membershipId,
      role: { id: crypto.randomUUID(), slug: "owner", name: "Owner" },
      permissions: ownerRole.permissions as readonly Permission[],
    };

    const rates = await listTaxRates(ownerCtx, { companyId });
    gst18Id = rates.find((r) => r.code === "GST_18")!.id;

    const cust = await createParty(ownerCtx, {
      companyId,
      partyType: "CUSTOMER",
      code: "CUST-S6",
      name: "Acme Buyer",
      gstin: `24AABCC6789F1Z${computeGstinCheckDigit("24AABCC6789F1Z")}`,
      stateCode: "24",
      paymentTermsDays: 10,
      isActive: true,
    });
    customerId = cust.id;

    const vend = await createParty(ownerCtx, {
      companyId,
      partyType: "VENDOR",
      code: "VEND-S6",
      name: "Beta Supplier",
      gstin: `24AABCV6789F1Z${computeGstinCheckDigit("24AABCV6789F1Z")}`,
      stateCode: "24",
      paymentTermsDays: 10,
      isActive: true,
    });
    vendorId = vend.id;
  });

  afterAll(async () => {
    const migratorPool = new Pool({ connectionString: testMigratorUrl });
    const adminDb = drizzle(migratorPool, { schema });
    try {
      await adminDb
        .delete(schema.paymentAllocations)
        .where(eq(schema.paymentAllocations.organizationId, orgId));
      await adminDb.delete(schema.payments).where(eq(schema.payments.organizationId, orgId));
      await adminDb
        .delete(schema.salesInvoiceLines)
        .where(eq(schema.salesInvoiceLines.organizationId, orgId));
      await adminDb
        .delete(schema.salesInvoices)
        .where(eq(schema.salesInvoices.organizationId, orgId));
      await adminDb
        .delete(schema.purchaseBillLines)
        .where(eq(schema.purchaseBillLines.organizationId, orgId));
      await adminDb
        .delete(schema.purchaseBills)
        .where(eq(schema.purchaseBills.organizationId, orgId));
      await adminDb
        .delete(schema.journalLines)
        .where(eq(schema.journalLines.organizationId, orgId));
      await adminDb
        .delete(schema.journalEntries)
        .where(eq(schema.journalEntries.organizationId, orgId));
      await adminDb
        .delete(schema.idempotencyKeys)
        .where(eq(schema.idempotencyKeys.organizationId, orgId));
      await adminDb
        .delete(schema.documentSequences)
        .where(eq(schema.documentSequences.organizationId, orgId));
      await adminDb.delete(schema.auditLogs).where(eq(schema.auditLogs.organizationId, orgId));
      await adminDb.delete(schema.parties).where(eq(schema.parties.organizationId, orgId));
      await adminDb.delete(schema.warehouses).where(eq(schema.warehouses.organizationId, orgId));
      await adminDb.delete(schema.branches).where(eq(schema.branches.organizationId, orgId));
      await adminDb.delete(schema.glAccounts).where(eq(schema.glAccounts.organizationId, orgId));
      await adminDb.delete(schema.taxRates).where(eq(schema.taxRates.organizationId, orgId));
      await adminDb
        .delete(schema.organizationMemberships)
        .where(eq(schema.organizationMemberships.organizationId, orgId));
      await adminDb.delete(schema.roles).where(eq(schema.roles.organizationId, orgId));
      await adminDb.delete(schema.companies).where(eq(schema.companies.organizationId, orgId));
      await adminDb.delete(schema.organizations).where(eq(schema.organizations.id, orgId));
      await adminDb.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
      await adminDb.delete(schema.authAccounts).where(eq(schema.authAccounts.userId, userId));
      await adminDb.delete(schema.authUsers).where(eq(schema.authUsers.id, userId));
    } finally {
      await migratorPool.end();
      await closeDbPool();
    }
  });

  it("1. Cursor pagination traverses 5 invoices with zero duplicates and respects filters", async () => {
    const dates = ["2026-04-05", "2026-04-06", "2026-04-07", "2026-04-08", "2026-04-09"];
    for (const d of dates) {
      await createDraftInvoice(ownerCtx, {
        companyId,
        branchId,
        customerId,
        invoiceDate: d,
        dueDate: d,
        placeOfSupplyStateCode: "24",
        lines: [
          {
            itemType: "SERVICE",
            description: `Service ${d}`,
            hsnSacCode: "998314",
            quantity: "1.0000",
            unitPrice: "100.0000",
            discountAmount: "0.0000",
            taxRateId: gst18Id,
          },
        ],
      });
    }

    const p1 = await listInvoicesPaginated(ownerCtx, { companyId, limit: 2 });
    expect(p1.items).toHaveLength(2);
    expect(p1.hasMore).toBe(true);

    const p2 = await listInvoicesPaginated(ownerCtx, {
      companyId,
      limit: 2,
      cursor: p1.nextCursor!,
    });
    expect(p2.items).toHaveLength(2);
    expect(p2.hasMore).toBe(true);

    const p3 = await listInvoicesPaginated(ownerCtx, {
      companyId,
      limit: 2,
      cursor: p2.nextCursor!,
    });
    expect(p3.items).toHaveLength(1);
    expect(p3.hasMore).toBe(false);

    const allIds = [...p1.items, ...p2.items, ...p3.items].map((i) => i.id);
    expect(new Set(allIds).size).toBe(5);

    const filtered = await listInvoicesPaginated(ownerCtx, {
      companyId,
      fromDate: "2026-04-06",
      toDate: "2026-04-08",
      search: "Acme",
    });
    expect(filtered.items).toHaveLength(3);
  });

  it("2. Point-in-time AR & AP aging reconstructs historical unpaid balances", async () => {
    const inv = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      customerId,
      invoiceDate: "2026-04-10",
      dueDate: "2026-04-20",
      placeOfSupplyStateCode: "24",
      lines: [
        {
          itemType: "SERVICE",
          description: "Historical AR service",
          hsnSacCode: "998314",
          quantity: "1.0000",
          unitPrice: "1000.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    const postedInv = await postSalesInvoice(ownerCtx, inv.id, `s6-ar-inv-${runSuffix}`);
    expect(postedInv.result.grandTotal).toBe("1180.0000");

    // Paid in full later on 2026-05-15 (so live balanceDue = 0)
    await recordPaymentReceipt(
      ownerCtx,
      {
        companyId,
        branchId,
        customerId,
        paymentDate: "2026-05-15",
        paymentMode: "BANK_TRANSFER",
        netAmount: "1180.0000",
        tdsAmount: "0.0000",
        allocations: [{ salesInvoiceId: inv.id, amount: "1180.0000" }],
      },
      `s6-ar-pay-${runSuffix}`,
    );

    const arApril = await getPartyAgingReport(ownerCtx, {
      companyId,
      direction: "AR",
      asOfDate: "2026-04-30",
    });
    expect(arApril.totals.totalOutstanding).toBe("1180.0000");
    expect(arApril.totals.days1To30).toBe("1180.0000");

    const arMay = await getPartyAgingReport(ownerCtx, {
      companyId,
      direction: "AR",
      asOfDate: "2026-05-20",
    });
    expect(arMay.totals.totalOutstanding).toBe("0.0000");

    // AP mirror
    const bill = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId,
      vendorId,
      billDate: "2026-04-10",
      dueDate: "2026-04-20",
      placeOfSupplyStateCode: "24",
      vendorBillNumber: `VB-S6-${runSuffix}`,
      tdsAmount: "0.0000",
      lines: [
        {
          itemType: "SERVICE",
          description: "Historical AP service",
          hsnSacCode: "998314",
          quantity: "1.0000",
          unitPrice: "1000.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postPurchaseBill(ownerCtx, bill.id, `s6-ap-bill-${runSuffix}`);

    await recordPaymentMade(
      ownerCtx,
      {
        companyId,
        branchId,
        vendorId,
        paymentDate: "2026-05-15",
        paymentMode: "BANK_TRANSFER",
        netAmount: "1180.0000",
        tdsAmount: "0.0000",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: bill.id, amount: "1180.0000" }],
      },
      `s6-ap-pay-${runSuffix}`,
    );

    const apApril = await getPartyAgingReport(ownerCtx, {
      companyId,
      direction: "AP",
      asOfDate: "2026-04-30",
    });
    expect(apApril.totals.totalOutstanding).toBe("1180.0000");
    expect(apApril.totals.days1To30).toBe("1180.0000");

    const apMay = await getPartyAgingReport(ownerCtx, {
      companyId,
      direction: "AP",
      asOfDate: "2026-05-20",
    });
    expect(apMay.totals.totalOutstanding).toBe("0.0000");
  });

  it("3. Expired idempotency keys re-execute fresh and scheduled cleanup prunes expired rows as quados_app", async () => {
    const expiredKey = `s6-exp-${runSuffix}`;
    const liveKey = `s6-live-${runSuffix}`;

    await withTenantTx(orgId, async (tx) => {
      await withIdempotency(tx, {
        organizationId: orgId,
        operation: "test.step6",
        idempotencyKey: expiredKey,
        payload: { n: 1 },
        ttlHours: 1,
        execute: async () => ({ result: { run: 1 } }),
      });
      await withIdempotency(tx, {
        organizationId: orgId,
        operation: "test.step6",
        idempotencyKey: liveKey,
        payload: { n: 1 },
        ttlHours: 24,
        execute: async () => ({ result: { run: 1 } }),
      });
    });

    // Backdate only the expired key
    const migratorPool = new Pool({ connectionString: testMigratorUrl });
    try {
      await migratorPool.query(
        `UPDATE idempotency_keys SET expires_at = now() - interval '2 hours' WHERE organization_id = $1 AND idempotency_key = $2`,
        [orgId, expiredKey],
      );
    } finally {
      await migratorPool.end();
    }

    // Expired key must NOT replay — it must execute fresh!
    const rerun = await withTenantTx(orgId, async (tx) =>
      withIdempotency(tx, {
        organizationId: orgId,
        operation: "test.step6",
        idempotencyKey: expiredKey,
        payload: { n: 1 },
        ttlHours: 24,
        execute: async () => ({ result: { run: 2 } }),
      }),
    );
    expect(rerun.replayed).toBe(false);
    expect(rerun.result).toEqual({ run: 2 });

    // Backdate again and verify SECURITY DEFINER cleanup deletes expired while preserving live
    const migratorPool2 = new Pool({ connectionString: testMigratorUrl });
    try {
      await migratorPool2.query(
        `UPDATE idempotency_keys SET expires_at = now() - interval '2 hours' WHERE organization_id = $1 AND idempotency_key = $2`,
        [orgId, expiredKey],
      );
    } finally {
      await migratorPool2.end();
    }

    const pruned = await runIdempotencyKeysCleanup();
    expect(pruned.deletedCount).toBeGreaterThanOrEqual(1);

    const remaining = await withTenantTx(orgId, async (tx) =>
      tx
        .select({ key: schema.idempotencyKeys.idempotencyKey })
        .from(schema.idempotencyKeys)
        .where(eq(schema.idempotencyKeys.organizationId, orgId)),
    );
    const keys = remaining.map((r) => r.key);
    expect(keys).not.toContain(expiredKey);
    expect(keys).toContain(liveKey);
  });
});
