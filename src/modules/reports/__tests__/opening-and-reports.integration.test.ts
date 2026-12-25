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
import {
  listOpeningVouchers,
  postOpeningBalanceJournal,
  postOpeningStock,
} from "@/modules/accounting";
import { createItem, createParty, listGlAccounts, listTaxRates } from "@/modules/masters";
import { onboardOrganization } from "@/modules/platform";
import { createDraftPurchaseBill, postPurchaseBill, recordPaymentMade } from "@/modules/purchases";
import {
  formatGstSalesRegisterCsv,
  getGlAccountLedger,
  getGstPurchaseRegister,
  getGstSalesRegister,
  getPartyAgingReport,
  getPartyLedger,
  getStockLedger,
  getStockSummary,
  getTrialBalance,
} from "@/modules/reports";
import {
  createDraftCreditNote,
  createDraftInvoice,
  postCreditNote,
  postSalesInvoice,
  recordPaymentReceipt,
} from "@/modules/sales";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb } from "@/server/db";
import * as schema from "@/server/db/schema";
import { authSessions } from "@/server/db/schema";
import { ForbiddenError } from "@/server/http/errors";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

describe("Phase 4.4a Opening Balances & Reports integrity (quados_test as quados_app)", () => {
  const migratorPool = new Pool({ connectionString: testMigratorUrl, max: 2 });
  const appDb = drizzle(new Pool({ connectionString: testAppUrl, max: 4 }), { schema });
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = `RepTest!${runSuffix}`;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let orgAId = "";
  let companyAId = "";
  let branchAId = "";
  let warehouseAId = "";
  let orgBId = "";
  let companyBId = "";

  let ownerACtx: TenantContext;
  let viewerACtx: TenantContext;
  let ownerBCtx: TenantContext;

  let bankGlId = "";
  let arGlId = "";
  let inventoryGlId = "";
  let customerB2BId = "";
  let customerFormulaId = "";
  let vendorId = "";
  let goodsItemId = "";
  let gst18Id = "";

  beforeAll(async () => {
    const dbCheck = await migratorPool.query<{ db_name: string }>(
      "SELECT current_database() AS db_name",
    );
    if (!(dbCheck.rows[0]?.db_name ?? "").endsWith("_test")) {
      throw new Error("Refusing to run integration tests against non-test database");
    }

    const resA = await auth.api.signUpEmail({
      body: { name: "Rep Owner A", email: `repa-${runSuffix}@example.test`, password },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "Rep Owner B", email: `repb-${runSuffix}@example.test`, password },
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
        organizationName: "Reports Org A",
        slug: `rep-a-${runSuffix}`,
        company: {
          name: "Reports Co A",
          legalName: "Reports Co A Pvt Ltd",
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
        organizationName: "Reports Org B",
        slug: `rep-b-${runSuffix}`,
        company: {
          name: "Reports Co B",
          legalName: "Reports Co B Pvt Ltd",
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
    const viewerRole = SYSTEM_ROLES.find((r) => r.slug === "viewer")!;

    ownerACtx = {
      user: { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      organizationId: orgAId,
      membershipId: onboardA.membershipId,
      role: { id: crypto.randomUUID(), slug: "owner", name: "Owner" },
      permissions: ownerRole.permissions as readonly Permission[],
    };
    viewerACtx = {
      ...ownerACtx,
      role: { id: crypto.randomUUID(), slug: "viewer", name: "Viewer" },
      permissions: viewerRole.permissions as readonly Permission[],
    };
    ownerBCtx = {
      user: { id: resB.user.id, email: resB.user.email, name: resB.user.name },
      organizationId: orgBId,
      membershipId: onboardB.membershipId,
      role: { id: crypto.randomUUID(), slug: "owner", name: "Owner" },
      permissions: ownerRole.permissions as readonly Permission[],
    };

    const accounts = await listGlAccounts(ownerACtx, { companyId: companyAId });
    bankGlId = accounts.find((a) => a.systemRole === "BANK")!.id;
    arGlId = accounts.find((a) => a.systemRole === "AR")!.id;
    inventoryGlId = accounts.find((a) => a.systemRole === "INVENTORY")!.id;

    const taxes = await listTaxRates(ownerACtx, { companyId: companyAId });
    gst18Id = taxes.find((t) => t.code === "GST_18")!.id;

    const custB2B = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "CUSTOMER",
      code: "CUST-B2B",
      name: "Mumbai Enterprise Ltd",
      gstin: makeValidGstin("27ABCDE1234F1Z"),
      stateCode: "27",
      paymentTermsDays: 30,
      isActive: true,
    });
    customerB2BId = custB2B.id;

    const custFormula = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "CUSTOMER",
      code: "CUST-B2CS",
      name: `=CMD("calc") Trader`,
      stateCode: "24",
      paymentTermsDays: 0,
      isActive: true,
    });
    customerFormulaId = custFormula.id;

    const vendor = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "VENDOR",
      code: "VEND-GJ",
      name: "Gujarat Raw Materials",
      gstin: makeValidGstin("24ABCDE9999F1Z"),
      stateCode: "24",
      defaultTdsSection: "194C",
      defaultTdsRate: "2.00",
      paymentTermsDays: 30,
      isActive: true,
    });
    vendorId = vendor.id;

    const item = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "GOODS",
      sku: "MOTOR-01",
      name: "Industrial Motor",
      hsnSacCode: "8501",
      unitOfMeasure: "NOS",
      trackInventory: true,
      defaultTaxRateId: gst18Id,
      salePrice: "300.0000",
      purchasePrice: "200.0000",
      isActive: true,
    });
    goodsItemId = item.id;
  });

  afterAll(async () => {
    try {
      for (const orgId of createdOrgIds) {
        await migratorPool.query('DELETE FROM "payment_allocations" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "payments" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "debit_note_lines" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "debit_notes" WHERE organization_id = $1', [orgId]);
        await migratorPool.query('DELETE FROM "purchase_bill_lines" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "purchase_bills" WHERE organization_id = $1', [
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

  it("1. Opening Balances (OB seq), Opening Stock, independent INV sequence, balanced Trial Balance & exact INVENTORY GL == Stock Summary", async () => {
    const obKey1 = `ob-gl-${runSuffix}`;
    const ob1 = await postOpeningBalanceJournal(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        entryDate: "2026-04-01",
        autoBalanceWithEquity: true,
        lines: [
          { glAccountId: bankGlId, debit: "500000.0000", credit: "0.0000" },
          {
            glAccountId: arGlId,
            partyId: customerB2BId,
            debit: "25000.0000",
            credit: "0.0000",
            description: "Opening receivable",
          },
        ],
      },
      obKey1,
    );
    expect(ob1.replayed).toBe(false);
    expect(ob1.result.voucherNumber).toBe("OB/26-27/0001");
    expect(ob1.result.totalDebit).toBe("525000.0000");
    expect(ob1.result.totalCredit).toBe("525000.0000");

    const ob1Replay = await postOpeningBalanceJournal(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        entryDate: "2026-04-01",
        autoBalanceWithEquity: true,
        lines: [
          { glAccountId: bankGlId, debit: "500000.0000", credit: "0.0000" },
          {
            glAccountId: arGlId,
            partyId: customerB2BId,
            debit: "25000.0000",
            credit: "0.0000",
            description: "Opening receivable",
          },
        ],
      },
      obKey1,
    );
    expect(ob1Replay.replayed).toBe(true);

    const obStock = await postOpeningStock(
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
      `ob-stock-${runSuffix}`,
    );
    expect(obStock.result.voucherNumber).toBe("OB/26-27/0002");
    expect(obStock.result.totalValue).toBe("1000.0000");

    const vouchers = await listOpeningVouchers(ownerACtx, companyAId);
    expect(vouchers).toHaveLength(2);

    // Purchase Bill: 10 units @ ₹200 + 18% intra-state GST -> avg cost = ₹150 (20 units, ₹3,000)
    const bill = await createDraftPurchaseBill(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      warehouseId: warehouseAId,
      vendorId,
      vendorBillNumber: "V-001",
      billDate: "2026-04-10",
      dueDate: "2026-05-10",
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
    await postPurchaseBill(ownerACtx, bill.id, `rep-bill-${runSuffix}`);

    // Pay vendor with 194C payment-time TDS
    await recordPaymentMade(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        vendorId,
        paymentDate: "2026-04-15",
        paymentMode: "BANK_TRANSFER",
        netAmount: "2320.0000",
        tdsAmount: "40.0000",
        tdsSection: "194C",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: bill.id, amount: "2360.0000" }],
      },
      `rep-pay-made-${runSuffix}`,
    );

    // Sales Invoice (B2B Inter-State): 5 units @ ₹300 + 18% IGST = ₹1,770 -> INV/26-27/0001!
    const inv1 = await createDraftInvoice(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      warehouseId: warehouseAId,
      customerId: customerB2BId,
      invoiceDate: "2026-04-12",
      dueDate: "2026-05-12",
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
    const postedInv1 = await postSalesInvoice(ownerACtx, inv1.id, `rep-inv1-${runSuffix}`);
    expect(postedInv1.result.invoiceNumber).toBe("AMD-I/2627/0001"); // OB never consumed invoice seq!

    // Credit Note (non-restocking, price adjustment) against inv1
    const cn1 = await createDraftCreditNote(ownerACtx, {
      salesInvoiceId: inv1.id,
      creditNoteDate: "2026-04-14",
      reason: "Discount adjustment",
      restockItems: false,
      lines: [
        {
          itemId: goodsItemId,
          itemType: "GOODS",
          quantity: "1",
          unitPrice: "100.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    await postCreditNote(ownerACtx, cn1.id, `rep-cn1-${runSuffix}`);

    // Receipt with TDS 194J on remaining balance (1770 - 118 = 1652)
    await recordPaymentReceipt(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        customerId: customerB2BId,
        paymentDate: "2026-04-20",
        paymentMode: "BANK_TRANSFER",
        netAmount: "1552.0000",
        tdsAmount: "100.0000",
        tdsSection: "194J",
        allocations: [{ salesInvoiceId: inv1.id, amount: "1652.0000" }],
      },
      `rep-rcpt-${runSuffix}`,
    );

    const tb = await getTrialBalance(ownerACtx, {
      companyId: companyAId,
      fromDate: "2026-04-01",
      toDate: "2026-04-30",
    });
    expect(tb.isBalanced).toBe(true);
    expect(tb.totalClosingDebit).toBe(tb.totalClosingCredit);

    const invGlRow = tb.rows.find((r) => r.systemRole === "INVENTORY")!;
    const stockSummary = await getStockSummary(ownerACtx, { companyId: companyAId });
    expect(stockSummary.totalQty).toBe("15.0000");
    expect(stockSummary.totalValuation).toBe("2250.0000");
    expect(invGlRow.closingDebit).toBe(stockSummary.totalValuation);

    const glLedger = await getGlAccountLedger(ownerACtx, {
      companyId: companyAId,
      glAccountId: inventoryGlId,
      fromDate: "2026-04-01",
      toDate: "2026-04-30",
    });
    expect(glLedger.closingBalance).toBe("2250.0000");
    expect(glLedger.closingBalanceType).toBe("Dr");

    const stockLedger = await getStockLedger(ownerACtx, {
      companyId: companyAId,
      itemId: goodsItemId,
      limit: 200,
    });
    expect(stockLedger.rows.length).toBeGreaterThanOrEqual(3);
  });

  it("2. Party Ledger chronological balance & AR/AP Aging buckets (current, 1-30, 31-60, 61-90, 90+)", async () => {
    const ledger = await getPartyLedger(ownerACtx, {
      companyId: companyAId,
      partyId: customerB2BId,
      fromDate: "2026-04-01",
      toDate: "2026-04-30",
    });
    // Opening AR 25,000 + Inv 1,770 - CN 118 - Receipt 1,652 = 25,000 Dr
    expect(ledger.entries.length).toBeGreaterThanOrEqual(4);
    expect(ledger.closingBalance).toBe("25000.0000");
    expect(ledger.closingBalanceType).toBe("Dr");

    // Seed open AR invoices across aging buckets as of 2026-08-01
    const agingSpecs = [
      { date: "2026-07-25", due: "2026-08-10", price: "100.0000" }, // current (118)
      { date: "2026-06-15", due: "2026-07-17", price: "200.0000" }, // 15 days overdue (236)
      { date: "2026-05-15", due: "2026-06-17", price: "300.0000" }, // 45 days overdue (354)
      { date: "2026-04-15", due: "2026-05-18", price: "400.0000" }, // 75 days overdue (472)
      { date: "2026-04-01", due: "2026-04-03", price: "500.0000" }, // 120 days overdue (590)
    ];
    for (let i = 0; i < agingSpecs.length; i++) {
      const s = agingSpecs[i]!;
      const inv = await createDraftInvoice(ownerACtx, {
        companyId: companyAId,
        branchId: branchAId,
        customerId: customerFormulaId,
        invoiceDate: s.date,
        dueDate: s.due,
        lines: [
          {
            itemType: "SERVICE",
            description: `Aging bucket ${i}`,
            hsnSacCode: "998314",
            quantity: "1",
            unitPrice: s.price,
            discountAmount: "0.0000",
            taxRateId: gst18Id,
          },
        ],
      });
      await postSalesInvoice(ownerACtx, inv.id, `age-ar-${i}-${runSuffix}`);
    }

    const arAging = await getPartyAgingReport(ownerACtx, {
      companyId: companyAId,
      direction: "AR",
      asOfDate: "2026-08-01",
    });
    const row = arAging.rows.find((r) => r.partyId === customerFormulaId)!;
    expect(row.current).toBe("118.0000");
    expect(row.days1To30).toBe("236.0000");
    expect(row.days31To60).toBe("354.0000");
    expect(row.days61To90).toBe("472.0000");
    expect(row.days90Plus).toBe("590.0000");
    expect(row.totalOutstanding).toBe("1770.0000");

    // Seed an open AP bill due 10 days before 2026-08-01
    const apBill = await createDraftPurchaseBill(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      vendorId,
      vendorBillNumber: "V-AGE-01",
      billDate: "2026-07-01",
      dueDate: "2026-07-22",
      tdsAmount: "0.0000",
      lines: [
        {
          itemType: "SERVICE",
          description: "AP Aging Service",
          hsnSacCode: "998314",
          quantity: "1",
          unitPrice: "1000.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postPurchaseBill(ownerACtx, apBill.id, `age-ap-${runSuffix}`);

    const apAging = await getPartyAgingReport(ownerACtx, {
      companyId: companyAId,
      direction: "AP",
      asOfDate: "2026-08-01",
    });
    expect(apAging.totals.days1To30).toBe("1180.0000");
  });

  it("3. GST Sales (B2B/B2CS/B2CL/CDNR) & Purchase Registers, TDS Summary, and Formula-Safe CSV Export", async () => {
    // Seed an unregistered inter-state B2CL invoice (> ₹2.5L)
    const custInterUnreg = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "CUSTOMER",
      code: "CUST-B2CL",
      name: "Delhi Individual Buyer",
      stateCode: "07",
      paymentTermsDays: 0,
      isActive: true,
    });
    const b2clInv = await createDraftInvoice(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      customerId: custInterUnreg.id,
      invoiceDate: "2026-04-25",
      dueDate: "2026-04-25",
      lines: [
        {
          itemType: "SERVICE",
          description: "Large Turnkey Contract",
          hsnSacCode: "998314",
          quantity: "1",
          unitPrice: "300000.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postSalesInvoice(ownerACtx, b2clInv.id, `b2cl-${runSuffix}`);

    const salesReg = await getGstSalesRegister(ownerACtx, {
      companyId: companyAId,
      fromDate: "2026-04-01",
      toDate: "2026-04-30",
    });
    expect(salesReg.rows.some((r) => r.category === "B2B")).toBe(true);
    expect(salesReg.rows.some((r) => r.category === "B2CS")).toBe(true);
    expect(salesReg.rows.some((r) => r.category === "B2CL")).toBe(true);
    expect(salesReg.rows.some((r) => r.category === "CDNR")).toBe(true);
    expect(salesReg.hsnSummary.length).toBeGreaterThanOrEqual(2);
    expect(salesReg.disclaimer).toContain("Chartered Accountant");

    const csv = formatGstSalesRegisterCsv(salesReg);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(`"'=CMD(""calc"") Trader"`);
    expect(csv).toContain(",-100.0000,"); // Negative CN taxable value preserved as numeric

    const purchaseReg = await getGstPurchaseRegister(ownerACtx, {
      companyId: companyAId,
      fromDate: "2026-04-01",
      toDate: "2026-04-30",
    });
    expect(purchaseReg.netItcTotals.totalItc).toBe("360.0000");
    expect(purchaseReg.tdsPayableBySection).toEqual([{ section: "194C", amount: "40.0000" }]);
    expect(purchaseReg.tdsReceivableBySection).toEqual([{ section: "194J", amount: "100.0000" }]);
  });

  it("4. RBAC enforcement for viewer & cross-tenant isolation across all reports", async () => {
    await expect(
      postOpeningBalanceJournal(
        viewerACtx,
        {
          companyId: companyAId,
          entryDate: "2026-04-01",
          autoBalanceWithEquity: true,
          lines: [{ glAccountId: bankGlId, debit: "100.0000", credit: "0.0000" }],
        },
        `viewer-ob-${runSuffix}`,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      postOpeningStock(
        viewerACtx,
        {
          companyId: companyAId,
          entryDate: "2026-04-01",
          lines: [
            {
              warehouseId: warehouseAId,
              itemId: goodsItemId,
              quantity: "1",
              unitCost: "100.0000",
            },
          ],
        },
        `viewer-obs-${runSuffix}`,
      ),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Viewer IS allowed read-only access to reports
    const viewerTb = await getTrialBalance(viewerACtx, {
      companyId: companyAId,
      fromDate: "2026-04-01",
      toDate: "2026-04-30",
    });
    expect(viewerTb.rows.length).toBeGreaterThan(0);

    // Org B sees zero data from Org A
    const orgBTb = await getTrialBalance(ownerBCtx, {
      companyId: companyBId,
      fromDate: "2026-04-01",
      toDate: "2026-08-31",
    });
    expect(orgBTb.rows).toHaveLength(0);

    const orgBStock = await getStockSummary(ownerBCtx, { companyId: companyBId });
    expect(orgBStock.rows).toHaveLength(0);
    expect(orgBStock.totalValuation).toBe("0.0000");

    const orgBSales = await getGstSalesRegister(ownerBCtx, {
      companyId: companyBId,
      fromDate: "2026-04-01",
      toDate: "2026-08-31",
    });
    expect(orgBSales.rows).toHaveLength(0);

    const orgBPurchases = await getGstPurchaseRegister(ownerBCtx, {
      companyId: companyBId,
      fromDate: "2026-04-01",
      toDate: "2026-08-31",
    });
    expect(orgBPurchases.rows).toHaveLength(0);
  });
});
