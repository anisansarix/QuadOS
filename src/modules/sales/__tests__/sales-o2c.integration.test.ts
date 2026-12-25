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

import {
  createItem,
  createParty,
  createTaxRate,
  listGlAccounts,
  listTaxRates,
} from "@/modules/masters";
import { createBranch, createWarehouse, onboardOrganization } from "@/modules/platform";
import {
  convertQuotation,
  convertSalesOrderToInvoice,
  createDraftCreditNote,
  createDraftInvoice,
  createQuotation,
  createSalesOrder,
  getInvoiceById,
  getSalesOrderById,
  listInvoices,
  postCreditNote,
  postSalesInvoice,
  recordPaymentReceipt,
  updateDraftInvoice,
  updateSalesOrder,
} from "@/modules/sales";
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
import { recordStockMovement } from "@/server/finance/inventory";
import {
  ConflictError,
  ForbiddenError,
  getPgErrorCode,
  NotFoundError,
  ValidationError,
} from "@/server/http/errors";

describe("Phase 4.2a GL, Stock Ledger & Sales O2C integrity (quados_test as quados_app)", () => {
  const migratorPool = new Pool({ connectionString: testMigratorUrl, max: 2 });
  const appDb = drizzle(new Pool({ connectionString: testAppUrl, max: 4 }), { schema });
  const auth = createAuth(appDb);

  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const password = `O2cTest!${runSuffix}`;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  let orgAId = "";
  let companyAId = "";
  let branchAId = "";
  let warehouseAId = "";
  let customerIntraId = "";
  let customerInterId = "";
  let goodItemId = "";
  let serviceItemId = "";
  let gst18Id = "";
  let postedMixedInvoiceId = "";
  let postedMixedJournalId = "";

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
      body: { name: "O2C Owner A", email: `o2ca-${runSuffix}@example.test`, password },
    });
    const resB = await auth.api.signUpEmail({
      body: { name: "O2C Owner B", email: `o2cb-${runSuffix}@example.test`, password },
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
        organizationName: "O2C Org A",
        slug: `o2c-a-${runSuffix}`,
        company: {
          name: "O2C Co A",
          legalName: "O2C Co A Pvt Ltd",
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
        organizationName: "O2C Org B",
        slug: `o2c-b-${runSuffix}`,
        company: {
          name: "O2C Co B",
          legalName: "O2C Co B LLP",
          financialYearStartMonth: 4,
          roundingMode: "exact_paise",
          moduleFlags: { inventory: false, services: true },
        },
        branch: { name: "Mumbai HO", code: "MUM", stateCode: "27" },
      },
    );
    orgBId = onboardB.organizationId;
    createdOrgIds.push(orgBId);

    const ownerPerms = SYSTEM_ROLES.find((r) => r.slug === "owner")!.permissions;
    const viewerPerms = SYSTEM_ROLES.find((r) => r.slug === "viewer")!.permissions;

    ownerACtx = {
      user: { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      organizationId: orgAId,
      membershipId: onboardA.membershipId,
      role: { id: "", slug: "owner", name: "Owner" },
      permissions: ownerPerms as readonly Permission[],
    };
    viewerACtx = {
      user: { id: resA.user.id, email: resA.user.email, name: resA.user.name },
      organizationId: orgAId,
      membershipId: onboardA.membershipId,
      role: { id: "", slug: "viewer", name: "Viewer" },
      permissions: viewerPerms as readonly Permission[],
    };
    ownerBCtx = {
      user: { id: resB.user.id, email: resB.user.email, name: resB.user.name },
      organizationId: orgBId,
      membershipId: onboardB.membershipId,
      role: { id: "", slug: "owner", name: "Owner" },
      permissions: ownerPerms as readonly Permission[],
    };

    const rates = await listTaxRates(ownerACtx, { companyId: companyAId });
    gst18Id = rates.find((r) => r.code === "GST_18")!.id;

    const cIntra = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "CUSTOMER",
      code: "C-GJ",
      name: "Gujarat Buyer",
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    const cInter = await createParty(ownerACtx, {
      companyId: companyAId,
      partyType: "CUSTOMER",
      code: "C-MH",
      name: "Maharashtra Client",
      stateCode: "27",
      paymentTermsDays: 30,
      isActive: true,
    });
    customerIntraId = cIntra.id;
    customerInterId = cInter.id;

    const gItem = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "GOODS",
      sku: "VALVE-01",
      name: "Steel Valve",
      hsnSacCode: "8481",
      unitOfMeasure: "NOS",
      trackInventory: true,
      defaultTaxRateId: gst18Id,
      salePrice: "100.3000",
      purchasePrice: "60.0000",
      isActive: true,
    });
    const sItem = await createItem(ownerACtx, {
      companyId: companyAId,
      itemType: "SERVICE",
      sku: "INST-01",
      name: "Installation Service",
      hsnSacCode: "9987",
      unitOfMeasure: "JOB",
      trackInventory: false,
      defaultTaxRateId: gst18Id,
      salePrice: "500.0000",
      purchasePrice: "0.0000",
      defaultTdsSection: "194J",
      defaultTdsRate: "10.00",
      isActive: true,
    });
    goodItemId = gItem.id;
    serviceItemId = sItem.id;

    // Seed opening stock: 10 units @ 60.00 = 600.00
    await withTenantTx(orgAId, (tx) =>
      recordStockMovement(tx, {
        organizationId: orgAId,
        companyId: companyAId,
        warehouseId: warehouseAId,
        itemId: goodItemId,
        movementDate: "2026-04-01",
        sourceDocType: "OPENING_STOCK",
        sourceDocId: crypto.randomUUID(),
        qtyDelta: "10.0000",
        unitCost: "60.0000",
        createdByUserId: ownerACtx.user.id,
      }),
    );
  });

  afterAll(async () => {
    try {
      if (createdOrgIds.length > 0) {
        const tables = [
          "payment_allocations",
          "credit_note_lines",
          "credit_notes",
          "sales_invoice_lines",
          "sales_invoices",
          "payments",
          "sales_order_lines",
          "sales_orders",
          "quotation_lines",
          "quotations",
          "stock_ledger_entries",
          "stock_balances",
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

  it("1. Quotation -> Sales Order -> Posted Intra-State Mixed Invoice with balanced GL, stock-out, immutability & idempotency", async () => {
    const quote = await createQuotation(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      customerId: customerIntraId,
      quotationDate: "2026-05-10",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "2",
          unitPrice: "100.30",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
        {
          itemId: serviceItemId,
          itemType: "SERVICE",
          quantity: "1",
          unitPrice: "500.00",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });

    const order = await convertQuotation(ownerACtx, quote.id, { target: "sales_order" });
    const draftInv = await convertSalesOrderToInvoice(ownerACtx, order.id, {
      invoiceDate: "2026-05-15",
      dueDate: "2026-06-14",
      warehouseId: warehouseAId,
    });
    postedMixedInvoiceId = draftInv.id;

    const idemKey = `inv-post-${runSuffix}`;
    const firstPost = await postSalesInvoice(ownerACtx, draftInv.id, idemKey);
    expect(firstPost.replayed).toBe(false);
    expect(firstPost.result.invoiceNumber).toBe("AMD-I/2627/0001");
    postedMixedJournalId = firstPost.result.journalEntryId;

    const inv = await getInvoiceById(ownerACtx, draftInv.id);
    expect(inv.status).toBe("POSTED");
    expect(inv.supplyType).toBe("INTRA_STATE");
    expect(inv.totalCgst).not.toBe("0.0000");
    expect(inv.totalSgst).not.toBe("0.0000");
    expect(inv.totalIgst).toBe("0.0000");
    expect(inv.hsnSummary).toHaveLength(2);

    // Check GL balance
    const lines = await withTenantTx(orgAId, (tx) =>
      tx.select().from(journalLines).where(eq(journalLines.journalEntryId, postedMixedJournalId)),
    );
    const totalDr = lines.reduce((acc, l) => acc.plus(l.debit), new Decimal(0));
    const totalCr = lines.reduce((acc, l) => acc.plus(l.credit), new Decimal(0));
    expect(totalDr.equals(totalCr)).toBe(true);

    const glAccountsA = await listGlAccounts(ownerACtx, { companyId: companyAId });
    const roleById = new Map(glAccountsA.map((a) => [a.id, a.systemRole]));
    expect(lines.some((l) => roleById.get(l.glAccountId) === "COGS")).toBe(true);
    expect(lines.some((l) => roleById.get(l.glAccountId) === "INVENTORY")).toBe(true);
    expect(lines.some((l) => roleById.get(l.glAccountId) === "SERVICE_REVENUE")).toBe(true);

    // Stock balance decreased from 10 to 8 for GOODS only (zero row for SERVICE)
    const [bal] = await withTenantTx(orgAId, (tx) =>
      tx.select().from(stockBalances).where(eq(stockBalances.itemId, goodItemId)),
    );
    expect(bal?.qtyOnHand).toBe("8.0000");
    const serviceMovements = await withTenantTx(orgAId, (tx) =>
      tx.select().from(stockLedgerEntries).where(eq(stockLedgerEntries.itemId, serviceItemId)),
    );
    expect(serviceMovements).toHaveLength(0);

    // Immutable posted invoice
    await expect(
      updateDraftInvoice(ownerACtx, draftInv.id, { notes: "Should fail" }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Idempotent replay
    const replay = await postSalesInvoice(ownerACtx, draftInv.id, idemKey);
    expect(replay.replayed).toBe(true);
    expect(replay.result.invoiceNumber).toBe("AMD-I/2627/0001");
  });

  it("2. Inter-state Service Invoice + Payment Receipt with manual 194J TDS (10%) settles AR cleanly", async () => {
    const draft = await createDraftInvoice(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      customerId: customerInterId,
      invoiceDate: "2026-05-20",
      lines: [
        {
          itemId: serviceItemId,
          itemType: "SERVICE",
          quantity: "1",
          unitPrice: "1000.00",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });
    const posted = await postSalesInvoice(ownerACtx, draft.id, `srv-post-${runSuffix}`);
    const inv = await getInvoiceById(ownerACtx, draft.id);
    expect(inv.supplyType).toBe("INTER_STATE");
    expect(inv.totalIgst).toBe("180.0000");
    expect(inv.grandTotal).toBe("1180.0000");

    // 10% TDS on gross = 118.00, net received = 1062.00
    const receipt = await recordPaymentReceipt(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        customerId: customerInterId,
        paymentDate: "2026-05-25",
        paymentMode: "BANK_TRANSFER",
        netAmount: "1062.0000",
        tdsAmount: "118.0000",
        tdsSection: "194J",
        allocations: [{ salesInvoiceId: draft.id, amount: "1180.0000" }],
      },
      `rcpt-${runSuffix}`,
    );
    expect(receipt.result.grossAmount).toBe("1180.0000");

    const settledInv = await getInvoiceById(ownerACtx, draft.id);
    expect(settledInv.paymentStatus).toBe("PAID");
    expect(settledInv.balanceDue).toBe("0.0000");
    expect(posted.result.invoiceNumber).toBe("AMD-I/2627/0002");

    // Overpayment rejected
    await expect(
      recordPaymentReceipt(
        ownerACtx,
        {
          companyId: companyAId,
          branchId: branchAId,
          customerId: customerInterId,
          paymentDate: "2026-05-26",
          paymentMode: "UPI",
          netAmount: "10.0000",
          tdsAmount: "0.0000",
          allocations: [{ salesInvoiceId: draft.id, amount: "10.0000" }],
        },
        `rcpt-over-${runSuffix}`,
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it("3. Credit Notes honor restock_items=false (no stock) vs restock_items=true (restores stock)", async () => {
    const cnDiscount = await createDraftCreditNote(ownerACtx, {
      salesInvoiceId: postedMixedInvoiceId,
      creditNoteDate: "2026-05-22",
      reason: "Rate adjustment discount",
      restockItems: false,
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "1",
          unitPrice: "50.00",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });
    await postCreditNote(ownerACtx, cnDiscount.id, `cn-disc-${runSuffix}`);

    const [afterDiscountBal] = await withTenantTx(orgAId, (tx) =>
      tx.select().from(stockBalances).where(eq(stockBalances.itemId, goodItemId)),
    );
    expect(afterDiscountBal?.qtyOnHand).toBe("8.0000");

    const cnReturn = await createDraftCreditNote(ownerACtx, {
      salesInvoiceId: postedMixedInvoiceId,
      creditNoteDate: "2026-05-23",
      reason: "Damaged valve return",
      restockItems: true,
      warehouseId: warehouseAId,
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "1",
          unitPrice: "100.30",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });
    await postCreditNote(ownerACtx, cnReturn.id, `cn-ret-${runSuffix}`);

    const [afterReturnBal] = await withTenantTx(orgAId, (tx) =>
      tx.select().from(stockBalances).where(eq(stockBalances.itemId, goodItemId)),
    );
    expect(afterReturnBal?.qtyOnHand).toBe("9.0000");
  });

  it("4. enforces append-only immutability on ledgers, RBAC denials, and cross-tenant RLS isolation", async () => {
    // UPDATE/DELETE revoked on journal_entries, journal_lines, stock_ledger_entries
    for (const op of [
      () =>
        withTenantTx(orgAId, (tx) =>
          tx
            .update(journalEntries)
            .set({ narration: "tampered" })
            .where(eq(journalEntries.id, postedMixedJournalId)),
        ),
      () =>
        withTenantTx(orgAId, (tx) =>
          tx.delete(journalLines).where(eq(journalLines.journalEntryId, postedMixedJournalId)),
        ),
      () =>
        withTenantTx(orgAId, (tx) =>
          tx.delete(stockLedgerEntries).where(eq(stockLedgerEntries.itemId, goodItemId)),
        ),
    ]) {
      let err: unknown;
      try {
        await op();
      } catch (e) {
        err = e;
      }
      expect(getPgErrorCode(err)).toBe("42501");
    }

    // Viewer RBAC denied
    await expect(
      postSalesInvoice(viewerACtx, postedMixedInvoiceId, `viewer-${runSuffix}`),
    ).rejects.toBeInstanceOf(ForbiddenError);

    // Cross-tenant isolation
    expect((await listInvoices(ownerBCtx)).every((i) => i.id !== postedMixedInvoiceId)).toBe(true);
    await expect(getInvoiceById(ownerBCtx, postedMixedInvoiceId)).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("5. v1.0.1 regressions: GST Cess journals, updateSalesOrder lines, duplicate allocation, journal sourceDocId, and cross-company guards", async () => {
    // 5a. Cess-bearing Sales Invoice (28% GST + 12% Cess) & Credit Note post cleanly to CESS_OUTPUT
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

    const cessInvDraft = await createDraftInvoice(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      customerId: customerInterId,
      invoiceDate: "2026-05-27",
      lines: [
        {
          itemType: "SERVICE",
          description: "Luxury Advisory Service",
          hsnSacCode: "9983",
          unitOfMeasure: "NOS",
          quantity: "1",
          unitPrice: "1000.00",
          discountAmount: "0.00",
          taxRateId: cessTaxRate.id,
        },
      ],
    });
    const cessInvPosted = await postSalesInvoice(
      ownerACtx,
      cessInvDraft.id,
      `cess-inv-${runSuffix}`,
    );
    const glAccountsA = await listGlAccounts(ownerACtx, { companyId: companyAId });
    const roleById = new Map(glAccountsA.map((a) => [a.id, a.systemRole]));

    const invJournalLines = await withTenantTx(orgAId, (tx) =>
      tx
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, cessInvPosted.result.journalEntryId)),
    );
    const cessOutInvLine = invJournalLines.find(
      (l) => roleById.get(l.glAccountId) === "CESS_OUTPUT",
    );
    expect(cessOutInvLine?.credit).toBe("120.0000");

    const cessCnDraft = await createDraftCreditNote(ownerACtx, {
      salesInvoiceId: cessInvDraft.id,
      creditNoteDate: "2026-05-28",
      reason: "Cess credit note adjustment",
      restockItems: false,
      lines: [
        {
          itemType: "SERVICE",
          description: "Luxury Advisory Service",
          hsnSacCode: "9983",
          unitOfMeasure: "NOS",
          quantity: "1",
          unitPrice: "500.00",
          discountAmount: "0.00",
          taxRateId: cessTaxRate.id,
        },
      ],
    });
    const cessCnPosted = await postCreditNote(ownerACtx, cessCnDraft.id, `cess-cn-${runSuffix}`);
    const cnJournalLines = await withTenantTx(orgAId, (tx) =>
      tx
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, cessCnPosted.result.journalEntryId)),
    );
    const cessOutCnLine = cnJournalLines.find((l) => roleById.get(l.glAccountId) === "CESS_OUTPUT");
    expect(cessOutCnLine?.debit).toBe("60.0000");

    // 5b. updateSalesOrder updates lines and recalculates totals on DRAFT sales orders
    const so = await createSalesOrder(ownerACtx, {
      companyId: companyAId,
      branchId: branchAId,
      customerId: customerInterId,
      orderDate: "2026-05-27",
      lines: [
        {
          itemId: serviceItemId,
          itemType: "SERVICE",
          quantity: "1",
          unitPrice: "500.00",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });
    expect(so.grandTotal).toBe("590.0000");

    await updateSalesOrder(ownerACtx, so.id, {
      lines: [
        {
          itemId: serviceItemId,
          itemType: "SERVICE",
          quantity: "2",
          unitPrice: "500.00",
          discountAmount: "0.00",
          taxRateId: gst18Id,
        },
      ],
    });
    const soUpdated = await getSalesOrderById(ownerACtx, so.id);
    expect(soUpdated.grandTotal).toBe("1180.0000");
    expect(soUpdated.lines).toHaveLength(1);
    expect(soUpdated.lines[0]?.quantity).toBe("2.0000");

    // 5c. Duplicate invoice allocation rejected; valid receipt links journal_entries.source_doc_id
    await expect(
      recordPaymentReceipt(
        ownerACtx,
        {
          companyId: companyAId,
          branchId: branchAId,
          customerId: customerInterId,
          paymentDate: "2026-05-29",
          paymentMode: "BANK_TRANSFER",
          netAmount: "200.0000",
          tdsAmount: "0.0000",
          allocations: [
            { salesInvoiceId: cessInvDraft.id, amount: "100.0000" },
            { salesInvoiceId: cessInvDraft.id, amount: "100.0000" },
          ],
        },
        `rcpt-dup-alloc-${runSuffix}`,
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    const tracedReceipt = await recordPaymentReceipt(
      ownerACtx,
      {
        companyId: companyAId,
        branchId: branchAId,
        customerId: customerInterId,
        paymentDate: "2026-05-29",
        paymentMode: "BANK_TRANSFER",
        netAmount: "100.0000",
        tdsAmount: "0.0000",
        allocations: [{ salesInvoiceId: cessInvDraft.id, amount: "100.0000" }],
      },
      `rcpt-trace-${runSuffix}`,
    );
    const [receiptJournal] = await withTenantTx(orgAId, (tx) =>
      tx
        .select({ sourceDocId: journalEntries.sourceDocId })
        .from(journalEntries)
        .where(eq(journalEntries.id, tracedReceipt.result.journalEntryId)),
    );
    expect(receiptJournal?.sourceDocId).toBe(tracedReceipt.result.receiptId);

    // 5d. Cross-company branchId/warehouseId within same organization rejected with NotFoundError
    const [secondCompany] = await withTenantTx(orgAId, (tx) =>
      tx
        .insert(schema.companies)
        .values({
          organizationId: orgAId,
          name: "O2C Co A2",
          legalName: "O2C Co A2 Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        })
        .returning(),
    );
    const secondBranch = await createBranch(ownerACtx, {
      companyId: secondCompany!.id,
      name: "Pune Branch",
      code: "PNQ2",
      stateCode: "27",
      isDefault: true,
      isActive: true,
    });
    const secondWh = await createWarehouse(ownerACtx, {
      companyId: secondCompany!.id,
      branchId: secondBranch.id,
      name: "Pune WH",
      code: "PWH2",
      isDefault: true,
      isActive: true,
    });

    await expect(
      createDraftInvoice(ownerACtx, {
        companyId: companyAId,
        branchId: branchAId,
        warehouseId: secondWh.id,
        customerId: customerInterId,
        invoiceDate: "2026-05-29",
        lines: [
          {
            itemId: serviceItemId,
            itemType: "SERVICE",
            quantity: "1",
            unitPrice: "100.00",
            discountAmount: "0.00",
            taxRateId: gst18Id,
          },
        ],
      }),
    ).rejects.toBeInstanceOf(NotFoundError);

    await expect(
      recordPaymentReceipt(
        ownerACtx,
        {
          companyId: companyAId,
          branchId: secondBranch.id,
          customerId: customerInterId,
          paymentDate: "2026-05-29",
          paymentMode: "BANK_TRANSFER",
          netAmount: "50.0000",
          tdsAmount: "0.0000",
          allocations: [{ salesInvoiceId: cessInvDraft.id, amount: "50.0000" }],
        },
        `rcpt-xcomp-${runSuffix}`,
      ),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});
