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
import {
  createGlAccount,
  createItem,
  createParty,
  listGlAccounts,
  listTaxRates,
  updateGlAccount,
} from "@/modules/masters";
import { createBranch, onboardOrganization, updateBranch } from "@/modules/platform";
import { createBranchSchema } from "@/modules/platform/schemas";
import {
  createDraftDebitNote,
  createDraftPurchaseBill,
  createPurchaseOrder,
  getPaymentMadeById,
  getPurchaseBillById,
  getPurchaseOrderById,
  postDebitNote,
  postPurchaseBill,
  recordPaymentMade,
  updateDraftPurchaseBill,
  updatePurchaseOrder,
} from "@/modules/purchases";
import {
  createDraftCreditNote,
  createDraftInvoice,
  createQuotation,
  createSalesOrder,
  getInvoiceById,
  getQuotationById,
  getReceiptById,
  getSalesOrderById,
  postCreditNote,
  postSalesInvoice,
  recordPaymentReceipt,
  updateDraftInvoice,
  updateQuotation,
  updateSalesOrder,
} from "@/modules/sales";
import { getAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES } from "@/server/auth/permissions";
import { closeDbPool, getDb, withTenantTx } from "@/server/db";
import {
  authSessions,
  authUsers,
  journalEntries,
  organizations,
  purchaseBillLines,
  purchaseOrderLines,
  quotationLines,
  salesInvoiceLines,
  salesOrderLines,
} from "@/server/db/schema";
import { ConflictError, ValidationError } from "@/server/http/errors";

describe("Step 1 audit fixes (B1 multi-branch sequences, draft POS recalc, deposit account guard)", () => {
  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const migratorPool = new Pool({ connectionString: testMigratorUrl });
  const migratorDb = drizzle(migratorPool);

  let ownerUserId: string;
  let orgId: string;
  let companyId: string;
  let branchHoId: string;
  let branchSrtId: string;
  let warehouseId: string;
  let ownerCtx: TenantContext;
  let customerId: string;
  let vendorId: string;
  let goodItemId: string;
  let gst18Id: string;
  let glByRole: Map<string, string>;

  beforeAll(async () => {
    const auth = getAuth();
    const res = await auth.api.signUpEmail({
      body: {
        name: "Step 1 Owner",
        email: `step1-owner-${runSuffix}@example.test`,
        password: `Step1Pass!${runSuffix}`,
      },
    });
    ownerUserId = res.user.id;

    const [sess] = await getDb()
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(eq(authSessions.userId, ownerUserId));

    const onboard = await onboardOrganization(
      { id: ownerUserId, name: res.user.name, email: res.user.email },
      sess!.id,
      {
        organizationName: `Step1 Org ${runSuffix}`,
        slug: `step1-${runSuffix}`,
        company: {
          name: "Step1 Co",
          legalName: "Step1 Co Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: { name: "Head Office", code: "HO", stateCode: "24" },
        warehouse: { name: "Main WH", code: "MAIN" },
      },
    );
    orgId = onboard.organizationId;
    companyId = onboard.companyId;
    branchHoId = onboard.branchId;
    warehouseId = onboard.warehouseId!;

    const ownerPerms = SYSTEM_ROLES.find((r) => r.slug === "owner")!.permissions;
    ownerCtx = {
      user: { id: ownerUserId, email: res.user.email, name: res.user.name },
      organizationId: orgId,
      membershipId: "owner-membership-test",
      role: { id: "owner", slug: "owner", name: "Owner" },
      permissions: ownerPerms,
    };

    const srt = await createBranch(ownerCtx, {
      companyId,
      name: "Surat West",
      code: "SRT",
      stateCode: "27",
      isDefault: false,
      isActive: true,
    });
    branchSrtId = srt.id;

    const taxRatesList = await listTaxRates(ownerCtx, { companyId });
    gst18Id = taxRatesList.find((t) => t.code === "GST_18")!.id;

    const accounts = await listGlAccounts(ownerCtx, { companyId });
    glByRole = new Map(accounts.filter((a) => a.systemRole).map((a) => [a.systemRole!, a.id]));

    const customer = await createParty(ownerCtx, {
      companyId,
      partyType: "CUSTOMER",
      code: "CUST1",
      name: "Gujarat Customer",
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    customerId = customer.id;

    const vendor = await createParty(ownerCtx, {
      companyId,
      partyType: "VENDOR",
      code: "VEND1",
      name: "Gujarat Vendor",
      gstin: `24AABCV1234F1Z${computeGstinCheckDigit("24AABCV1234F1Z")}`,
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    vendorId = vendor.id;

    const good = await createItem(ownerCtx, {
      companyId,
      itemType: "GOODS",
      sku: "WIDGET-1",
      name: "Industrial Widget",
      hsnSacCode: "8471",
      unitOfMeasure: "NOS",
      trackInventory: true,
      defaultTaxRateId: gst18Id,
      salePrice: "1000.0000",
      purchasePrice: "500.0000",
      isActive: true,
    });
    goodItemId = good.id;

    await postOpeningBalanceJournal(
      ownerCtx,
      {
        companyId,
        entryDate: "2026-04-01",
        autoBalanceWithEquity: true,
        lines: [{ glAccountId: glByRole.get("BANK")!, debit: "100000.0000", credit: "0.0000" }],
      },
      `s1-ob-${runSuffix}`,
    );
    await postOpeningStock(
      ownerCtx,
      {
        companyId,
        entryDate: "2026-04-01",
        lines: [{ warehouseId, itemId: goodItemId, quantity: "20", unitCost: "500.0000" }],
      },
      `s1-os-${runSuffix}`,
    );
  });

  afterAll(async () => {
    try {
      const tables = [
        "payment_allocations",
        "debit_note_lines",
        "debit_notes",
        "purchase_bill_lines",
        "purchase_bills",
        "purchase_order_lines",
        "purchase_orders",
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
        await migratorPool.query(`DELETE FROM ${t} WHERE organization_id = $1::uuid`, [orgId]);
      }
      await migratorDb.delete(organizations).where(eq(organizations.id, orgId));
      await migratorDb.delete(authUsers).where(eq(authUsers.id, ownerUserId));
    } finally {
      await migratorPool.end();
      await closeDbPool();
    }
  });

  it("1. B1: rejects invalid branch codes via schema validation", () => {
    const base = { companyId, name: "Bad Branch", stateCode: "24" };
    expect(createBranchSchema.safeParse({ ...base, code: "SURAT_LONG" }).success).toBe(false);
    expect(createBranchSchema.safeParse({ ...base, code: "A" }).success).toBe(false);
    expect(createBranchSchema.safeParse({ ...base, code: "HO/1" }).success).toBe(false);
    expect(createBranchSchema.safeParse({ ...base, code: "MUM1" }).success).toBe(true);
  });

  it("2. B1: posts all document types from BOTH HO and SRT branches without collision and locks branch.code", async () => {
    const line = {
      itemId: goodItemId,
      itemType: "GOODS" as const,
      quantity: "1",
      unitPrice: "1000.0000",
      discountAmount: "0.0000",
      taxRateId: gst18Id,
    };

    // Quotations (company-wide)
    const q1 = await createQuotation(ownerCtx, {
      companyId,
      branchId: branchHoId,
      customerId,
      quotationDate: "2026-05-01",
      lines: [line],
    });
    const q2 = await createQuotation(ownerCtx, {
      companyId,
      branchId: branchSrtId,
      customerId,
      quotationDate: "2026-05-01",
      lines: [line],
    });
    expect(q1.quotationNumber).toBe("QTN/26-27/0001");
    expect(q2.quotationNumber).toBe("QTN/26-27/0002");

    // Sales Orders (company-wide)
    const so1 = await createSalesOrder(ownerCtx, {
      companyId,
      branchId: branchHoId,
      customerId,
      orderDate: "2026-05-02",
      lines: [line],
    });
    const so2 = await createSalesOrder(ownerCtx, {
      companyId,
      branchId: branchSrtId,
      customerId,
      orderDate: "2026-05-02",
      lines: [line],
    });
    expect(so1.orderNumber).toBe("SO/26-27/0001");
    expect(so2.orderNumber).toBe("SO/26-27/0002");

    // Sales Invoices (branch-scoped, <= 16 chars)
    const invHoDraft = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId: branchHoId,
      warehouseId,
      customerId,
      invoiceDate: "2026-05-03",
      dueDate: "2026-06-03",
      lines: [{ ...line, quantity: "2" }],
    });
    const invSrtDraft = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId: branchSrtId,
      warehouseId,
      customerId,
      invoiceDate: "2026-05-03",
      dueDate: "2026-06-03",
      lines: [{ ...line, quantity: "2" }],
    });
    const invHo = await postSalesInvoice(ownerCtx, invHoDraft.id, `s1-inv-ho-${runSuffix}`);
    const invSrt = await postSalesInvoice(ownerCtx, invSrtDraft.id, `s1-inv-srt-${runSuffix}`);
    expect(invHo.result.invoiceNumber).toBe("HO-I/2627/0001");
    expect(invSrt.result.invoiceNumber).toBe("SRT-I/2627/0001");
    expect(invHo.result.invoiceNumber.length).toBeLessThanOrEqual(16);
    expect(invSrt.result.invoiceNumber.length).toBeLessThanOrEqual(16);

    // Journal entries from both branches are sequential & company-wide
    const jes = await withTenantTx(orgId, (tx) =>
      tx
        .select({ entryNumber: journalEntries.entryNumber, id: journalEntries.id })
        .from(journalEntries)
        .where(eq(journalEntries.companyId, companyId)),
    );
    const jeById = new Map(jes.map((j) => [j.id, j.entryNumber]));
    expect(jeById.get(invHo.result.journalEntryId)).not.toBe(
      jeById.get(invSrt.result.journalEntryId),
    );

    // Credit Notes (branch-scoped, <= 16 chars)
    const cnHoDraft = await createDraftCreditNote(ownerCtx, {
      salesInvoiceId: invHoDraft.id,
      creditNoteDate: "2026-05-04",
      reason: "HO partial return",
      restockItems: false,
      lines: [{ salesInvoiceLineId: invHoDraft.lines[0]!.id, quantity: "1" }],
    });
    const cnSrtDraft = await createDraftCreditNote(ownerCtx, {
      salesInvoiceId: invSrtDraft.id,
      creditNoteDate: "2026-05-04",
      reason: "SRT partial return",
      restockItems: false,
      lines: [{ salesInvoiceLineId: invSrtDraft.lines[0]!.id, quantity: "1" }],
    });
    const cnHo = await postCreditNote(ownerCtx, cnHoDraft.id, `s1-cn-ho-${runSuffix}`);
    const cnSrt = await postCreditNote(ownerCtx, cnSrtDraft.id, `s1-cn-srt-${runSuffix}`);
    expect(cnHo.result.creditNoteNumber).toBe("HO-C/2627/0001");
    expect(cnSrt.result.creditNoteNumber).toBe("SRT-C/2627/0001");
    expect(cnHo.result.creditNoteNumber.length).toBeLessThanOrEqual(16);
    expect(cnSrt.result.creditNoteNumber.length).toBeLessThanOrEqual(16);

    // Payment Receipts (company-wide)
    const recHo = await recordPaymentReceipt(
      ownerCtx,
      {
        companyId,
        branchId: branchHoId,
        customerId,
        paymentDate: "2026-05-05",
        paymentMode: "BANK_TRANSFER",
        netAmount: "100.0000",
        tdsAmount: "0.0000",
        allocations: [{ salesInvoiceId: invHoDraft.id, amount: "100.0000" }],
      },
      `s1-rec-ho-${runSuffix}`,
    );
    const recSrt = await recordPaymentReceipt(
      ownerCtx,
      {
        companyId,
        branchId: branchSrtId,
        customerId,
        paymentDate: "2026-05-05",
        paymentMode: "BANK_TRANSFER",
        netAmount: "100.0000",
        tdsAmount: "0.0000",
        allocations: [{ salesInvoiceId: invSrtDraft.id, amount: "100.0000" }],
      },
      `s1-rec-srt-${runSuffix}`,
    );
    expect(recHo.result.paymentNumber).toBe("RCPT/26-27/0001");
    expect(recSrt.result.paymentNumber).toBe("RCPT/26-27/0002");

    // Purchase Orders (company-wide)
    const poHo = await createPurchaseOrder(ownerCtx, {
      companyId,
      branchId: branchHoId,
      vendorId,
      orderDate: "2026-05-06",
      lines: [{ ...line, unitPrice: "500.0000" }],
    });
    const poSrt = await createPurchaseOrder(ownerCtx, {
      companyId,
      branchId: branchSrtId,
      vendorId,
      orderDate: "2026-05-06",
      lines: [{ ...line, unitPrice: "500.0000" }],
    });
    expect(poHo.orderNumber).toBe("PO/26-27/0001");
    expect(poSrt.orderNumber).toBe("PO/26-27/0002");

    // Purchase Bills (company-wide)
    const pbHoDraft = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId: branchHoId,
      warehouseId,
      vendorId,
      billDate: "2026-05-07",
      dueDate: "2026-06-07",
      tdsAmount: "0.0000",
      lines: [{ ...line, quantity: "2", unitPrice: "500.0000" }],
    });
    const pbSrtDraft = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId: branchSrtId,
      warehouseId,
      vendorId,
      billDate: "2026-05-07",
      dueDate: "2026-06-07",
      tdsAmount: "0.0000",
      lines: [{ ...line, quantity: "2", unitPrice: "500.0000" }],
    });
    const pbHo = await postPurchaseBill(ownerCtx, pbHoDraft.id, `s1-pb-ho-${runSuffix}`);
    const pbSrt = await postPurchaseBill(ownerCtx, pbSrtDraft.id, `s1-pb-srt-${runSuffix}`);
    expect(pbHo.result.billNumber).toBe("PB/26-27/0001");
    expect(pbSrt.result.billNumber).toBe("PB/26-27/0002");

    // Debit Notes (company-wide)
    const dnHoDraft = await createDraftDebitNote(ownerCtx, {
      purchaseBillId: pbHoDraft.id,
      debitNoteDate: "2026-05-08",
      reason: "HO rate variance",
      returnStockItems: false,
      lines: [{ purchaseBillLineId: pbHoDraft.lines[0]!.id, quantity: "1" }],
    });
    const dnSrtDraft = await createDraftDebitNote(ownerCtx, {
      purchaseBillId: pbSrtDraft.id,
      debitNoteDate: "2026-05-08",
      reason: "SRT rate variance",
      returnStockItems: false,
      lines: [{ purchaseBillLineId: pbSrtDraft.lines[0]!.id, quantity: "1" }],
    });
    const dnHo = await postDebitNote(ownerCtx, dnHoDraft.id, `s1-dn-ho-${runSuffix}`);
    const dnSrt = await postDebitNote(ownerCtx, dnSrtDraft.id, `s1-dn-srt-${runSuffix}`);
    expect(dnHo.result.debitNoteNumber).toBe("DN/26-27/0001");
    expect(dnSrt.result.debitNoteNumber).toBe("DN/26-27/0002");

    // Payments Made (company-wide)
    const payHo = await recordPaymentMade(
      ownerCtx,
      {
        companyId,
        branchId: branchHoId,
        vendorId,
        paymentDate: "2026-05-09",
        paymentMode: "BANK_TRANSFER",
        netAmount: "100.0000",
        tdsAmount: "0.0000",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: pbHoDraft.id, amount: "100.0000" }],
      },
      `s1-pay-ho-${runSuffix}`,
    );
    const paySrt = await recordPaymentMade(
      ownerCtx,
      {
        companyId,
        branchId: branchSrtId,
        vendorId,
        paymentDate: "2026-05-09",
        paymentMode: "BANK_TRANSFER",
        netAmount: "100.0000",
        tdsAmount: "0.0000",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: pbSrtDraft.id, amount: "100.0000" }],
      },
      `s1-pay-srt-${runSuffix}`,
    );
    expect(payHo.result.paymentNumber).toBe("PAY/26-27/0001");
    expect(paySrt.result.paymentNumber).toBe("PAY/26-27/0002");

    // Branch code immutability after statutory documents issued
    await expect(updateBranch(ownerCtx, branchSrtId, { code: "SRT2" })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it("3. Draft placeOfSupplyStateCode-only updates recalculate GST on all 5 document types", async () => {
    const line = {
      itemId: goodItemId,
      itemType: "GOODS" as const,
      quantity: "1",
      unitPrice: "1000.0000",
      discountAmount: "0.0000",
      taxRateId: gst18Id,
    };

    // Sales Invoice
    const inv = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId: branchHoId,
      warehouseId,
      customerId,
      invoiceDate: "2026-06-01",
      dueDate: "2026-07-01",
      placeOfSupplyStateCode: "24",
      lines: [line],
    });
    expect(inv.supplyType).toBe("INTRA_STATE");
    await updateDraftInvoice(ownerCtx, inv.id, { placeOfSupplyStateCode: "27" });
    const invAfter = await getInvoiceById(ownerCtx, inv.id);
    expect(invAfter.supplyType).toBe("INTER_STATE");
    expect(invAfter.totalCgst).toBe("0.0000");
    expect(invAfter.totalSgst).toBe("0.0000");
    expect(invAfter.totalIgst).toBe("180.0000");
    const invLinesAfter = await withTenantTx(orgId, (tx) =>
      tx.select().from(salesInvoiceLines).where(eq(salesInvoiceLines.salesInvoiceId, inv.id)),
    );
    expect(invLinesAfter[0]!.igstAmount).toBe("180.0000");

    // Quotation
    const qt = await createQuotation(ownerCtx, {
      companyId,
      branchId: branchHoId,
      customerId,
      quotationDate: "2026-06-01",
      placeOfSupplyStateCode: "24",
      lines: [line],
    });
    expect(qt.supplyType).toBe("INTRA_STATE");
    await updateQuotation(ownerCtx, qt.id, { placeOfSupplyStateCode: "27" });
    const qtAfter = await getQuotationById(ownerCtx, qt.id);
    expect(qtAfter.supplyType).toBe("INTER_STATE");
    expect(qtAfter.totalCgst).toBe("0.0000");
    expect(qtAfter.totalSgst).toBe("0.0000");
    expect(qtAfter.totalIgst).toBe("180.0000");
    const qtLinesAfter = await withTenantTx(orgId, (tx) =>
      tx.select().from(quotationLines).where(eq(quotationLines.quotationId, qt.id)),
    );
    expect(qtLinesAfter[0]!.igstAmount).toBe("180.0000");

    // Non-DRAFT quotation rejects POS edit
    await updateQuotation(ownerCtx, qt.id, { status: "SENT" });
    await expect(
      updateQuotation(ownerCtx, qt.id, { placeOfSupplyStateCode: "24" }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Sales Order
    const so = await createSalesOrder(ownerCtx, {
      companyId,
      branchId: branchHoId,
      customerId,
      orderDate: "2026-06-01",
      placeOfSupplyStateCode: "24",
      lines: [line],
    });
    expect(so.supplyType).toBe("INTRA_STATE");
    await updateSalesOrder(ownerCtx, so.id, { placeOfSupplyStateCode: "27" });
    const soAfter = await getSalesOrderById(ownerCtx, so.id);
    expect(soAfter.supplyType).toBe("INTER_STATE");
    expect(soAfter.totalCgst).toBe("0.0000");
    expect(soAfter.totalSgst).toBe("0.0000");
    expect(soAfter.totalIgst).toBe("180.0000");
    const soLinesAfter = await withTenantTx(orgId, (tx) =>
      tx.select().from(salesOrderLines).where(eq(salesOrderLines.salesOrderId, so.id)),
    );
    expect(soLinesAfter[0]!.igstAmount).toBe("180.0000");

    // Purchase Bill
    const pb = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId: branchHoId,
      warehouseId,
      vendorId,
      billDate: "2026-06-01",
      dueDate: "2026-07-01",
      tdsAmount: "0.0000",
      placeOfSupplyStateCode: "24",
      lines: [line],
    });
    expect(pb.supplyType).toBe("INTRA_STATE");
    await updateDraftPurchaseBill(ownerCtx, pb.id, { placeOfSupplyStateCode: "27" });
    const pbAfter = await getPurchaseBillById(ownerCtx, pb.id);
    expect(pbAfter.supplyType).toBe("INTER_STATE");
    expect(pbAfter.totalCgst).toBe("0.0000");
    expect(pbAfter.totalSgst).toBe("0.0000");
    expect(pbAfter.totalIgst).toBe("180.0000");
    const pbLinesAfter = await withTenantTx(orgId, (tx) =>
      tx.select().from(purchaseBillLines).where(eq(purchaseBillLines.purchaseBillId, pb.id)),
    );
    expect(pbLinesAfter[0]!.igstAmount).toBe("180.0000");

    // Purchase Order
    const po = await createPurchaseOrder(ownerCtx, {
      companyId,
      branchId: branchHoId,
      vendorId,
      orderDate: "2026-06-01",
      placeOfSupplyStateCode: "24",
      lines: [line],
    });
    expect(po.supplyType).toBe("INTRA_STATE");
    await updatePurchaseOrder(ownerCtx, po.id, { placeOfSupplyStateCode: "27" });
    const poAfter = await getPurchaseOrderById(ownerCtx, po.id);
    expect(poAfter.supplyType).toBe("INTER_STATE");
    expect(poAfter.totalCgst).toBe("0.0000");
    expect(poAfter.totalSgst).toBe("0.0000");
    expect(poAfter.totalIgst).toBe("180.0000");
    const poLinesAfter = await withTenantTx(orgId, (tx) =>
      tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, po.id)),
    );
    expect(poLinesAfter[0]!.igstAmount).toBe("180.0000");
  });

  it("4. Deposit account guard restricts receipts & payments to active Cash/Bank payment accounts", async () => {
    const line = {
      itemId: goodItemId,
      itemType: "GOODS" as const,
      quantity: "1",
      unitPrice: "1000.0000",
      discountAmount: "0.0000",
      taxRateId: gst18Id,
    };

    // Custom EXPENSE with isPaymentAccount=true rejected
    await expect(
      createGlAccount(ownerCtx, {
        companyId,
        code: "5999",
        name: "Invalid Payment Expense",
        accountType: "EXPENSE",
        isPaymentAccount: true,
        isActive: true,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // System CASH/BANK cannot be unmarked
    await expect(
      updateGlAccount(ownerCtx, glByRole.get("CASH")!, { isPaymentAccount: false }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Custom ASSET bank account with isPaymentAccount=true succeeds
    const hdfc = await createGlAccount(ownerCtx, {
      companyId,
      code: "1120",
      name: "HDFC Current Account",
      accountType: "ASSET",
      isPaymentAccount: true,
      isActive: true,
    });
    expect(hdfc.isPaymentAccount).toBe(true);

    // Invoice & bill for settlement tests
    const invDraft = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId: branchHoId,
      warehouseId,
      customerId,
      invoiceDate: "2026-06-10",
      dueDate: "2026-07-10",
      lines: [line],
    });
    await postSalesInvoice(ownerCtx, invDraft.id, `s1-dep-inv-${runSuffix}`);

    const pbDraft = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId: branchHoId,
      warehouseId,
      vendorId,
      billDate: "2026-06-10",
      dueDate: "2026-07-10",
      tdsAmount: "0.0000",
      lines: [{ ...line, unitPrice: "500.0000" }],
    });
    await postPurchaseBill(ownerCtx, pbDraft.id, `s1-dep-pb-${runSuffix}`);

    // Reject SALES and AR on receipt
    for (const role of ["SALES", "AR"] as const) {
      await expect(
        recordPaymentReceipt(
          ownerCtx,
          {
            companyId,
            branchId: branchHoId,
            customerId,
            paymentDate: "2026-06-11",
            paymentMode: "BANK_TRANSFER",
            depositAccountId: glByRole.get(role)!,
            netAmount: "100.0000",
            tdsAmount: "0.0000",
            allocations: [{ salesInvoiceId: invDraft.id, amount: "100.0000" }],
          },
          `s1-bad-rec-${role}-${runSuffix}`,
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    }

    // Reject PURCHASE_EXPENSE and AP on payment made
    for (const role of ["PURCHASE_EXPENSE", "AP"] as const) {
      await expect(
        recordPaymentMade(
          ownerCtx,
          {
            companyId,
            branchId: branchHoId,
            vendorId,
            paymentDate: "2026-06-11",
            paymentMode: "BANK_TRANSFER",
            depositAccountId: glByRole.get(role)!,
            netAmount: "100.0000",
            tdsAmount: "0.0000",
            overrideTdsGuard: false,
            allocations: [{ purchaseBillId: pbDraft.id, amount: "100.0000" }],
          },
          `s1-bad-pay-${role}-${runSuffix}`,
        ),
      ).rejects.toBeInstanceOf(ValidationError);
    }

    // Custom HDFC Current Account works for both receipt & payment
    const goodRec = await recordPaymentReceipt(
      ownerCtx,
      {
        companyId,
        branchId: branchHoId,
        customerId,
        paymentDate: "2026-06-12",
        paymentMode: "BANK_TRANSFER",
        depositAccountId: hdfc.id,
        netAmount: "100.0000",
        tdsAmount: "0.0000",
        allocations: [{ salesInvoiceId: invDraft.id, amount: "100.0000" }],
      },
      `s1-hdfc-rec-${runSuffix}`,
    );
    const savedRec = await getReceiptById(ownerCtx, goodRec.result.receiptId);
    expect(savedRec.depositAccountId).toBe(hdfc.id);

    const goodPay = await recordPaymentMade(
      ownerCtx,
      {
        companyId,
        branchId: branchHoId,
        vendorId,
        paymentDate: "2026-06-12",
        paymentMode: "BANK_TRANSFER",
        depositAccountId: hdfc.id,
        netAmount: "100.0000",
        tdsAmount: "0.0000",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: pbDraft.id, amount: "100.0000" }],
      },
      `s1-hdfc-pay-${runSuffix}`,
    );
    const savedPay = await getPaymentMadeById(ownerCtx, goodPay.result.paymentId);
    expect(savedPay.depositAccountId).toBe(hdfc.id);
  });
});
