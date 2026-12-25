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
import { postOpeningBalanceJournal, postOpeningStock } from "@/modules/accounting";
import { createItem, createParty, listGlAccounts, listTaxRates } from "@/modules/masters";
import { onboardOrganization } from "@/modules/platform";
import {
  createDraftPurchaseBill,
  createPurchaseOrder,
  generatePurchaseOrderPdf,
  postPurchaseBill,
} from "@/modules/purchases";
import {
  formatBalanceSheetCsv,
  formatProfitAndLossCsv,
  getBalanceSheet,
  getProfitAndLoss,
} from "@/modules/reports";
import {
  createDraftCreditNote,
  createDraftInvoice,
  createQuotation,
  generateCreditNotePdf,
  generateQuotationPdf,
  postCreditNote,
  postSalesInvoice,
} from "@/modules/sales";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb } from "@/server/db";
import * as schema from "@/server/db/schema";
import { authSessions } from "@/server/db/schema";
import { NotFoundError } from "@/server/http/errors";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

describe("Phase 5.1 P&L, Balance Sheet (Indian FY split) & Commercial PDFs (quados_test as quados_app)", () => {
  const migratorPool = new Pool({ connectionString: testMigratorUrl, max: 2 });
  const appDb = drizzle(new Pool({ connectionString: testAppUrl, max: 4 }), { schema });
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = `FsTest!${runSuffix}`;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let orgAId = "";
  let companyAId = "";
  let branchAId = "";
  let warehouseAId = "";
  let orgBId = "";
  let companyBId = "";

  let ownerACtx: TenantContext;
  let ownerBCtx: TenantContext;

  let bankGlId = "";
  let customerId = "";
  let vendorId = "";
  let goodsItemId = "";
  let serviceItemId = "";
  let gst18Id = "";

  let quotationId = "";
  let creditNoteId = "";
  let purchaseOrderId = "";

  beforeAll(async () => {
    const dbCheck = await migratorPool.query<{ db_name: string }>(
      "SELECT current_database() AS db_name",
    );
    if (!(dbCheck.rows[0]?.db_name ?? "").endsWith("_test")) {
      throw new Error("Refusing to run integration tests against non-test database");
    }

    const resA = await auth.api.signUpEmail({
      body: { name: "FS Owner A", email: `fsa-${runSuffix}@example.test`, password },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "FS Owner B", email: `fsb-${runSuffix}@example.test`, password },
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
        organizationName: "FS Org A",
        slug: `fs-a-${runSuffix}`,
        company: {
          name: "FS Co A",
          legalName: "FS Co A Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: { name: "Ahmedabad HO", code: "AMD", stateCode: "24" },
      },
    );
    orgAId = onboardA.organizationId;
    companyAId = onboardA.companyId;
    branchAId = onboardA.branchId;
    warehouseAId = onboardA.warehouseId!;
    createdOrgIds.push(orgAId);

    const onboardB = await onboardOrganization(
      { id: resB.user.id, email: resB.user.email, name: resB.user.name },
      sessB!.id,
      {
        organizationName: "FS Org B",
        slug: `fs-b-${runSuffix}`,
        company: {
          name: "FS Co B",
          legalName: "FS Co B Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: { name: "Mumbai HO", code: "MUM", stateCode: "27" },
      },
    );
    orgBId = onboardB.organizationId;
    companyBId = onboardB.companyId;
    createdOrgIds.push(orgBId);

    const ownerRole = SYSTEM_ROLES.find((r) => r.slug === "owner")!;
    ownerACtx = {
      user: { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      organizationId: orgAId,
      membershipId: onboardA.membershipId,
      role: { id: crypto.randomUUID(), slug: "owner", name: "Owner" },
      permissions: ownerRole.permissions as readonly Permission[],
    };
    ownerBCtx = {
      user: { id: resB.user.id, email: resB.user.email, name: resB.user.name },
      organizationId: orgBId,
      membershipId: onboardB.membershipId,
      role: { id: crypto.randomUUID(), slug: "owner", name: "Owner" },
      permissions: ownerRole.permissions as readonly Permission[],
    };

    const gls = await listGlAccounts(ownerACtx, { companyId: companyAId });
    bankGlId = gls.find((g) => g.systemRole === "BANK")!.id;
    const taxes = await listTaxRates(ownerACtx, { companyId: companyAId });
    gst18Id = taxes.find((t) => t.code === "GST_18")!.id;

    const cust = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "CUSTOMER",
      code: "CUST-FS",
      name: "Mumbai B2B Buyer",
      gstin: makeValidGstin("27ABCDE1234F1Z"),
      stateCode: "27",
      paymentTermsDays: 30,
      isActive: true,
    });
    customerId = cust.id;

    const vend = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "VENDOR",
      code: "VEND-FS",
      name: "Gujarat Supplier",
      gstin: makeValidGstin("24ABCDE5678F1Z"),
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    vendorId = vend.id;

    const good = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "GOODS",
      sku: "FS-GEAR",
      name: "Precision Gear",
      hsnSacCode: "8483",
      unitOfMeasure: "NOS",
      trackInventory: true,
      defaultTaxRateId: gst18Id,
      salePrice: "300.0000",
      purchasePrice: "100.0000",
      isActive: true,
    });
    goodsItemId = good.id;

    const srv = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "SERVICE",
      sku: "FS-SRV",
      name: "Advisory Service",
      hsnSacCode: "998314",
      unitOfMeasure: "JOB",
      trackInventory: false,
      defaultTaxRateId: gst18Id,
      salePrice: "10000.0000",
      purchasePrice: "0.0000",
      isActive: true,
    });
    serviceItemId = srv.id;
  });

  afterAll(async () => {
    try {
      for (const orgId of createdOrgIds) {
        await migratorPool.query('DELETE FROM "purchase_bill_lines" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "purchase_bills" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "purchase_order_lines" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "purchase_orders" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "credit_note_lines" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "credit_notes" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "sales_invoice_lines" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "sales_invoices" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "quotation_lines" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "quotations" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "stock_ledger_entries" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "stock_balances" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "journal_lines" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "journal_entries" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "idempotency_keys" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "document_sequences" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "items" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "parties" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "tax_rates" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "gl_accounts" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "warehouses" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "branches" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "companies" WHERE organization_id = $1', [orgId]);
        await migratorPool.query(
          'DELETE FROM "organization_memberships" WHERE organization_id = $1',
          [orgId],
        );
        await migratorPool.query('DELETE FROM "roles" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "audit_logs" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "organizations" WHERE id = $1', [orgId]);
      }
      for (const userId of createdUserIds) {
        await migratorPool.query('DELETE FROM "auth_sessions" WHERE user_id = $1', [userId]);
        await migratorPool.query('DELETE FROM "auth_accounts" WHERE user_id = $1', [userId]);
        await migratorPool.query('DELETE FROM "auth_users" WHERE id = $1', [userId]);
      }
    } finally {
      await migratorPool.end();
      await closeDbPool();
    }
  });

  it("1. Indian FY-aware P&L & Balance Sheet identity (Prior FY profit vs Current FY Net Profit, balanced equation, CSVs)", async () => {
    await postOpeningBalanceJournal(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        entryDate: "2026-03-01",
        autoBalanceWithEquity: true,
        lines: [{ glAccountId: bankGlId, debit: "200000.0000", credit: "0.0000" }],
      },
      `fs-ob-gl-${runSuffix}`,
    );

    await postOpeningStock(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        entryDate: "2026-04-01",
        lines: [
          {
            warehouseId: warehouseAId,
            itemId: goodsItemId,
            quantity: "10",
            unitCost: "100.0000",
          },
        ],
      },
      `fs-ob-stk-${runSuffix}`,
    );

    // Prior FY (FY2025-26) service invoice: ₹10,000 + 18% IGST
    const priorInv = await createDraftInvoice(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      customerId,
      invoiceDate: "2026-03-15",
      dueDate: "2026-04-15",
      lines: [
        {
          itemId: serviceItemId,
          itemType: "SERVICE",
          quantity: "1",
          unitPrice: "10000.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    await postSalesInvoice(ownerACtx, priorInv.id, `fs-prior-inv-${runSuffix}`);

    // Current FY Purchase Bill: 10 units @ ₹200 -> weighted-avg ₹150
    const bill = await createDraftPurchaseBill(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      warehouseId: warehouseAId,
      vendorId,
      vendorBillNumber: "FS-VB-1",
      billDate: "2026-05-10",
      tdsAmount: "0.0000",
      lines: [
        {
          itemId: goodsItemId,
          itemType: "GOODS",
          quantity: "10",
          unitPrice: "200.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    await postPurchaseBill(ownerACtx, bill.id, `fs-bill-${runSuffix}`);

    // Current FY Sales Invoice: 5 units @ ₹300 (COGS = 5 * 150 = ₹750)
    const currInv = await createDraftInvoice(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      warehouseId: warehouseAId,
      customerId,
      invoiceDate: "2026-05-15",
      dueDate: "2026-06-15",
      lines: [
        {
          itemId: goodsItemId,
          itemType: "GOODS",
          quantity: "5",
          unitPrice: "300.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    await postSalesInvoice(ownerACtx, currInv.id, `fs-curr-inv-${runSuffix}`);

    // Non-restocking Credit Note: ₹100 + 18% IGST
    const cn = await createDraftCreditNote(ownerACtx, {
      salesInvoiceId: currInv.id,
      creditNoteDate: "2026-05-20",
      reason: "Price adjustment",
      restockItems: false,
      lines: [
        {
          salesInvoiceLineId: currInv.lines[0]!.id,
          quantity: "1",
          unitPrice: "100.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    creditNoteId = cn.id;
    await postCreditNote(ownerACtx, cn.id, `fs-cn-${runSuffix}`);

    // Quotation & Purchase Order for PDF tests
    const q = await createQuotation(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      customerId,
      quotationDate: "2026-05-22",
      lines: [
        {
          itemId: goodsItemId,
          itemType: "GOODS",
          quantity: "2",
          unitPrice: "300.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    quotationId = q.id;

    const po = await createPurchaseOrder(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      warehouseId: warehouseAId,
      vendorId,
      orderDate: "2026-05-22",
      lines: [
        {
          itemId: goodsItemId,
          itemType: "GOODS",
          quantity: "3",
          unitPrice: "150.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    purchaseOrderId = po.id;

    const pnl = await getProfitAndLoss(ownerACtx, {
      companyId: companyAId,
      fromDate: "2026-04-01",
      toDate: "2026-05-31",
    });
    expect(pnl.totalOperatingRevenue).toBe("1400.0000"); // 1500 - 100
    expect(pnl.totalDirectExpenses).toBe("750.0000"); // 5 * 150
    expect(pnl.grossProfit).toBe("650.0000");
    expect(pnl.netProfit).toBe("650.0000");

    const bs = await getBalanceSheet(ownerACtx, {
      companyId: companyAId,
      asOfDate: "2026-05-31",
    });
    expect(bs.financialYear).toBe("FY2026-27");
    expect(bs.currentFyStartDate).toBe("2026-04-01");
    expect(bs.priorPeriodsEarnings).toBe("10000.0000");
    expect(bs.currentFyNetProfit).toBe(pnl.netProfit);
    expect(bs.isBalanced).toBe(true);
    expect(bs.difference).toBe("0.0000");
    expect(bs.totalAssets).toBe(bs.totalLiabilitiesAndEquity);

    const pnlCsv = formatProfitAndLossCsv(pnl);
    const bsCsv = formatBalanceSheetCsv(bs);
    expect(pnlCsv).toContain("Summary,,Gross Profit,650.0000");
    expect(pnlCsv).toContain(",650.0000");
    expect(bsCsv).toContain("Prior Periods Retained Earnings");
    expect(bsCsv).toContain(",10000.0000");
  });

  it("2. Authenticated commercial PDFs (Quotation, Credit Note, PO) & cross-tenant isolation", async () => {
    const [qPdf, cnPdf, poPdf] = await Promise.all([
      generateQuotationPdf(ownerACtx, quotationId),
      generateCreditNotePdf(ownerACtx, creditNoteId),
      generatePurchaseOrderPdf(ownerACtx, purchaseOrderId),
    ]);

    for (const pdf of [qPdf, cnPdf, poPdf]) {
      expect(pdf.buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");
      expect(pdf.buffer.byteLength).toBeGreaterThan(2000);
    }

    // Org B cannot generate Org A's PDFs or view Org A's statements
    await expect(generateQuotationPdf(ownerBCtx, quotationId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(generateCreditNotePdf(ownerBCtx, creditNoteId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
    await expect(generatePurchaseOrderPdf(ownerBCtx, purchaseOrderId)).rejects.toBeInstanceOf(
      NotFoundError,
    );

    const orgBPnl = await getProfitAndLoss(ownerBCtx, {
      companyId: companyBId,
      fromDate: "2026-04-01",
      toDate: "2026-05-31",
    });
    expect(orgBPnl.totalIncome).toBe("0.0000");
    expect(orgBPnl.totalExpenses).toBe("0.0000");

    const orgBBs = await getBalanceSheet(ownerBCtx, {
      companyId: companyBId,
      asOfDate: "2026-05-31",
    });
    expect(orgBBs.totalAssets).toBe("0.0000");
    expect(orgBBs.isBalanced).toBe(true);
  });
});
