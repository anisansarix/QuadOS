import crypto from "node:crypto";
import { config as loadEnv } from "dotenv";
import Decimal from "decimal.js";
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
  createItem,
  createParty,
  createTaxRate,
  listGlAccounts,
  listTaxRates,
} from "@/modules/masters";
import { onboardOrganization } from "@/modules/platform";
import {
  convertPurchaseOrderToBill,
  createDraftDebitNote,
  createDraftPurchaseBill,
  createPurchaseOrder,
  getPurchaseBillById,
  listDebitNotes,
  listPaymentsMade,
  listPurchaseBills,
  listPurchaseOrders,
  postDebitNote,
  postPurchaseBill,
  recordPaymentMade,
  updateDraftPurchaseBill,
  updatePurchaseOrder,
} from "@/modules/purchases";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb, withTenantTx } from "@/server/db";
import * as schema from "@/server/db/schema";
import {
  authSessions,
  journalEntries,
  journalLines,
  stockBalances,
  stockLedgerEntries,
} from "@/server/db/schema";
import { ConflictError, ForbiddenError, getPgErrorCode, NotFoundError } from "@/server/http/errors";

describe("Phase 4.3a Procure-to-Pay financial integrity (quados_test as quados_app)", () => {
  const migratorPool = new Pool({ connectionString: testMigratorUrl, max: 2 });
  const appDb = drizzle(new Pool({ connectionString: testAppUrl, max: 4 }), { schema });
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = `P2pTest!${runSuffix}`;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let orgAId = "";
  let companyAId = "";
  let branchAId = "";
  let warehouseAId = "";
  let vendorIntraId = ""; // Gujarat 24
  let vendorInterId = ""; // Maharashtra 27
  let goodsItemId = "";
  let serviceItemId = "";
  let gst18Id = "";
  let glRoleById = new Map<string, string>();

  let goodsBill1Id = "";
  let goodsPoId = "";

  let orgBId = "";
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

    const resA = await auth.api.signUpEmail({
      body: { name: "P2P Owner A", email: `p2pa-${runSuffix}@example.test`, password },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "P2P Owner B", email: `p2pb-${runSuffix}@example.test`, password },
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
        organizationName: "P2P Org A",
        slug: `p2p-a-${runSuffix}`,
        company: {
          name: "P2P Co A",
          legalName: "P2P Co A Pvt Ltd",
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
        organizationName: "P2P Org B",
        slug: `p2p-b-${runSuffix}`,
        company: {
          name: "P2P Co B",
          legalName: "P2P Co B Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: { name: "Mumbai HO", code: "MUM", stateCode: "27" },
      },
    );
    orgBId = onboardB.organizationId;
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

    const taxRates = await listTaxRates(ownerACtx, { companyId: companyAId });
    gst18Id = taxRates.find((t) => t.code === "GST_18")!.id;

    const glAccounts = await listGlAccounts(ownerACtx, { companyId: companyAId });
    glRoleById = new Map(
      glAccounts.filter((a) => Boolean(a.systemRole)).map((a) => [a.id, a.systemRole!]),
    );

    const vendorIntra = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "VENDOR",
      code: "VEND-GJ",
      name: "Gujarat Hardware Suppliers",
      gstin: `24AABCU9603R1Z${computeGstinCheckDigit("24AABCU9603R1Z")}`,
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    vendorIntraId = vendorIntra.id;

    const vendorInter = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "VENDOR",
      code: "VEND-MH",
      name: "Mumbai Logistics Agency",
      gstin: `27AABCM1234F1Z${computeGstinCheckDigit("27AABCM1234F1Z")}`,
      stateCode: "27",
      defaultTdsSection: "194C",
      defaultTdsRate: "2.00",
      paymentTermsDays: 30,
      isActive: true,
    });
    vendorInterId = vendorInter.id;

    const goods = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "GOODS",
      sku: "VALVE-100",
      name: "Industrial Brass Valve",
      hsnSacCode: "8481",
      unitOfMeasure: "NOS",
      trackInventory: true,
      defaultTaxRateId: gst18Id,
      salePrice: "300.0000",
      purchasePrice: "100.0000",
      isActive: true,
    });
    goodsItemId = goods.id;

    const srv = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "SERVICE",
      sku: "FREIGHT-01",
      name: "Freight & Logistics Service",
      hsnSacCode: "996511",
      unitOfMeasure: "JOB",
      trackInventory: false,
      defaultTaxRateId: gst18Id,
      salePrice: "0.0000",
      purchasePrice: "10000.0000",
      defaultTdsSection: "194C",
      defaultTdsRate: "2.00",
      isActive: true,
    });
    serviceItemId = srv.id;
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
        await migratorPool.query('DELETE FROM "purchase_order_lines" WHERE organization_id = $1', [
          orgId,
        ]);
        await migratorPool.query('DELETE FROM "purchase_orders" WHERE organization_id = $1', [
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

  async function readJournalByRole(orgId: string, journalEntryId: string) {
    return withTenantTx(orgId, async (tx) => {
      const [entry] = await tx
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.id, journalEntryId));
      const lines = await tx
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, journalEntryId));
      const byRole = new Map<string, { debit: Decimal; credit: Decimal }>();
      for (const l of lines) {
        const role = glRoleById.get(l.glAccountId) ?? l.glAccountId;
        const curr = byRole.get(role) ?? { debit: new Decimal(0), credit: new Decimal(0) };
        curr.debit = curr.debit.plus(l.debit);
        curr.credit = curr.credit.plus(l.credit);
        byRole.set(role, curr);
      }
      return { entry: entry!, lines, byRole };
    });
  }

  it("1. PO -> Purchase Bill Stock-In (AS-2 weighted-avg 10@100 + 10@200 = 20@150), idempotency, immutability & duplicate vendor bill rejection", async () => {
    const po = await createPurchaseOrder(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      warehouseId: warehouseAId,
      vendorId: vendorIntraId,
      orderDate: "2026-06-01",
      lines: [
        {
          itemId: goodsItemId,
          itemType: "GOODS",
          quantity: "10",
          unitPrice: "100.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    goodsPoId = po.id;
    expect(po.status).toBe("DRAFT");
    expect(po.orderNumber).toMatch(/^PO\/26-27\/0001$/);

    const confirmed = await updatePurchaseOrder(ownerACtx, po.id, { status: "CONFIRMED" });
    expect(confirmed.status).toBe("CONFIRMED");

    const draftBill1 = await convertPurchaseOrderToBill(ownerACtx, po.id, {
      billDate: "2026-06-02",
      vendorBillNumber: "SUP-INV-1001",
      vendorBillDate: "2026-06-02",
    });
    goodsBill1Id = draftBill1.id;
    expect(draftBill1.status).toBe("DRAFT");
    expect(draftBill1.supplyType).toBe("INTRA_STATE");

    const postKey1 = `post-bill-1-${runSuffix}`;
    const posted1 = await postPurchaseBill(ownerACtx, draftBill1.id, postKey1);
    expect(posted1.replayed).toBe(false);
    expect(posted1.result.billNumber).toMatch(/^PB\/26-27\/0001$/);
    expect(posted1.result.grandTotal).toBe("1180.0000");

    // Idempotent replay returns exact same result
    const replay = await postPurchaseBill(ownerACtx, draftBill1.id, postKey1);
    expect(replay.replayed).toBe(true);
    expect(replay.result.billNumber).toBe(posted1.result.billNumber);

    // Immutability check: cannot edit posted bill
    await expect(
      updateDraftPurchaseBill(ownerACtx, draftBill1.id, { notes: "tamper" }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Verify GL entry for Bill 1 (Dr INVENTORY 1000, Dr CGST_INPUT 90, Dr SGST_INPUT 90, Cr AP 1180)
    const j1 = await readJournalByRole(orgAId, posted1.result.journalEntryId);
    expect(j1.entry.totalDebit).toBe("1180.0000");
    expect(j1.entry.totalCredit).toBe("1180.0000");
    expect(j1.byRole.get("INVENTORY")?.debit.toFixed(4)).toBe("1000.0000");
    expect(j1.byRole.get("CGST_INPUT")?.debit.toFixed(4)).toBe("90.0000");
    expect(j1.byRole.get("SGST_INPUT")?.debit.toFixed(4)).toBe("90.0000");
    expect(j1.byRole.get("AP")?.credit.toFixed(4)).toBe("1180.0000");

    // Duplicate vendor_bill_number rejected for same vendor on POST
    const dupDraft = await createDraftPurchaseBill(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      warehouseId: warehouseAId,
      vendorId: vendorIntraId,
      vendorBillNumber: "SUP-INV-1001",
      billDate: "2026-06-03",
      tdsAmount: "0.0000",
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
    await expect(postPurchaseBill(ownerACtx, dupDraft.id, `dup-bill-${runSuffix}`)).rejects.toThrow(
      "DUPLICATE_VENDOR_BILL_NUMBER",
    );

    // Second goods bill: 10 units @ ₹200 -> weighted-avg should become 20 @ ₹150 = ₹3,000
    const draftBill2 = await createDraftPurchaseBill(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      warehouseId: warehouseAId,
      vendorId: vendorIntraId,
      vendorBillNumber: "SUP-INV-1002",
      billDate: "2026-06-05",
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
    const posted2 = await postPurchaseBill(ownerACtx, draftBill2.id, `post-bill-2-${runSuffix}`);
    expect(posted2.result.billNumber).toMatch(/^PB\/26-27\/0002$/);

    const [balance] = await withTenantTx(orgAId, (tx) =>
      tx.select().from(stockBalances).where(eq(stockBalances.itemId, goodsItemId)),
    );
    expect(balance!.qtyOnHand).toBe("20.0000");
    expect(balance!.avgUnitCost).toBe("150.0000");
    expect(balance!.valuationAmount).toBe("3000.0000");
  });

  it("2. Inter-state service bill with bill-time TDS 194C, TDS double-deduction guard, and payment-time TDS settlement", async () => {
    // Maharashtra (27) vendor -> Gujarat (24) branch => IGST_INPUT
    const srvBillDraft = await createDraftPurchaseBill(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      vendorId: vendorInterId,
      vendorBillNumber: "MH-SRV-001",
      billDate: "2026-06-10",
      tdsSection: "194C",
      tdsAmount: "200.0000", // 2% on 10,000 taxable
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
    const srvBill = await postPurchaseBill(ownerACtx, srvBillDraft.id, `post-srv-1-${runSuffix}`);
    expect(srvBill.result.grandTotal).toBe("11800.0000");
    expect(srvBill.result.tdsAmount).toBe("200.0000");
    expect(srvBill.result.netPayable).toBe("11600.0000");

    const jSrv = await readJournalByRole(orgAId, srvBill.result.journalEntryId);
    expect(jSrv.byRole.get("PURCHASE_EXPENSE")?.debit.toFixed(4)).toBe("10000.0000");
    expect(jSrv.byRole.get("IGST_INPUT")?.debit.toFixed(4)).toBe("1800.0000");
    expect(jSrv.byRole.get("TDS_PAYABLE")?.credit.toFixed(4)).toBe("200.0000");
    expect(jSrv.byRole.get("AP")?.credit.toFixed(4)).toBe("11600.0000");

    // Guard blocks payment-time TDS when bill already has bill-time TDS
    await expect(
      recordPaymentMade(
        ownerACtx,
        {
          companyId: companyAId,
          branchId: branchAId,
          vendorId: vendorInterId,
          paymentDate: "2026-06-12",
          paymentMode: "BANK_TRANSFER",
          netAmount: "11400.0000",
          tdsAmount: "200.0000",
          tdsSection: "194C",
          overrideTdsGuard: false,
          allocations: [{ purchaseBillId: srvBillDraft.id, amount: "11600.0000" }],
        },
        `pay-dup-tds-${runSuffix}`,
      ),
    ).rejects.toThrow("TDS_ALREADY_DEDUCTED_ON_BILL");

    // Paying with tdsAmount = 0 settles netPayable cleanly
    const pay1 = await recordPaymentMade(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        vendorId: vendorInterId,
        paymentDate: "2026-06-12",
        paymentMode: "BANK_TRANSFER",
        referenceNumber: "UTR-P2P-1",
        netAmount: "11600.0000",
        tdsAmount: "0.0000",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: srvBillDraft.id, amount: "11600.0000" }],
      },
      `pay-srv-1-${runSuffix}`,
    );
    expect(pay1.result.paymentNumber).toMatch(/^PAY\/26-27\/0001$/);
    const settledBill1 = await getPurchaseBillById(ownerACtx, srvBillDraft.id);
    expect(settledBill1.balanceDue).toBe("0.0000");
    expect(settledBill1.paymentStatus).toBe("PAID");

    // Second service bill WITHOUT bill-time TDS settled via payment-time TDS
    const srvBill2Draft = await createDraftPurchaseBill(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      vendorId: vendorInterId,
      vendorBillNumber: "MH-SRV-002",
      billDate: "2026-06-15",
      tdsAmount: "0.0000",
      lines: [
        {
          itemId: serviceItemId,
          itemType: "SERVICE",
          quantity: "1",
          unitPrice: "5000.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    await postPurchaseBill(ownerACtx, srvBill2Draft.id, `post-srv-2-${runSuffix}`);

    const pay2 = await recordPaymentMade(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        vendorId: vendorInterId,
        paymentDate: "2026-06-16",
        paymentMode: "BANK_TRANSFER",
        netAmount: "5800.0000",
        tdsAmount: "100.0000",
        tdsSection: "194C",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: srvBill2Draft.id, amount: "5900.0000" }],
      },
      `pay-srv-2-${runSuffix}`,
    );
    const jPay2 = await readJournalByRole(orgAId, pay2.result.journalEntryId);
    expect(jPay2.byRole.get("AP")?.debit.toFixed(4)).toBe("5900.0000");
    expect(jPay2.byRole.get("BANK")?.credit.toFixed(4)).toBe("5800.0000");
    expect(jPay2.byRole.get("TDS_PAYABLE")?.credit.toFixed(4)).toBe("100.0000");
  });

  it("3. Debit notes: returnStockItems=false (no stock move) vs returnStockItems=true (negative stock move + balanced variance GL)", async () => {
    const ledgerCountBefore = await withTenantTx(orgAId, (tx) =>
      tx.select().from(stockLedgerEntries).where(eq(stockLedgerEntries.itemId, goodsItemId)),
    );

    const parentBill = await getPurchaseBillById(ownerACtx, goodsBill1Id);
    const parentBillLineId = parentBill.lines[0]!.id;

    // Rate adjustment debit note (no stock return) against goodsBill1 (1,180.00 balance due)
    const dnAdjDraft = await createDraftDebitNote(ownerACtx, {
      purchaseBillId: goodsBill1Id,
      debitNoteDate: "2026-06-20",
      reason: "Price variance adjustment",
      returnStockItems: false,
      lines: [
        {
          purchaseBillLineId: parentBillLineId,
          quantity: "1",
          unitPrice: "100.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    const dnAdj = await postDebitNote(ownerACtx, dnAdjDraft.id, `post-dn-adj-${runSuffix}`);
    expect(dnAdj.result.debitNoteNumber).toMatch(/^DN\/26-27\/0001$/);
    expect(dnAdj.result.grandTotal).toBe("118.0000");

    const ledgerCountAfterAdj = await withTenantTx(orgAId, (tx) =>
      tx.select().from(stockLedgerEntries).where(eq(stockLedgerEntries.itemId, goodsItemId)),
    );
    expect(ledgerCountAfterAdj.length).toBe(ledgerCountBefore.length);

    const jAdj = await readJournalByRole(orgAId, dnAdj.result.journalEntryId);
    expect(jAdj.byRole.get("AP")?.debit.toFixed(4)).toBe("118.0000");
    expect(jAdj.byRole.get("PURCHASE_EXPENSE")?.credit.toFixed(4)).toBe("100.0000");
    expect(jAdj.byRole.get("CGST_INPUT")?.credit.toFixed(4)).toBe("9.0000");
    expect(jAdj.byRole.get("SGST_INPUT")?.credit.toFixed(4)).toBe("9.0000");

    // Physical goods return debit note (2 units @ ₹100; avg cost is ₹150 => variance ₹100 debited to PURCHASE_EXPENSE)
    const dnRetDraft = await createDraftDebitNote(ownerACtx, {
      purchaseBillId: goodsBill1Id,
      debitNoteDate: "2026-06-21",
      reason: "Defective valves returned",
      returnStockItems: true,
      warehouseId: warehouseAId,
      lines: [
        {
          purchaseBillLineId: parentBillLineId,
          quantity: "2",
          unitPrice: "100.0000",
          discountAmount: "0.0000",
        },
      ],
    });
    const dnRet = await postDebitNote(ownerACtx, dnRetDraft.id, `post-dn-ret-${runSuffix}`);
    expect(dnRet.result.debitNoteNumber).toMatch(/^DN\/26-27\/0002$/);
    expect(dnRet.result.grandTotal).toBe("236.0000");

    const [balAfter] = await withTenantTx(orgAId, (tx) =>
      tx.select().from(stockBalances).where(eq(stockBalances.itemId, goodsItemId)),
    );
    expect(balAfter!.qtyOnHand).toBe("18.0000");
    expect(balAfter!.valuationAmount).toBe("2700.0000");

    const jRet = await readJournalByRole(orgAId, dnRet.result.journalEntryId);
    expect(jRet.entry.totalDebit).toBe(jRet.entry.totalCredit);
    expect(jRet.byRole.get("AP")?.debit.toFixed(4)).toBe("236.0000");
    expect(jRet.byRole.get("INVENTORY")?.credit.toFixed(4)).toBe("300.0000"); // 2 * 150 avg cost
    expect(jRet.byRole.get("PURCHASE_EXPENSE")?.debit.toFixed(4)).toBe("100.0000"); // valuation variance
    expect(jRet.byRole.get("CGST_INPUT")?.credit.toFixed(4)).toBe("18.0000");
    expect(jRet.byRole.get("SGST_INPUT")?.credit.toFixed(4)).toBe("18.0000");
  });

  it("4. RBAC denials for viewer and cross-tenant RLS/FK isolation", async () => {
    await expect(
      createPurchaseOrder(viewerACtx, {
        companyId: companyAId,
        branchId: branchAId,
        vendorId: vendorIntraId,
        orderDate: "2026-06-22",
        lines: [
          {
            itemType: "SERVICE",
            description: "Denied",
            hsnSacCode: "9983",
            quantity: "1",
            unitPrice: "100",
            discountAmount: "0.0000",
          },
        ],
      }),
    ).rejects.toBeInstanceOf(ForbiddenError);

    await expect(
      postPurchaseBill(viewerACtx, goodsBill1Id, `viewer-post-${runSuffix}`),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Org B cannot see Org A's P2P records
    expect(await listPurchaseOrders(ownerBCtx)).toHaveLength(0);
    expect(await listPurchaseBills(ownerBCtx)).toHaveLength(0);
    expect(await listDebitNotes(ownerBCtx)).toHaveLength(0);
    expect(await listPaymentsMade(ownerBCtx)).toHaveLength(0);

    await expect(getPurchaseBillById(ownerBCtx, goodsBill1Id)).rejects.toBeInstanceOf(
      NotFoundError,
    );

    // Cross-tenant composite FK rejected even under quados_migrator
    let fkErr: unknown;
    try {
      await migratorPool.query(
        `INSERT INTO purchase_bills (
           organization_id, company_id, branch_id, vendor_id, purchase_order_id,
           bill_date, due_date, financial_year, place_of_supply_state_code, supply_type,
           vendor_name, vendor_state_code, branch_state_code
         )
         SELECT $1, id, (SELECT id FROM branches WHERE organization_id = $1 LIMIT 1),
                (SELECT id FROM parties WHERE organization_id = $1 LIMIT 1), $2,
                '2026-06-25', '2026-06-25', 'FY2026-27', '27', 'INTRA_STATE',
                'Cross Tenant', '27', '27'
         FROM companies WHERE organization_id = $1 LIMIT 1`,
        [orgBId, goodsPoId],
      );
    } catch (err) {
      fkErr = err;
    }
    expect(fkErr).toBeTruthy();
    expect(["23502", "23503"]).toContain(getPgErrorCode(fkErr));
  });

  it("5. v1.0.1 regressions: Cess-bearing purchase bill posts to CESS_INPUT & payment journal traces payment.id", async () => {
    const cessTaxRate = await createTaxRate(ownerACtx, {
      companyId: companyAId,
      code: `GST_28_CESS_12_${runSuffix.slice(0, 6)}`,
      name: "GST 28% + 12% Cess",
      taxType: "GST",
      ratePercent: "28.000",
      cgstPercent: "14.000",
      sgstPercent: "14.000",
      igstPercent: "28.000",
      cessPercent: "12.000",
      effectiveFrom: "2026-04-01",
      isDefault: false,
      isActive: true,
    });

    const cessBillDraft = await createDraftPurchaseBill(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      vendorId: vendorInterId,
      vendorBillNumber: "MH-CESS-001",
      billDate: "2026-06-26",
      tdsAmount: "0.0000",
      lines: [
        {
          itemType: "SERVICE",
          description: "Cess-bearing supply",
          hsnSacCode: "9983",
          unitOfMeasure: "JOB",
          quantity: "1",
          unitPrice: "1000.0000",
          discountAmount: "0.0000",
          taxRateId: cessTaxRate.id,
        },
      ],
    });
    const cessBillPosted = await postPurchaseBill(
      ownerACtx,
      cessBillDraft.id,
      `post-cess-bill-${runSuffix}`,
    );
    const jCess = await readJournalByRole(orgAId, cessBillPosted.result.journalEntryId);
    expect(jCess.byRole.get("PURCHASE_EXPENSE")?.debit.toFixed(4)).toBe("1000.0000");
    expect(jCess.byRole.get("IGST_INPUT")?.debit.toFixed(4)).toBe("280.0000");
    expect(jCess.byRole.get("CESS_INPUT")?.debit.toFixed(4)).toBe("120.0000");
    expect(jCess.byRole.get("AP")?.credit.toFixed(4)).toBe("1400.0000");

    const pay = await recordPaymentMade(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        vendorId: vendorInterId,
        paymentDate: "2026-06-27",
        paymentMode: "BANK_TRANSFER",
        netAmount: "1400.0000",
        tdsAmount: "0.0000",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: cessBillDraft.id, amount: "1400.0000" }],
      },
      `pay-cess-bill-${runSuffix}`,
    );
    const jPay = await readJournalByRole(orgAId, pay.result.journalEntryId);
    expect(jPay.entry.sourceDocId).toBe(pay.result.paymentId);
  });
});
