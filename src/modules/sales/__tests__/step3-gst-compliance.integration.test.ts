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
  createDraftDebitNote,
  createDraftPurchaseBill,
  postDebitNote,
  postPurchaseBill,
} from "@/modules/purchases";
import { getGstPurchaseRegister, getGstSalesRegister } from "@/modules/reports";
import {
  createDraftCreditNote,
  createDraftInvoice,
  postCreditNote,
  postSalesInvoice,
} from "@/modules/sales";
import { getAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES } from "@/server/auth/permissions";
import { closeDbPool, getDb, withTenantTx } from "@/server/db";
import { authSessions, authUsers, journalLines, organizations } from "@/server/db/schema";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

describe("Step 3 GST 2.0 compliance (slabs, effective dates, B2CL ₹1L, unregistered vendor & Sec 17(5) ITC)", () => {
  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const migratorPool = new Pool({ connectionString: testMigratorUrl });
  const migratorDb = drizzle(migratorPool);

  let ownerUserId: string;
  let orgId: string;
  let companyId: string;
  let branchId: string;
  let warehouseId: string;
  let ownerCtx: TenantContext;
  let unregInterCustomerId: string;
  let regVendorId: string;
  let unregVendorId: string;
  let goodItemId: string;
  let taxByCode: Map<string, { id: string; effectiveFrom: string; effectiveTo: string | null }>;
  let glByRole: Map<string, string>;

  beforeAll(async () => {
    const auth = getAuth();
    const res = await auth.api.signUpEmail({
      body: {
        name: "Step 3 Owner",
        email: `step3-owner-${runSuffix}@example.test`,
        password: `Step3Pass!${runSuffix}`,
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
        organizationName: `Step3 Org ${runSuffix}`,
        slug: `step3-${runSuffix}`,
        company: {
          name: "Step3 Co",
          legalName: "Step3 Co Pvt Ltd",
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
    branchId = onboard.branchId;
    warehouseId = onboard.warehouseId!;

    const ownerPerms = SYSTEM_ROLES.find((r) => r.slug === "owner")!.permissions;
    ownerCtx = {
      user: { id: ownerUserId, email: res.user.email, name: res.user.name },
      organizationId: orgId,
      membershipId: "step3-owner-membership",
      role: { id: "owner", slug: "owner", name: "Owner" },
      permissions: ownerPerms,
    };

    const rates = await listTaxRates(ownerCtx, { companyId });
    taxByCode = new Map(
      rates.map((r) => [
        r.code,
        { id: r.id, effectiveFrom: r.effectiveFrom, effectiveTo: r.effectiveTo },
      ]),
    );

    const accounts = await listGlAccounts(ownerCtx, { companyId });
    glByRole = new Map(accounts.filter((a) => a.systemRole).map((a) => [a.systemRole!, a.id]));

    const cust = await createParty(ownerCtx, {
      companyId,
      partyType: "CUSTOMER",
      code: "INTER-U",
      name: "Unregistered Inter-State Buyer",
      stateCode: "27",
      paymentTermsDays: 30,
      isActive: true,
    });
    unregInterCustomerId = cust.id;

    const regVendor = await createParty(ownerCtx, {
      companyId,
      partyType: "VENDOR",
      code: "VREG",
      name: "Registered Supplier",
      stateCode: "24",
      gstin: makeValidGstin("24ABCDE3333F1Z"),
      paymentTermsDays: 30,
      isActive: true,
    });
    regVendorId = regVendor.id;

    const unregVendor = await createParty(ownerCtx, {
      companyId,
      partyType: "VENDOR",
      code: "VUNREG",
      name: "Unregistered Supplier",
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    unregVendorId = unregVendor.id;

    const good = await createItem(ownerCtx, {
      companyId,
      itemType: "GOODS",
      sku: "ITEM-S3",
      name: "Compliance Test Item",
      hsnSacCode: "8471",
      unitOfMeasure: "NOS",
      trackInventory: true,
      defaultTaxRateId: taxByCode.get("GST_18")!.id,
      salePrice: "1000.0000",
      purchasePrice: "1000.0000",
      isActive: true,
    });
    goodItemId = good.id;

    await postOpeningBalanceJournal(
      ownerCtx,
      {
        companyId,
        entryDate: "2024-04-01",
        autoBalanceWithEquity: true,
        lines: [{ glAccountId: glByRole.get("BANK")!, debit: "500000.0000", credit: "0.0000" }],
      },
      `s3-ob-${runSuffix}`,
    );
    await postOpeningStock(
      ownerCtx,
      {
        companyId,
        entryDate: "2024-04-01",
        lines: [{ warehouseId, itemId: goodItemId, quantity: "200", unitCost: "500.0000" }],
      },
      `s3-os-${runSuffix}`,
    );
  });

  afterAll(async () => {
    try {
      const tables = [
        "debit_note_applications",
        "credit_note_applications",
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

  it("1. seeds GST 2.0 slabs with effective windows, enforces effective dates, and allows crediting historical GST_12 after expiry", async () => {
    expect(taxByCode.get("GST_3")).toBeDefined();
    expect(taxByCode.get("GST_12")?.effectiveTo).toBe("2025-09-21");
    expect(taxByCode.get("GST_28")?.effectiveTo).toBe("2025-09-21");
    expect(taxByCode.get("GST_40")?.effectiveFrom).toBe("2025-09-22");
    expect(taxByCode.get("GST_40")?.effectiveTo).toBeNull();

    // GST_12 & GST_28 expired on 2026-06-01
    for (const code of ["GST_12", "GST_28"] as const) {
      await expect(
        createDraftInvoice(ownerCtx, {
          companyId,
          branchId,
          warehouseId,
          customerId: unregInterCustomerId,
          invoiceDate: "2026-06-01",
          dueDate: "2026-07-01",
          lines: [
            {
              itemId: goodItemId,
              itemType: "GOODS",
              quantity: "1",
              unitPrice: "1000.0000",
              discountAmount: "0.0000",
              taxRateId: taxByCode.get(code)!.id,
            },
          ],
        }),
      ).rejects.toThrow("TAX_RATE_EXPIRED");
    }

    // GST_40 not yet effective on 2025-09-10
    await expect(
      createDraftInvoice(ownerCtx, {
        companyId,
        branchId,
        warehouseId,
        customerId: unregInterCustomerId,
        invoiceDate: "2025-09-10",
        dueDate: "2025-10-10",
        lines: [
          {
            itemId: goodItemId,
            itemType: "GOODS",
            quantity: "1",
            unitPrice: "1000.0000",
            discountAmount: "0.0000",
            taxRateId: taxByCode.get("GST_40")!.id,
          },
        ],
      }),
    ).rejects.toThrow("TAX_RATE_NOT_EFFECTIVE");

    // Pre-2025-09-22 invoice at GST_12 succeeds, and Credit Note dated 2025-10-05 still reverses at 12%
    const histInv = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId: unregInterCustomerId,
      invoiceDate: "2025-09-10",
      dueDate: "2025-10-10",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "1",
          unitPrice: "1000.0000",
          discountAmount: "0.0000",
          taxRateId: taxByCode.get("GST_12")!.id,
        },
      ],
    });
    await postSalesInvoice(ownerCtx, histInv.id, `s3-hist-inv-${runSuffix}`);
    const histCn = await createDraftCreditNote(ownerCtx, {
      salesInvoiceId: histInv.id,
      creditNoteDate: "2025-10-05",
      reason: "Post-expiry return of GST 12% invoice",
      restockItems: false,
      lines: [{ salesInvoiceLineId: histInv.lines[0]!.id, quantity: "1" }],
    });
    expect(histCn.totalIgst).toBe("120.0000");
    await postCreditNote(ownerCtx, histCn.id, `s3-hist-cn-${runSuffix}`);

    // GST_40 on 2026-06-01 intra-state -> 20% CGST + 20% SGST
    const gst40Inv = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId: unregInterCustomerId,
      invoiceDate: "2026-06-01",
      dueDate: "2026-07-01",
      placeOfSupplyStateCode: "24",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "1",
          unitPrice: "1000.0000",
          discountAmount: "0.0000",
          taxRateId: taxByCode.get("GST_40")!.id,
        },
      ],
    });
    expect(gst40Inv.totalCgst).toBe("200.0000");
    expect(gst40Inv.totalSgst).toBe("200.0000");
    expect(gst40Inv.grandTotal).toBe("1400.0000");
  });

  it("2. applies date-keyed B2CL threshold (₹2.5L before 2024-08-01, ₹1L from 2024-08-01)", async () => {
    const preInv = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId: unregInterCustomerId,
      invoiceDate: "2024-07-15",
      dueDate: "2024-08-15",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "1",
          unitPrice: "150000.0000",
          discountAmount: "0.0000",
          taxRateId: taxByCode.get("EXEMPT")!.id,
        },
      ],
    });
    const prePosted = await postSalesInvoice(ownerCtx, preInv.id, `s3-b2cl-pre-${runSuffix}`);

    const postInv = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId: unregInterCustomerId,
      invoiceDate: "2026-06-01",
      dueDate: "2026-07-01",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "1",
          unitPrice: "150000.0000",
          discountAmount: "0.0000",
          taxRateId: taxByCode.get("EXEMPT")!.id,
        },
      ],
    });
    const postPosted = await postSalesInvoice(ownerCtx, postInv.id, `s3-b2cl-post-${runSuffix}`);

    const regPre = await getGstSalesRegister(ownerCtx, {
      companyId,
      fromDate: "2024-07-01",
      toDate: "2024-07-31",
    });
    expect(
      regPre.rows.find((r) => r.documentNumber === prePosted.result.invoiceNumber)?.category,
    ).toBe("B2CS");

    const regPost = await getGstSalesRegister(ownerCtx, {
      companyId,
      fromDate: "2026-06-01",
      toDate: "2026-06-30",
    });
    expect(
      regPost.rows.find((r) => r.documentNumber === postPosted.result.invoiceNumber)?.category,
    ).toBe("B2CL");
  });

  it("3. blocks unregistered vendor GST and capitalizes Section 17(5) ineligible ITC cleanly across bill & debit note", async () => {
    // Unregistered vendor + GST_18 rejected
    await expect(
      createDraftPurchaseBill(ownerCtx, {
        companyId,
        branchId,
        warehouseId,
        vendorId: unregVendorId,
        billDate: "2026-06-10",
        dueDate: "2026-07-10",
        tdsAmount: "0.0000",
        lines: [
          {
            itemId: goodItemId,
            itemType: "GOODS",
            quantity: "1",
            unitPrice: "1000.0000",
            discountAmount: "0.0000",
            taxRateId: taxByCode.get("GST_18")!.id,
            itcEligibility: "ELIGIBLE",
          },
        ],
      }),
    ).rejects.toThrow("UNREGISTERED_VENDOR_ITC_NOT_ALLOWED");

    await expect(
      createDraftPurchaseBill(ownerCtx, {
        companyId,
        branchId,
        warehouseId,
        vendorId: unregVendorId,
        billDate: "2026-06-10",
        dueDate: "2026-07-10",
        tdsAmount: "0.0000",
        lines: [
          {
            itemId: goodItemId,
            itemType: "GOODS",
            quantity: "1",
            unitPrice: "1000.0000",
            discountAmount: "0.0000",
            taxRateId: taxByCode.get("EXEMPT")!.id,
            itcEligibility: "ELIGIBLE",
          },
        ],
      }),
    ).resolves.toBeDefined();

    // Wait: test INELIGIBLE ITC on registered vendor bill in isolated month (2026-08)
    const ineligBill = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      vendorId: regVendorId,
      billDate: "2026-08-05",
      dueDate: "2026-09-05",
      tdsAmount: "0.0000",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "2",
          unitPrice: "1000.0000",
          discountAmount: "0.0000",
          taxRateId: taxByCode.get("GST_18")!.id,
          itcEligibility: "INELIGIBLE",
        },
      ],
    });
    const postedBill = await postPurchaseBill(ownerCtx, ineligBill.id, `s3-inelig-pb-${runSuffix}`);

    const billJLines = await withTenantTx(orgId, (tx) =>
      tx
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, postedBill.result.journalEntryId)),
    );
    expect(billJLines.some((l) => l.glAccountId === glByRole.get("CGST_INPUT"))).toBe(false);
    expect(billJLines.some((l) => l.glAccountId === glByRole.get("SGST_INPUT"))).toBe(false);
    expect(billJLines.some((l) => l.glAccountId === glByRole.get("IGST_INPUT"))).toBe(false);
    expect(billJLines.find((l) => l.glAccountId === glByRole.get("INVENTORY"))?.debit).toBe(
      "2360.0000",
    );
    expect(billJLines.find((l) => l.glAccountId === glByRole.get("AP"))?.credit).toBe("2360.0000");

    const purReg = await getGstPurchaseRegister(ownerCtx, {
      companyId,
      fromDate: "2026-08-01",
      toDate: "2026-08-31",
    });
    expect(purReg.netItcTotals.totalItc).toBe("0.0000");
    expect(purReg.ineligibleItcTotals.total).toBe("360.0000");

    // Debit Note against that INELIGIBLE line also posts ZERO to *_INPUT
    const dn = await createDraftDebitNote(ownerCtx, {
      purchaseBillId: ineligBill.id,
      debitNoteDate: "2026-08-06",
      reason: "Return ineligible ITC goods",
      returnStockItems: false,
      lines: [{ purchaseBillLineId: ineligBill.lines[0]!.id, quantity: "1" }],
    });
    const postedDn = await postDebitNote(ownerCtx, dn.id, `s3-inelig-dn-${runSuffix}`);
    const dnJLines = await withTenantTx(orgId, (tx) =>
      tx
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, postedDn.result.journalEntryId)),
    );
    expect(dnJLines.some((l) => l.glAccountId === glByRole.get("CGST_INPUT"))).toBe(false);
    expect(dnJLines.some((l) => l.glAccountId === glByRole.get("SGST_INPUT"))).toBe(false);
  });
});
