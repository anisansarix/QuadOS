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
import { postOpeningBalanceJournal, postOpeningStock } from "@/modules/accounting";
import {
  createItem,
  createParty,
  listGlAccounts,
  listTaxRates,
  updateParty,
} from "@/modules/masters";
import { onboardOrganization } from "@/modules/platform";
import {
  applyDebitNoteToBill,
  createDraftDebitNote,
  createDraftPurchaseBill,
  getDebitNoteById,
  getPurchaseBillById,
  postDebitNote,
  postPurchaseBill,
  recordPaymentMade,
  refundDebitNote,
} from "@/modules/purchases";
import { getGstSalesRegister } from "@/modules/reports";
import {
  applyCreditNoteToInvoice,
  createDraftCreditNote,
  createDraftInvoice,
  getCreditNoteById,
  getInvoiceById,
  postCreditNote,
  postSalesInvoice,
  recordPaymentReceipt,
  refundCreditNote,
} from "@/modules/sales";
import { getAuth } from "@/server/auth";
import type { TenantContext } from "@/server/auth/context";
import { SYSTEM_ROLES } from "@/server/auth/permissions";
import { closeDbPool, getDb, withTenantTx } from "@/server/db";
import { authSessions, authUsers, journalLines, organizations } from "@/server/db/schema";
import { ConflictError, ValidationError } from "@/server/http/errors";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

describe("Step 2 audit fixes (B2 line-linked CN/DN caps, B3 paid-doc credit/apply/refund, note date guard, GST snapshots)", () => {
  const runSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const migratorPool = new Pool({ connectionString: testMigratorUrl });
  const migratorDb = drizzle(migratorPool);

  let ownerUserId: string;
  let orgId: string;
  let companyId: string;
  let branchId: string;
  let warehouseId: string;
  let ownerCtx: TenantContext;
  let unregCustomerId: string;
  let vendorId: string;
  let goodItemId: string;
  let gst18Id: string;
  let glByRole: Map<string, string>;

  beforeAll(async () => {
    const auth = getAuth();
    const res = await auth.api.signUpEmail({
      body: {
        name: "Step 2 Owner",
        email: `step2-owner-${runSuffix}@example.test`,
        password: `Step2Pass!${runSuffix}`,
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
        organizationName: `Step2 Org ${runSuffix}`,
        slug: `step2-${runSuffix}`,
        company: {
          name: "Step2 Co",
          legalName: "Step2 Co Pvt Ltd",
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
      membershipId: "step2-owner-membership",
      role: { id: "owner", slug: "owner", name: "Owner" },
      permissions: ownerPerms,
    };

    const taxRatesList = await listTaxRates(ownerCtx, { companyId });
    gst18Id = taxRatesList.find((t) => t.code === "GST_18")!.id;

    const accounts = await listGlAccounts(ownerCtx, { companyId });
    glByRole = new Map(accounts.filter((a) => a.systemRole).map((a) => [a.systemRole!, a.id]));

    const customer = await createParty(ownerCtx, {
      companyId,
      partyType: "CUSTOMER",
      code: "UNREG1",
      name: "Unregistered Buyer",
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    unregCustomerId = customer.id;

    const vendor = await createParty(ownerCtx, {
      companyId,
      partyType: "VENDOR",
      code: "VEND2",
      name: "Gujarat Supplier",
      gstin: `24AABCV5678F1Z${computeGstinCheckDigit("24AABCV5678F1Z")}`,
      stateCode: "24",
      paymentTermsDays: 30,
      isActive: true,
    });
    vendorId = vendor.id;

    const good = await createItem(ownerCtx, {
      companyId,
      itemType: "GOODS",
      sku: "VALVE-2",
      name: "Control Valve",
      hsnSacCode: "8481",
      unitOfMeasure: "NOS",
      trackInventory: true,
      defaultTaxRateId: gst18Id,
      salePrice: "500.0000",
      purchasePrice: "300.0000",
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
      `s2-ob-${runSuffix}`,
    );
    await postOpeningStock(
      ownerCtx,
      {
        companyId,
        entryDate: "2026-04-01",
        lines: [{ warehouseId, itemId: goodItemId, quantity: "50", unitCost: "300.0000" }],
      },
      `s2-os-${runSuffix}`,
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

  it("1. B2: enforces line-linked over-return caps, cumulative multi-note caps, and note-date guard", async () => {
    const inv = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId: unregCustomerId,
      invoiceDate: "2026-05-10",
      dueDate: "2026-06-10",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "10",
          unitPrice: "500.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postSalesInvoice(ownerCtx, inv.id, `s2-b2-inv-${runSuffix}`);
    const invLineId = inv.lines[0]!.id;

    // Date earlier than parent invoice rejected
    await expect(
      createDraftCreditNote(ownerCtx, {
        salesInvoiceId: inv.id,
        creditNoteDate: "2026-05-09",
        reason: "Invalid backdate",
        restockItems: false,
        lines: [{ salesInvoiceLineId: invLineId, quantity: "1" }],
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // 500 units @ ₹1 rejected
    await expect(
      createDraftCreditNote(ownerCtx, {
        salesInvoiceId: inv.id,
        creditNoteDate: "2026-05-11",
        reason: "Over return attack",
        restockItems: true,
        lines: [{ salesInvoiceLineId: invLineId, quantity: "500", unitPrice: "1.0000" }],
      }),
    ).rejects.toThrow("CREDIT_NOTE_QTY_EXCEEDS_INVOICE_LINE");

    // 11 units rejected
    await expect(
      createDraftCreditNote(ownerCtx, {
        salesInvoiceId: inv.id,
        creditNoteDate: "2026-05-11",
        reason: "One too many",
        restockItems: true,
        lines: [{ salesInvoiceLineId: invLineId, quantity: "11" }],
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Cumulative multi-note cap: 6 posted -> 5 rejected -> 4 succeeds (total 10/10)
    const cn6 = await createDraftCreditNote(ownerCtx, {
      salesInvoiceId: inv.id,
      creditNoteDate: "2026-05-12",
      reason: "Return 6 units",
      restockItems: true,
      lines: [{ salesInvoiceLineId: invLineId, quantity: "6" }],
    });
    await postCreditNote(ownerCtx, cn6.id, `s2-b2-cn6-${runSuffix}`);

    await expect(
      createDraftCreditNote(ownerCtx, {
        salesInvoiceId: inv.id,
        creditNoteDate: "2026-05-13",
        reason: "Exceed remaining 4",
        restockItems: true,
        lines: [{ salesInvoiceLineId: invLineId, quantity: "5" }],
      }),
    ).rejects.toThrow("CREDIT_NOTE_QTY_EXCEEDS_INVOICE_LINE");

    const cn4 = await createDraftCreditNote(ownerCtx, {
      salesInvoiceId: inv.id,
      creditNoteDate: "2026-05-13",
      reason: "Return remaining 4 units",
      restockItems: true,
      lines: [{ salesInvoiceLineId: invLineId, quantity: "4" }],
    });
    await postCreditNote(ownerCtx, cn4.id, `s2-b2-cn4-${runSuffix}`);

    // Mirror Purchase Bill over-return & date guard
    const pb = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      vendorId,
      billDate: "2026-05-10",
      dueDate: "2026-06-10",
      tdsAmount: "0.0000",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "10",
          unitPrice: "300.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postPurchaseBill(ownerCtx, pb.id, `s2-b2-pb-${runSuffix}`);
    const pbLineId = pb.lines[0]!.id;

    await expect(
      createDraftDebitNote(ownerCtx, {
        purchaseBillId: pb.id,
        debitNoteDate: "2026-05-09",
        reason: "Backdated debit note",
        returnStockItems: false,
        lines: [{ purchaseBillLineId: pbLineId, quantity: "1" }],
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    const dn6 = await createDraftDebitNote(ownerCtx, {
      purchaseBillId: pb.id,
      debitNoteDate: "2026-05-12",
      reason: "Return 6 units",
      returnStockItems: true,
      lines: [{ purchaseBillLineId: pbLineId, quantity: "6" }],
    });
    await postDebitNote(ownerCtx, dn6.id, `s2-b2-dn6-${runSuffix}`);

    await expect(
      createDraftDebitNote(ownerCtx, {
        purchaseBillId: pb.id,
        debitNoteDate: "2026-05-13",
        reason: "Exceed remaining 4",
        returnStockItems: true,
        lines: [{ purchaseBillLineId: pbLineId, quantity: "5" }],
      }),
    ).rejects.toThrow("DEBIT_NOTE_QTY_EXCEEDS_BILL_LINE");
  });

  it("2. B3: credits paid invoice -> applies partial credit to Invoice #2 -> refunds remainder with balanced GL", async () => {
    const inv1 = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId: unregCustomerId,
      invoiceDate: "2026-06-01",
      dueDate: "2026-07-01",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "2",
          unitPrice: "500.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postSalesInvoice(ownerCtx, inv1.id, `s2-b3-inv1-${runSuffix}`);
    // Pay Invoice #1 in full (₹1,180)
    await recordPaymentReceipt(
      ownerCtx,
      {
        companyId,
        branchId,
        customerId: unregCustomerId,
        paymentDate: "2026-06-02",
        paymentMode: "BANK_TRANSFER",
        netAmount: "1180.0000",
        tdsAmount: "0.0000",
        allocations: [{ salesInvoiceId: inv1.id, amount: "1180.0000" }],
      },
      `s2-b3-rec1-${runSuffix}`,
    );

    // Issue CN for ₹590 (1 unit) against PAID Invoice #1
    const cnDraft = await createDraftCreditNote(ownerCtx, {
      salesInvoiceId: inv1.id,
      creditNoteDate: "2026-06-05",
      reason: "Post-payment return",
      restockItems: true,
      lines: [{ salesInvoiceLineId: inv1.lines[0]!.id, quantity: "1" }],
    });
    const cnPosted = await postCreditNote(ownerCtx, cnDraft.id, `s2-b3-cn-${runSuffix}`);
    expect(cnPosted.result.appliedAmount).toBe("0.0000");
    expect(cnPosted.result.availableCreditAmount).toBe("590.0000");

    const inv1After = await getInvoiceById(ownerCtx, inv1.id);
    expect(inv1After.balanceDue).toBe("0.0000");
    expect(inv1After.paymentStatus).toBe("PAID");

    // Invoice #2 (₹1,180) for same customer -> apply ₹300
    const inv2 = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId: unregCustomerId,
      invoiceDate: "2026-06-06",
      dueDate: "2026-07-06",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "2",
          unitPrice: "500.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postSalesInvoice(ownerCtx, inv2.id, `s2-b3-inv2-${runSuffix}`);

    const applied = await applyCreditNoteToInvoice(
      ownerCtx,
      cnDraft.id,
      {
        targetSalesInvoiceId: inv2.id,
        applicationDate: "2026-06-07",
        amount: "300.0000",
        notes: "Offset against Invoice #2",
      },
      `s2-b3-apply-${runSuffix}`,
    );
    expect(applied.result.availableCreditAmount).toBe("290.0000");
    expect(applied.result.targetInvoiceBalanceDue).toBe("880.0000");

    // Refund remaining ₹290 -> balanced Dr AR / Cr BANK
    const refunded = await refundCreditNote(
      ownerCtx,
      cnDraft.id,
      {
        paymentMode: "BANK_TRANSFER",
        refundDate: "2026-06-08",
        amount: "290.0000",
        referenceNumber: "UTR-REF-001",
      },
      `s2-b3-ref-${runSuffix}`,
    );
    expect(refunded.result.availableCreditAmount).toBe("0.0000");

    const refLines = await withTenantTx(orgId, (tx) =>
      tx
        .select()
        .from(journalLines)
        .where(eq(journalLines.journalEntryId, refunded.result.journalEntryId)),
    );
    const totalDr = refLines.reduce((acc, l) => acc.plus(l.debit), new Decimal(0));
    const totalCr = refLines.reduce((acc, l) => acc.plus(l.credit), new Decimal(0));
    expect(totalDr.toFixed(4)).toBe("290.0000");
    expect(totalCr.toFixed(4)).toBe("290.0000");
    expect(
      refLines.some((l) => l.glAccountId === glByRole.get("AR") && l.debit === "290.0000"),
    ).toBe(true);
    expect(
      refLines.some((l) => l.glAccountId === glByRole.get("BANK") && l.credit === "290.0000"),
    ).toBe(true);

    const cnFinal = await getCreditNoteById(ownerCtx, cnDraft.id);
    expect(cnFinal.applications).toHaveLength(2);

    // Mirror Purchase Bill paid -> Debit Note -> Apply to Bill #2 -> Refund remainder
    const pb1 = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      vendorId,
      billDate: "2026-06-01",
      dueDate: "2026-07-01",
      tdsAmount: "0.0000",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "2",
          unitPrice: "300.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postPurchaseBill(ownerCtx, pb1.id, `s2-b3-pb1-${runSuffix}`);
    await recordPaymentMade(
      ownerCtx,
      {
        companyId,
        branchId,
        vendorId,
        paymentDate: "2026-06-02",
        paymentMode: "BANK_TRANSFER",
        netAmount: "708.0000",
        tdsAmount: "0.0000",
        overrideTdsGuard: false,
        allocations: [{ purchaseBillId: pb1.id, amount: "708.0000" }],
      },
      `s2-b3-pay1-${runSuffix}`,
    );

    const dnDraft = await createDraftDebitNote(ownerCtx, {
      purchaseBillId: pb1.id,
      debitNoteDate: "2026-06-05",
      reason: "Post-payment vendor return",
      returnStockItems: true,
      lines: [{ purchaseBillLineId: pb1.lines[0]!.id, quantity: "1" }],
    });
    const dnPosted = await postDebitNote(ownerCtx, dnDraft.id, `s2-b3-dn-${runSuffix}`);
    expect(dnPosted.result.appliedAmount).toBe("0.0000");
    expect(dnPosted.result.availableCreditAmount).toBe("354.0000");

    const pb2 = await createDraftPurchaseBill(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      vendorId,
      billDate: "2026-06-06",
      dueDate: "2026-07-06",
      tdsAmount: "0.0000",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "2",
          unitPrice: "300.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postPurchaseBill(ownerCtx, pb2.id, `s2-b3-pb2-${runSuffix}`);

    const dnApplied = await applyDebitNoteToBill(
      ownerCtx,
      dnDraft.id,
      {
        targetPurchaseBillId: pb2.id,
        applicationDate: "2026-06-07",
        amount: "200.0000",
      },
      `s2-b3-dn-apply-${runSuffix}`,
    );
    expect(dnApplied.result.availableCreditAmount).toBe("154.0000");
    expect(dnApplied.result.targetBillBalanceDue).toBe("508.0000");

    const dnRefunded = await refundDebitNote(
      ownerCtx,
      dnDraft.id,
      {
        paymentMode: "BANK_TRANSFER",
        refundDate: "2026-06-08",
        amount: "154.0000",
      },
      `s2-b3-dn-ref-${runSuffix}`,
    );
    expect(dnRefunded.result.availableCreditAmount).toBe("0.0000");

    const pb2After = await getPurchaseBillById(ownerCtx, pb2.id);
    expect(pb2After.balanceDue).toBe("508.0000");

    const dnFinal = await getDebitNoteById(ownerCtx, dnDraft.id);
    expect(dnFinal.applications).toHaveLength(2);
  });

  it("3. Immutable GST snapshot: updating party GSTIN later never reclassifies historical CDNUR credit note", async () => {
    const inv = await createDraftInvoice(ownerCtx, {
      companyId,
      branchId,
      warehouseId,
      customerId: unregCustomerId,
      invoiceDate: "2026-07-01",
      dueDate: "2026-08-01",
      lines: [
        {
          itemId: goodItemId,
          itemType: "GOODS",
          quantity: "1",
          unitPrice: "500.0000",
          discountAmount: "0.0000",
          taxRateId: gst18Id,
        },
      ],
    });
    await postSalesInvoice(ownerCtx, inv.id, `s2-snap-inv-${runSuffix}`);

    const cn = await createDraftCreditNote(ownerCtx, {
      salesInvoiceId: inv.id,
      creditNoteDate: "2026-07-02",
      reason: "Snapshot test",
      restockItems: false,
      lines: [{ salesInvoiceLineId: inv.lines[0]!.id, quantity: "1" }],
    });
    const postedCn = await postCreditNote(ownerCtx, cn.id, `s2-snap-cn-${runSuffix}`);

    // Now customer registers for GSTIN later
    const newGstin = makeValidGstin("24ABCDE9999F1Z");
    await updateParty(ownerCtx, unregCustomerId, { gstin: newGstin });

    const register = await getGstSalesRegister(ownerCtx, {
      companyId,
      fromDate: "2026-07-01",
      toDate: "2026-07-31",
    });
    const cnRow = register.rows.find((r) => r.documentNumber === postedCn.result.creditNoteNumber);
    expect(cnRow).toBeDefined();
    expect(cnRow!.category).toBe("CDNUR");
    expect(cnRow!.customerGstin).toBeNull();
  });
});
