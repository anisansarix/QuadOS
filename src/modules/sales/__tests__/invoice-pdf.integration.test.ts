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
import {
  getCompanyPdfSettings,
  listAuditLogs,
  onboardOrganization,
  updateCompanyPdfSettings,
} from "@/modules/platform";
import { createDraftInvoice, generateSalesInvoicePdf, postSalesInvoice } from "@/modules/sales";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb } from "@/server/db";
import * as schema from "@/server/db/schema";
import { authSessions } from "@/server/db/schema";
import { NotFoundError } from "@/server/http/errors";

describe("Phase 4.2b PDF settings & binary GST invoice PDF (quados_test)", () => {
  const migratorPool = new Pool({ connectionString: testMigratorUrl, max: 2 });
  const appDb = drizzle(new Pool({ connectionString: testAppUrl, max: 4 }), { schema });
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = `PdfTest!${runSuffix}`;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let companyAId = "";
  let invoiceAId = "";
  let ownerACtx: TenantContext;
  let ownerBCtx: TenantContext;

  beforeAll(async () => {
    const dbCheck = await migratorPool.query<{ db_name: string }>(
      "SELECT current_database() AS db_name",
    );
    if (!(dbCheck.rows[0]?.db_name ?? "").endsWith("_test")) {
      throw new Error("Refusing to run integration tests against non-test database");
    }

    const resA = await auth.api.signUpEmail({
      body: { name: "PDF Owner A", email: `pdfa-${runSuffix}@example.test`, password },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "PDF Owner B", email: `pdfb-${runSuffix}@example.test`, password },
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
        organizationName: "PDF Org A",
        slug: `pdf-a-${runSuffix}`,
        company: {
          name: "PDF Co A",
          legalName: "PDF Co A Pvt Ltd",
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
        organizationName: "PDF Org B",
        slug: `pdf-b-${runSuffix}`,
        company: {
          name: "PDF Co B",
          legalName: "PDF Co B LLP",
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
    ownerACtx = {
      user: { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      organizationId: onboardA.organizationId,
      membershipId: onboardA.membershipId,
      role: { id: "", slug: "owner", name: "Owner" },
      permissions: ownerPerms as readonly Permission[],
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
      code: "CUST-PDF",
      name: "PDF Client Pvt Ltd",
      stateCode: "27",
      paymentTermsDays: 15,
      isActive: true,
    });

    const serviceItem = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "SERVICE",
      sku: "SRV-PDF",
      name: "Advisory Retainer",
      hsnSacCode: "998314",
      unitOfMeasure: "MONTH",
      trackInventory: false,
      defaultTaxRateId: gst18Id,
      salePrice: "10000.0000",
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
          unitPrice: "10000.00",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });
    invoiceAId = draft.id;
    await postSalesInvoice(ownerACtx, invoiceAId, `pdf-post-${runSuffix}`);
  });

  afterAll(async () => {
    try {
      if (createdOrgIds.length > 0) {
        const tables = [
          "sales_invoice_lines",
          "sales_invoices",
          "journal_lines",
          "journal_entries",
          "idempotency_keys",
          "document_sequences",
          "items",
          "parties",
          "tax_rates",
          "gl_accounts",
          "audit_logs",
          "organization_memberships",
          "warehouses",
          "branches",
          "companies",
          "roles",
        ];
        for (const t of tables) {
          await migratorPool.query(`DELETE FROM ${t} WHERE organization_id = ANY($1::uuid[])`, [
            createdOrgIds,
          ]);
        }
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

  it("1. persists validated company PDF settings, rejects invalid hex / remote logo URL, and logs audit event", async () => {
    await expect(
      updateCompanyPdfSettings(ownerACtx, companyAId, {
        accentColor: "not-a-hex",
      }),
    ).rejects.toThrow();

    await expect(
      updateCompanyPdfSettings(ownerACtx, companyAId, {
        logoDataUrl: "https://example.com/logo.png",
      }),
    ).rejects.toThrow();

    const updated = await updateCompanyPdfSettings(ownerACtx, companyAId, {
      accentColor: "#1E40AF",
      headerTitle: "TAX INVOICE",
      showUpiQr: true,
      upiId: "pdfcoa@upi",
      bankDetails: {
        bankName: "ICICI Bank",
        accountNumber: "1234567890",
        ifscCode: "ICIC0000123",
      },
    });
    expect(updated.accentColor).toBe("#1E40AF");
    expect(updated.upiId).toBe("pdfcoa@upi");

    const fetched = await getCompanyPdfSettings(ownerACtx, companyAId);
    expect(fetched.bankDetails?.ifscCode).toBe("ICIC0000123");

    const logs = await listAuditLogs(ownerACtx, {
      action: "company.pdf_settings_updated",
      limit: 10,
      offset: 0,
    });
    expect(logs.entries.length).toBeGreaterThanOrEqual(1);
  });

  it("2. generates valid %PDF- binary for Org A and rejects cross-tenant access from Org B", async () => {
    const { buffer, filename } = await generateSalesInvoicePdf(ownerACtx, invoiceAId);
    expect(filename).toBe("HOA-I-2627-0001.pdf");
    expect(buffer.byteLength).toBeGreaterThan(2048);
    expect(buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    await expect(generateSalesInvoicePdf(ownerBCtx, invoiceAId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});
