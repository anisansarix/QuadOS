import crypto from "node:crypto";
import { config as loadEnv } from "dotenv";
import Decimal from "decimal.js";
import { and, eq } from "drizzle-orm";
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
import { createManualJournal, reverseJournalEntry } from "@/modules/accounting";
import { createItem, createParty, listGlAccounts, listTaxRates } from "@/modules/masters";
import { onboardOrganization, updateCompanyPeriodLock } from "@/modules/platform";
import {
  applyPaymentAdvanceToBills,
  createDraftPurchaseBill,
  getPurchaseBillById,
  postPurchaseBill,
  recordPaymentMade,
  voidPurchaseBill,
} from "@/modules/purchases";
import { getGstSalesRegister, getPartyAgingReport, getTrialBalance } from "@/modules/reports";
import {
  applyReceiptAdvanceToInvoices,
  createDraftInvoice,
  getInvoiceById,
  postSalesInvoice,
  recordPaymentReceipt,
  voidPaymentReceipt,
  voidSalesInvoice,
} from "@/modules/sales";
import { createAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES, type Permission } from "@/server/auth/permissions";
import { closeDbPool, getDb, withTenantTx } from "@/server/db";
import * as schema from "@/server/db/schema";
import { journalReversals, payments, stockBalances } from "@/server/db/schema";
import { ConflictError, ValidationError } from "@/server/http/errors";

describe("Step 5: B6 Reversals, Manual Journals/Contra, Advances & Period Locks (quados_test as quados_app)", () => {
  const runSuffix = crypto.randomBytes(4).toString("hex");
  const auth = createAuth(getDb());

  let ownerCtx: TenantContext;
  let orgId: string;
  let companyId: string;
  let branchId: string;
  let warehouseId: string;
  let customerId: string;
  let vendorId: string;
  let goodsItemId: string;
  let gst18Id: string;
  let glByRole: Map<string, string>;

  let orgBId: string;
  let ownerBCtx: TenantContext;

  const createdOrgIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    const emailA = `s5-owner-a-${runSuffix}@example.in`;
    const signUpA = await auth.api.signUpEmail({
      body: { name: "Step5 Owner", email: emailA, password: "Password#1234" },
    });
    createdUserIds.push(signUpA.user.id);
    const [sessionA] = await getDb()
      .select({ id: schema.authSessions.id })
      .from(schema.authSessions)
      .where(eq(schema.authSessions.userId, signUpA.user.id))
      .limit(1);

    const onboardA = await onboardOrganization(
      { id: signUpA.user.id, email: signUpA.user.email, name: signUpA.user.name },
      sessionA!.id,
      {
        organizationName: `Step5 Org A ${runSuffix}`,
        slug: `s5-org-a-${runSuffix}`,
        company: {
          name: "Step5 Co A",
          legalName: "Step5 Co A Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: {
          name: "Head Office",
          code: "HO",
          stateCode: "24",
          gstin: `24AABCS1234F1Z${computeGstinCheckDigit("24AABCS1234F1Z")}`,
        },
      },
    );
    orgId = onboardA.organizationId;
    companyId = onboardA.companyId;
    branchId = onboardA.branchId;
    warehouseId = onboardA.warehouseId!;
    createdOrgIds.push(orgId);

    const ownerRole = SYSTEM_ROLES.find((r) => r.slug === "owner")!;
    ownerCtx = {
      user: { id: signUpA.user.id, email: signUpA.user.email, name: signUpA.user.name },
      organizationId: orgId,
      membershipId: onboardA.membershipId,
      role: { id: crypto.randomUUID(), slug: "owner", name: "Owner" },
      permissions: ownerRole.permissions as readonly Permission[],
    };

    const emailB = `s5-owner-b-${runSuffix}@example.in`;
    const signUpB = await auth.api.signUpEmail({
      body: { name: "Step5 Owner B", email: emailB, password: "Password#1234" },
    });
    createdUserIds.push(signUpB.user.id);
    const [sessionB] = await getDb()
      .select({ id: schema.authSessions.id })
      .from(schema.authSessions)
      .where(eq(schema.authSessions.userId, signUpB.user.id))
      .limit(1);

    const onboardB = await onboardOrganization(
      { id: signUpB.user.id, email: signUpB.user.email, name: signUpB.user.name },
      sessionB!.id,
      {
        organizationName: `Step5 Org B ${runSuffix}`,
        slug: `s5-org-b-${runSuffix}`,
        company: {
          name: "Step5 Co B",
          legalName: "Step5 Co B Pvt Ltd",
          financialYearStartMonth: 4,
          roundingMode: "nearest_rupee",
          moduleFlags: { inventory: true, services: true },
        },
        branch: { name: "Head Office", code: "HO", stateCode: "27" },
      },
    );
    orgBId = onboardB.organizationId;
    createdOrgIds.push(orgBId);
    ownerBCtx = {
      user: { id: signUpB.user.id, email: signUpB.user.email, name: signUpB.user.name },
      organizationId: orgBId,
      membershipId: onboardB.membershipId,
      role: { id: crypto.randomUUID(), slug: "owner", name: "Owner" },
      permissions: ownerRole.permissions as readonly Permission[],
    };

    const accounts = await listGlAccounts(ownerCtx, { companyId });
    glByRole = new Map(accounts.filter((a) => a.systemRole).map((a) => [a.systemRole!, a.id]));

    const rates = await listTaxRates(ownerCtx, { companyId });
    gst18Id = rates.find((r) => r.code === "GST_18")!.id;

    const cust = await createParty(ownerCtx, {
      companyId,
      partyType: "CUSTOMER",
      code: "CUST-S5",
      name: "Step5 Customer",
      gstin: `24AABCC1234F1Z${computeGstinCheckDigit("24AABCC1234F1Z")}`,
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    customerId = cust.id;

    const vend = await createParty(ownerCtx, {
      companyId,
      partyType: "VENDOR",
      code: "VEND-S5",
      name: "Step5 Vendor",
      gstin: `24AABCV1234F1Z${computeGstinCheckDigit("24AABCV1234F1Z")}`,
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    vendorId = vend.id;

    const good = await createItem(ownerCtx, {
      companyId,
      itemType: "GOODS",
      sku: "WIDGET-S5",
      name: "Step5 Widget",
      hsnSacCode: "8471",
      unitOfMeasure: "NOS",
      trackInventory: true,
      defaultTaxRateId: gst18Id,
      salePrice: "200.0000",
      purchasePrice: "100.0000",
      isActive: true,
    });
    goodsItemId = good.id;
  });

  afterAll(async () => {
    const migratorPool = new Pool({ connectionString: testMigratorUrl });
    const adminDb = drizzle(migratorPool, { schema });
    try {
      for (const id of createdOrgIds) {
        await adminDb.delete(journalReversals).where(eq(journalReversals.organizationId, id));
        await adminDb
          .delete(schema.paymentAllocations)
          .where(eq(schema.paymentAllocations.organizationId, id));
        await adminDb.delete(payments).where(eq(payments.organizationId, id));
        await adminDb
          .delete(schema.salesInvoiceLines)
          .where(eq(schema.salesInvoiceLines.organizationId, id));
        await adminDb
          .delete(schema.salesInvoices)
          .where(eq(schema.salesInvoices.organizationId, id));
        await adminDb
          .delete(schema.purchaseBillLines)
          .where(eq(schema.purchaseBillLines.organizationId, id));
        await adminDb
          .delete(schema.purchaseBills)
          .where(eq(schema.purchaseBills.organizationId, id));
        await adminDb
          .delete(schema.stockLedgerEntries)
          .where(eq(schema.stockLedgerEntries.organizationId, id));
        await adminDb.delete(stockBalances).where(eq(stockBalances.organizationId, id));
        await adminDb.delete(schema.journalLines).where(eq(schema.journalLines.organizationId, id));
        await adminDb
          .delete(schema.journalEntries)
          .where(eq(schema.journalEntries.organizationId, id));
        await adminDb
          .delete(schema.idempotencyKeys)
          .where(eq(schema.idempotencyKeys.organizationId, id));
        await adminDb
          .delete(schema.documentSequences)
          .where(eq(schema.documentSequences.organizationId, id));
        await adminDb.delete(schema.auditLogs).where(eq(schema.auditLogs.organizationId, id));
        await adminDb.delete(schema.items).where(eq(schema.items.organizationId, id));
        await adminDb.delete(schema.parties).where(eq(schema.parties.organizationId, id));
        await adminDb.delete(schema.warehouses).where(eq(schema.warehouses.organizationId, id));
        await adminDb.delete(schema.branches).where(eq(schema.branches.organizationId, id));
        await adminDb.delete(schema.glAccounts).where(eq(schema.glAccounts.organizationId, id));
        await adminDb.delete(schema.taxRates).where(eq(schema.taxRates.organizationId, id));
        await adminDb
          .delete(schema.organizationMemberships)
          .where(eq(schema.organizationMemberships.organizationId, id));
        await adminDb.delete(schema.roles).where(eq(schema.roles.organizationId, id));
        await adminDb.delete(schema.companies).where(eq(schema.companies.organizationId, id));
        await adminDb.delete(schema.organizations).where(eq(schema.organizations.id, id));
      }
      for (const userId of createdUserIds) {
        await adminDb.delete(schema.authSessions).where(eq(schema.authSessions.userId, userId));
        await adminDb.delete(schema.authAccounts).where(eq(schema.authAccounts.userId, userId));
        await adminDb.delete(schema.authUsers).where(eq(schema.authUsers.id, userId));
      }
    } finally {
      await migratorPool.end();
      await closeDbPool();
    }
  });

  it("1. Period Lock & Future-Date Guard block far-future dates and closed periods", async () => {
    // Future-date guard rejects 2031-01-01
    const futureDraft = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId,
      invoiceDate: "2031-01-01",
      dueDate: "2031-01-31",
      placeOfSupplyStateCode: "24",
      lines: [
        {
          itemType: "GOODS",
          itemId: goodsItemId,
          description: "Future widget",
          quantity: "1.0000",
          unitPrice: "200.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await expect(postSalesInvoice(ownerCtx, futureDraft.id, `s5-fut-${runSuffix}`)).rejects.toThrow(
      /FUTURE_DATE_NOT_ALLOWED/,
    );

    // Lock books through 2026-04-30
    await updateCompanyPeriodLock(ownerCtx, companyId, {
      booksLockedThrough: "2026-04-30",
      maxFuturePostingDays: 30,
      reason: "Close April 2026 books",
    });

    await expect(
      createManualJournal(
        ownerCtx,
        {
          companyId,
          branchId,
          voucherType: "MANUAL",
          entryDate: "2026-04-30",
          narration: "Blocked April entry",
          lines: [
            { glAccountId: glByRole.get("BANK")!, debit: "100.0000", credit: "0.0000" },
            {
              glAccountId: glByRole.get("OPENING_BALANCE_EQUITY")!,
              debit: "0.0000",
              credit: "100.0000",
            },
          ],
        },
        `s5-lock-blk-${runSuffix}`,
      ),
    ).rejects.toThrow(/PERIOD_LOCKED/);

    // 2026-05-01 succeeds
    const allowed = await createManualJournal(
      ownerCtx,
      {
        companyId,
        branchId,
        voucherType: "MANUAL",
        entryDate: "2026-05-01",
        narration: "Allowed May entry",
        lines: [
          { glAccountId: glByRole.get("BANK")!, debit: "50000.0000", credit: "0.0000" },
          {
            glAccountId: glByRole.get("OPENING_BALANCE_EQUITY")!,
            debit: "0.0000",
            credit: "50000.0000",
          },
        ],
      },
      `s5-lock-ok-${runSuffix}`,
    );
    expect(allowed.result.journalEntryId).toBeTruthy();

    // Unlock books for subsequent tests
    await updateCompanyPeriodLock(ownerCtx, companyId, {
      booksLockedThrough: null,
      maxFuturePostingDays: 30,
      reason: "Re-open for remaining test scenarios",
    });
  });

  it("2. Manual Journals, Contra validation, AR party guard, Reversal & double-reversal block", async () => {
    // CONTRA rejects non-payment accounts
    await expect(
      createManualJournal(
        ownerCtx,
        {
          companyId,
          branchId,
          voucherType: "CONTRA",
          entryDate: "2026-05-02",
          narration: "Invalid contra",
          lines: [
            { glAccountId: glByRole.get("SALES")!, debit: "1000.0000", credit: "0.0000" },
            { glAccountId: glByRole.get("BANK")!, debit: "0.0000", credit: "1000.0000" },
          ],
        },
        `s5-contra-bad-${runSuffix}`,
      ),
    ).rejects.toBeInstanceOf(ValidationError);

    // Valid CONTRA Cash <-> Bank
    const contra = await createManualJournal(
      ownerCtx,
      {
        companyId,
        branchId,
        voucherType: "CONTRA",
        entryDate: "2026-05-02",
        narration: "Petty cash withdrawal",
        lines: [
          { glAccountId: glByRole.get("CASH")!, debit: "5000.0000", credit: "0.0000" },
          { glAccountId: glByRole.get("BANK")!, debit: "0.0000", credit: "5000.0000" },
        ],
      },
      `s5-contra-ok-${runSuffix}`,
    );
    expect(contra.result.journalEntryId).toBeTruthy();

    // MANUAL AR line without partyId fails
    await expect(
      createManualJournal(
        ownerCtx,
        {
          companyId,
          branchId,
          voucherType: "MANUAL",
          entryDate: "2026-05-02",
          narration: "Missing AR party",
          lines: [
            { glAccountId: glByRole.get("AR")!, debit: "500.0000", credit: "0.0000" },
            { glAccountId: glByRole.get("BANK")!, debit: "0.0000", credit: "500.0000" },
          ],
        },
        `s5-ar-noparty-${runSuffix}`,
      ),
    ).rejects.toThrow(/PARTY_REQUIRED_FOR_AR_AP/);

    // Reverse the CONTRA entry
    const reversed = await reverseJournalEntry(
      ownerCtx,
      contra.result.journalEntryId,
      { reversalDate: "2026-05-03", reason: "Posted wrong bank account" },
      `s5-rev-1-${runSuffix}`,
    );
    expect(reversed.result.reversingJournalEntryId).toBeTruthy();

    // Double-reversal blocked
    await expect(
      reverseJournalEntry(
        ownerCtx,
        contra.result.journalEntryId,
        { reversalDate: "2026-05-04", reason: "Retry reversal" },
        `s5-rev-2-${runSuffix}`,
      ),
    ).rejects.toThrow(/JOURNAL_ALREADY_REVERSED/);

    // Cash balance nets back to 0.0000
    const tb = await getTrialBalance(ownerCtx, {
      companyId,
      fromDate: "2026-04-01",
      toDate: "2026-05-31",
    });
    const cashRow = tb.rows.find((r) => r.glAccountId === glByRole.get("CASH"));
    expect(cashRow?.closingDebit ?? "0.0000").toBe("0.0000");

    // Cross-tenant RLS & REVOKE UPDATE, DELETE on journal_reversals
    const orgBReversals = await withTenantTx(orgBId, async (tx) =>
      tx.select().from(journalReversals),
    );
    expect(orgBReversals).toHaveLength(0);

    await expect(
      withTenantTx(ownerBCtx.organizationId, async () =>
        getDb()
          .update(journalReversals)
          .set({ reason: "tampered" })
          .where(eq(journalReversals.companyId, companyId)),
      ),
    ).rejects.toThrow();

    await expect(
      withTenantTx(orgId, async (tx) =>
        tx.delete(journalReversals).where(eq(journalReversals.companyId, companyId)),
      ),
    ).rejects.toThrow();
  });

  it("3. Void Invoice, Purchase Bill & Payment restore stock, balances, and drop from reports", async () => {
    // Stock-in 10 units via Purchase Bill
    const draftBill = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      vendorId,
      billDate: "2026-05-05",
      dueDate: "2026-06-04",
      placeOfSupplyStateCode: "24",
      vendorBillNumber: `VB-S5-${runSuffix}`,
      tdsAmount: "0.0000",
      lines: [
        {
          itemType: "GOODS",
          itemId: goodsItemId,
          description: "Widget stock-in",
          quantity: "10.0000",
          unitPrice: "100.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    const postedBill = await postPurchaseBill(ownerCtx, draftBill.id, `s5-pb-post-${runSuffix}`);

    // Sell 4 units via Sales Invoice
    const draftInv = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId,
      invoiceDate: "2026-05-06",
      dueDate: "2026-06-05",
      placeOfSupplyStateCode: "24",
      lines: [
        {
          itemType: "GOODS",
          itemId: goodsItemId,
          description: "Widget sale",
          quantity: "4.0000",
          unitPrice: "200.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    const postedInv = await postSalesInvoice(ownerCtx, draftInv.id, `s5-inv-post-${runSuffix}`);

    // Direct journal reversal on SALES_INVOICE must be refused
    await expect(
      reverseJournalEntry(
        ownerCtx,
        postedInv.result.journalEntryId,
        { reversalDate: "2026-05-07", reason: "Try direct reverse" },
        `s5-inv-dirrev-${runSuffix}`,
      ),
    ).rejects.toThrow(/USE_SOURCE_DOCUMENT_VOID_WORKFLOW/);

    // Cannot void Purchase Bill while 4 units are sold
    await expect(
      voidPurchaseBill(
        ownerCtx,
        draftBill.id,
        { voidDate: "2026-05-07", reason: "Try void before inv" },
        `s5-pb-void-blk-${runSuffix}`,
      ),
    ).rejects.toBeInstanceOf(ConflictError);

    // Record receipt against Invoice, then confirm Invoice void is blocked
    const receipt = await recordPaymentReceipt(
      ownerCtx,
      {
        companyId,
        branchId,
        customerId,
        paymentDate: "2026-05-07",
        paymentMode: "BANK_TRANSFER",
        netAmount: postedInv.result.grandTotal,
        tdsAmount: "0.0000",
        allocations: [{ salesInvoiceId: draftInv.id, amount: postedInv.result.grandTotal }],
      },
      `s5-rcpt-${runSuffix}`,
    );

    await expect(
      voidSalesInvoice(
        ownerCtx,
        draftInv.id,
        { voidDate: "2026-05-08", reason: "Has receipt" },
        `s5-inv-void-blk-${runSuffix}`,
      ),
    ).rejects.toThrow(/INVOICE_HAS_SETTLEMENTS/);

    // Void Receipt -> restores invoice balanceDue
    await voidPaymentReceipt(
      ownerCtx,
      receipt.result.receiptId,
      { voidDate: "2026-05-08", reason: "Bounced transfer" },
      `s5-rcpt-void-${runSuffix}`,
    );
    const invAfterRcptVoid = await getInvoiceById(ownerCtx, draftInv.id);
    expect(invAfterRcptVoid.balanceDue).toBe(postedInv.result.grandTotal);
    expect(invAfterRcptVoid.paymentStatus).toBe("UNPAID");

    // Void Sales Invoice -> restores stock from 6 -> 10, drops from GST sales register & aging
    await voidSalesInvoice(
      ownerCtx,
      draftInv.id,
      { voidDate: "2026-05-09", reason: "Order cancelled" },
      `s5-inv-void-${runSuffix}`,
    );
    const invAfterVoid = await getInvoiceById(ownerCtx, draftInv.id);
    expect(invAfterVoid.status).toBe("VOIDED");
    expect(invAfterVoid.balanceDue).toBe("0.0000");

    const gstSales = await getGstSalesRegister(ownerCtx, {
      companyId,
      fromDate: "2026-05-01",
      toDate: "2026-05-31",
    });
    expect(gstSales.rows.some((r) => r.documentNumber === postedInv.result.invoiceNumber)).toBe(
      false,
    );

    const aging = await getPartyAgingReport(ownerCtx, {
      companyId,
      direction: "AR",
      asOfDate: "2026-05-31",
    });
    expect(aging.rows.some((r) => r.partyId === customerId)).toBe(false);

    // Now Void Purchase Bill succeeds (stock 10 -> 0)
    await voidPurchaseBill(
      ownerCtx,
      draftBill.id,
      { voidDate: "2026-05-10", reason: "Vendor cancelled" },
      `s5-pb-void-ok-${runSuffix}`,
    );
    const billAfterVoid = await getPurchaseBillById(ownerCtx, draftBill.id);
    expect(billAfterVoid.status).toBe("VOIDED");
    expect(billAfterVoid.billNumber).toBe(postedBill.result.billNumber);

    const [bal] = await withTenantTx(orgId, async (tx) =>
      tx
        .select({ qtyOnHand: stockBalances.qtyOnHand })
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.organizationId, orgId),
            eq(stockBalances.warehouseId, warehouseId),
            eq(stockBalances.itemId, goodsItemId),
          ),
        ),
    );
    expect(toZero(bal?.qtyOnHand)).toBe("0.0000");
  });

  it("4. Customer & Vendor Advances apply to later invoices/bills with zero duplicate GL", async () => {
    // Customer advance of 10,000
    const custAdv = await recordPaymentReceipt(
      ownerCtx,
      {
        companyId,
        branchId,
        customerId,
        paymentDate: "2026-05-12",
        paymentMode: "BANK_TRANSFER",
        netAmount: "10000.0000",
        tdsAmount: "0.0000",
        allocations: [],
      },
      `s5-cadv-${runSuffix}`,
    );
    expect(custAdv.result.allocatedAmount).toBe("0.0000");
    expect(custAdv.result.unallocatedAmount).toBe("10000.0000");

    // Later service invoice for 6,000 (use 0% exempt/custom price -> 5000 + 900 GST = 5900, exact!)
    const invDraft = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId,
      invoiceDate: "2026-05-14",
      dueDate: "2026-06-13",
      placeOfSupplyStateCode: "24",
      lines: [
        {
          itemType: "SERVICE",
          description: "Consulting",
          hsnSacCode: "998314",
          quantity: "1.0000",
          unitPrice: "5000.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    const invPosted = await postSalesInvoice(ownerCtx, invDraft.id, `s5-cadv-inv-${runSuffix}`);
    expect(invPosted.result.grandTotal).toBe("5900.0000");

    const applied = await applyReceiptAdvanceToInvoices(
      ownerCtx,
      custAdv.result.receiptId,
      {
        applicationDate: "2026-05-15",
        allocations: [{ salesInvoiceId: invDraft.id, amount: "5900.0000" }],
      },
      `s5-cadv-apply-${runSuffix}`,
    );
    expect(applied.result.allocatedAmount).toBe("5900.0000");
    expect(applied.result.unallocatedAmount).toBe("4100.0000");

    const invAfter = await getInvoiceById(ownerCtx, invDraft.id);
    expect(invAfter.paymentStatus).toBe("PAID");
    expect(invAfter.balanceDue).toBe("0.0000");

    // Vendor advance of 8,000 applied to later 5,900 purchase bill
    const vendAdv = await recordPaymentMade(
      ownerCtx,
      {
        companyId,
        branchId,
        vendorId,
        paymentDate: "2026-05-12",
        paymentMode: "BANK_TRANSFER",
        netAmount: "8000.0000",
        tdsAmount: "0.0000",
        overrideTdsGuard: false,
        allocations: [],
      },
      `s5-vadv-${runSuffix}`,
    );
    expect(vendAdv.result.unallocatedAmount).toBe("8000.0000");

    const billDraft = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      vendorId,
      billDate: "2026-05-14",
      dueDate: "2026-06-13",
      placeOfSupplyStateCode: "24",
      vendorBillNumber: `VB-ADV-${runSuffix}`,
      tdsAmount: "0.0000",
      lines: [
        {
          itemType: "SERVICE",
          description: "Vendor service",
          hsnSacCode: "998314",
          quantity: "1.0000",
          unitPrice: "5000.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postPurchaseBill(ownerCtx, billDraft.id, `s5-vadv-bill-${runSuffix}`);

    const vendApplied = await applyPaymentAdvanceToBills(
      ownerCtx,
      vendAdv.result.paymentId,
      {
        applicationDate: "2026-05-15",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: billDraft.id, amount: "5900.0000" }],
      },
      `s5-vadv-apply-${runSuffix}`,
    );
    expect(vendApplied.result.allocatedAmount).toBe("5900.0000");
    expect(vendApplied.result.unallocatedAmount).toBe("2100.0000");

    const billAfter = await getPurchaseBillById(ownerCtx, billDraft.id);
    expect(billAfter.paymentStatus).toBe("PAID");
    expect(billAfter.balanceDue).toBe("0.0000");
  });
});

function toZero(val: string | undefined): string {
  return new Decimal(val ?? "0").toFixed(4);
}
