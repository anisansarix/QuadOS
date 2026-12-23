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
  cancelEinvoiceRecord,
  cancelEwayBillRecord,
  exportNicEinvoiceJson,
  exportNicEwayBillJson,
  getDocumentComplianceStatus,
  recordEinvoiceAcknowledgement,
  saveEwayBillDetails,
} from "@/modules/compliance";
import { createItem, createParty, listTaxRates } from "@/modules/masters";
import { listAuditLogs, onboardOrganization } from "@/modules/platform";
import { createDraftInvoice, generateSalesInvoicePdf, postSalesInvoice } from "@/modules/sales";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb } from "@/server/db";
import * as schema from "@/server/db/schema";
import { authSessions } from "@/server/db/schema";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/http/errors";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

describe("Phase 5.2 GST E-Invoice & E-Way Bill compliance integration (quados_test)", () => {
  const migratorPool = new Pool({ connectionString: testMigratorUrl, max: 2 });
  const appDb = drizzle(new Pool({ connectionString: testAppUrl, max: 4 }), { schema });
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = `CompTest!${runSuffix}`;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let companyAId = "";
  let draftInvoiceId = "";
  let postedInvoiceId = "";
  let ownerACtx: TenantContext;
  let viewerACtx: TenantContext;
  let ownerBCtx: TenantContext;

  const validIrn = "b".repeat(64);
  const validSignedQr = "eyJhbGciOiJSUzI1NiJ9.eyJpcnAiOiJ0ZXN0LXFyIn0.signature";

  beforeAll(async () => {
    const dbCheck = await migratorPool.query<{ db_name: string }>(
      "SELECT current_database() AS db_name",
    );
    if (!(dbCheck.rows[0]?.db_name ?? "").endsWith("_test")) {
      throw new Error("Refusing to run integration tests against non-test database");
    }

    const resA = await auth.api.signUpEmail({
      body: { name: "Compliance Owner A", email: `compa-${runSuffix}@example.test`, password },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "Compliance Owner B", email: `compb-${runSuffix}@example.test`, password },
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

    const supplierGstinA = makeValidGstin("24ABCDE1234F1Z");
    const buyerGstinA = makeValidGstin("27AAACT1234F1Z");

    const onboardA = await onboardOrganization(
      { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      sessA!.id,
      {
        organizationName: "Compliance Org A",
        slug: `comp-a-${runSuffix}`,
        company: {
          name: "Compliance Co A",
          legalName: "Compliance Co A Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: {
          name: "Ahmedabad HO",
          code: "AMD",
          stateCode: "24",
          gstin: supplierGstinA,
          addressLine1: "10 SG Highway",
          city: "Ahmedabad",
          pincode: "380001",
        },
      },
    );

    const onboardB = await onboardOrganization(
      { id: resB.user.id, email: resB.user.email, name: resB.user.name },
      sessB!.id,
      {
        organizationName: "Compliance Org B",
        slug: `comp-b-${runSuffix}`,
        company: {
          name: "Compliance Co B",
          legalName: "Compliance Co B LLP",
          financialYearStartMonth: 4,
          roundingMode: "exact_paise",
          moduleFlags: { inventory: false, services: true },
        },
        branch: { name: "Mumbai HO", code: "MUM", stateCode: "27" },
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
      code: "CUST-COMP",
      name: "Mumbai Enterprise Pvt Ltd",
      stateCode: "27",
      gstin: buyerGstinA,
      billingAddress: {
        line1: "42 Nariman Point",
        city: "Mumbai",
        state: "Maharashtra",
        pincode: "400021",
      },
      paymentTermsDays: 30,
      isActive: true,
    });

    const serviceItem = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "SERVICE",
      sku: "SRV-COMP",
      name: "Enterprise Implementation",
      hsnSacCode: "998314",
      unitOfMeasure: "LOT",
      trackInventory: false,
      defaultTaxRateId: gst18Id,
      salePrice: "60000.0000",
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
          unitPrice: "60000.00",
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
          unitPrice: "60000.00",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });
    postedInvoiceId = toPost.id;
    await postSalesInvoice(ownerACtx, postedInvoiceId, `comp-post-${runSuffix}`);
  });

  afterAll(async () => {
    const client = await migratorPool.connect();
    try {
      for (const orgId of createdOrgIds) {
        await client.query("DELETE FROM gst_eway_bills WHERE organization_id = $1", [orgId]);
        await client.query("DELETE FROM gst_einvoice_records WHERE organization_id = $1", [orgId]);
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
    }
  });

  it("rejects NIC export and IRN recording on DRAFT invoice, succeeds after posting", async () => {
    await expect(
      exportNicEinvoiceJson(ownerACtx, {
        documentType: "SALES_INVOICE",
        documentId: draftInvoiceId,
      }),
    ).rejects.toThrow(ConflictError);

    await expect(
      recordEinvoiceAcknowledgement(
        ownerACtx,
        {
          documentType: "SALES_INVOICE",
          documentId: draftInvoiceId,
          irn: validIrn,
          ackNumber: "122310004567890",
          ackDate: "2026-05-16T10:00:00.000Z",
          signedQrCode: validSignedQr,
          irpProvider: "MANUAL_NIC_PORTAL",
        },
        `comp-draft-irn-${runSuffix}`,
      ),
    ).rejects.toThrow(ConflictError);

    const exported = await exportNicEinvoiceJson(ownerACtx, {
      documentType: "SALES_INVOICE",
      documentId: postedInvoiceId,
    });
    expect(exported.filename).toMatch(/^nic-einvoice-v11-.*\.json$/);
    expect(exported.payload.Version).toBe("1.1");
    expect(exported.payload.DocDtls.Typ).toBe("INV");
    expect(exported.payload.SellerDtls.Pin).toBe(380001);
    expect(exported.payload.BuyerDtls.Pin).toBe(400021);
  });

  it("records IRN idempotently, rejects duplicate IRN, writes audit log, and generates QR PDF", async () => {
    const input = {
      documentType: "SALES_INVOICE" as const,
      documentId: postedInvoiceId,
      irn: validIrn,
      ackNumber: "122310004567890",
      ackDate: "2026-05-16T10:15:00.000Z",
      signedQrCode: validSignedQr,
      irpProvider: "MANUAL_NIC_PORTAL",
    };
    const key = `comp-irn-${runSuffix}`;
    const first = await recordEinvoiceAcknowledgement(ownerACtx, input, key);
    expect(first.replayed).toBe(false);
    expect(first.result.status).toBe("GENERATED");
    expect(first.result.irn).toBe(validIrn);

    // Idempotent replay with same key & payload returns same record
    const replay = await recordEinvoiceAcknowledgement(ownerACtx, input, key);
    expect(replay.replayed).toBe(true);
    expect(replay.result.id).toBe(first.result.id);

    // Duplicate IRN on a different posted invoice is rejected
    await postSalesInvoice(ownerACtx, draftInvoiceId, `comp-post2-${runSuffix}`);
    await expect(
      recordEinvoiceAcknowledgement(
        ownerACtx,
        { ...input, documentId: draftInvoiceId },
        `comp-irn-dup-${runSuffix}`,
      ),
    ).rejects.toThrow(ConflictError);

    const logs = await listAuditLogs(ownerACtx, { limit: 20, offset: 0 });
    expect(logs.entries.some((l) => l.action === "einvoice.recorded")).toBe(true);

    const pdf = await generateSalesInvoicePdf(ownerACtx, postedInvoiceId);
    expect(pdf.buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdf.buffer.byteLength).toBeGreaterThan(2048);
  });

  it("saves E-Way Bill transport + number, exports NIC EWB JSON, and cancels EWB & IRN cleanly", async () => {
    const saved = await saveEwayBillDetails(ownerACtx, {
      documentType: "SALES_INVOICE",
      documentId: postedInvoiceId,
      supplyType: "O",
      subSupplyType: "1",
      transportMode: "ROAD",
      distanceKm: 520,
      vehicleNumber: "GJ01AB1234",
      vehicleType: "REGULAR",
      ewayBillNumber: "123456789012",
      ewayBillDate: "2026-05-16T11:00:00.000Z",
      validUntil: "2026-05-19T18:29:00.000Z",
    });
    expect(saved.status).toBe("GENERATED");
    expect(saved.ewayBillNumber).toBe("123456789012");

    const ewbExport = await exportNicEwayBillJson(ownerACtx, {
      documentType: "SALES_INVOICE",
      documentId: postedInvoiceId,
    });
    expect(ewbExport.filename).toMatch(/^nic-eway-bill-.*\.json$/);
    expect(ewbExport.payload.transMode).toBe("1");
    expect(ewbExport.payload.transDistance).toBe(520);

    const cancelledEwb = await cancelEwayBillRecord(ownerACtx, {
      documentType: "SALES_INVOICE",
      documentId: postedInvoiceId,
      cancelReasonCode: "2",
      cancelRemarks: "Data entry mistake",
    });
    expect(cancelledEwb.status).toBe("CANCELLED");

    const cancelledIrn = await cancelEinvoiceRecord(ownerACtx, {
      documentType: "SALES_INVOICE",
      documentId: postedInvoiceId,
      cancelReasonCode: "3",
      cancelRemarks: "Order cancelled",
    });
    expect(cancelledIrn.status).toBe("CANCELLED");

    const logs = await listAuditLogs(ownerACtx, { limit: 30, offset: 0 });
    expect(logs.entries.some((l) => l.action === "eway_bill.saved")).toBe(true);
    expect(logs.entries.some((l) => l.action === "eway_bill.cancelled")).toBe(true);
    expect(logs.entries.some((l) => l.action === "einvoice.cancelled")).toBe(true);
  });

  it("enforces viewer RBAC denials and Org B cross-tenant RLS isolation", async () => {
    await expect(
      recordEinvoiceAcknowledgement(
        viewerACtx,
        {
          documentType: "SALES_INVOICE",
          documentId: postedInvoiceId,
          irn: "c".repeat(64),
          ackNumber: "999",
          ackDate: "2026-05-16T10:00:00.000Z",
          signedQrCode: validSignedQr,
          irpProvider: "MANUAL_NIC_PORTAL",
        },
        `comp-viewer-${runSuffix}`,
      ),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      saveEwayBillDetails(viewerACtx, {
        documentType: "SALES_INVOICE",
        documentId: postedInvoiceId,
        supplyType: "O",
        subSupplyType: "1",
        transportMode: "ROAD",
        distanceKm: 100,
        vehicleType: "REGULAR",
      }),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      getDocumentComplianceStatus(ownerBCtx, {
        documentType: "SALES_INVOICE",
        documentId: postedInvoiceId,
      }),
    ).rejects.toThrow(NotFoundError);

    await expect(
      exportNicEinvoiceJson(ownerBCtx, {
        documentType: "SALES_INVOICE",
        documentId: postedInvoiceId,
      }),
    ).rejects.toThrow(NotFoundError);
  });
});
