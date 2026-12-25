import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  date,
  foreignKey,
  index,
  jsonb,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { HsnSummaryRow } from "@/lib/gst";
import { authUsers } from "@/server/db/schema/auth";
import { companies } from "@/server/db/schema/companies";
import { glAccounts } from "@/server/db/schema/finance";
import { journalEntries } from "@/server/db/schema/ledger";
import { items, parties, taxRates } from "@/server/db/schema/masters";
import { organizations } from "@/server/db/schema/organizations";
import { branches, warehouses } from "@/server/db/schema/platform";

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id").notNull(),
    warehouseId: uuid("warehouse_id"),
    vendorId: uuid("vendor_id").notNull(),
    orderNumber: text("order_number").notNull(),
    orderDate: date("order_date").notNull(),
    expectedDeliveryDate: date("expected_delivery_date"),
    financialYear: text("financial_year").notNull(),
    status: text("status").notNull().default("DRAFT"),
    vendorStateCode: char("vendor_state_code", { length: 2 }).notNull(),
    placeOfSupplyStateCode: char("place_of_supply_state_code", { length: 2 }).notNull(),
    supplyType: text("supply_type").notNull(),
    roundingMode: text("rounding_mode").notNull().default("nearest_rupee"),
    subtotal: numeric("subtotal", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalDiscount: numeric("total_discount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    totalTaxable: numeric("total_taxable", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalCgst: numeric("total_cgst", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalSgst: numeric("total_sgst", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalIgst: numeric("total_igst", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalCess: numeric("total_cess", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalTax: numeric("total_tax", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    roundOff: numeric("round_off", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    grandTotal: numeric("grand_total", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    notes: text("notes"),
    terms: text("terms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("purchase_orders_organization_id_id_unique").on(table.organizationId, table.id),
    unique("purchase_orders_org_company_number_unique").on(
      table.organizationId,
      table.companyId,
      table.orderNumber,
    ),
    foreignKey({
      name: "purchase_orders_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_orders_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_orders_org_warehouse_fk",
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_orders_org_vendor_fk",
      columns: [table.organizationId, table.vendorId],
      foreignColumns: [parties.organizationId, parties.id],
    }).onDelete("restrict"),
    index("purchase_orders_org_company_date_idx").on(
      table.organizationId,
      table.companyId,
      table.orderDate,
    ),
    check(
      "purchase_orders_status_check",
      sql`${table.status} IN ('DRAFT', 'CONFIRMED', 'BILLED', 'CANCELLED')`,
    ),
  ],
);

export const purchaseOrderLines = pgTable(
  "purchase_order_lines",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    purchaseOrderId: uuid("purchase_order_id").notNull(),
    lineNumber: smallint("line_number").notNull(),
    itemId: uuid("item_id"),
    itemType: text("item_type").notNull(),
    description: text("description").notNull(),
    hsnSacCode: text("hsn_sac_code").notNull(),
    unitOfMeasure: text("unit_of_measure").notNull().default("NOS"),
    quantity: numeric("quantity", { precision: 18, scale: 4 }).notNull(),
    unitPrice: numeric("unit_price", { precision: 18, scale: 4 }).notNull(),
    discountAmount: numeric("discount_amount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    taxRateId: uuid("tax_rate_id"),
    taxType: text("tax_type").notNull(),
    cgstPercent: numeric("cgst_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    sgstPercent: numeric("sgst_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    igstPercent: numeric("igst_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    cessPercent: numeric("cess_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    taxableAmount: numeric("taxable_amount", { precision: 18, scale: 4 }).notNull(),
    cgstAmount: numeric("cgst_amount", { precision: 18, scale: 4 }).notNull(),
    sgstAmount: numeric("sgst_amount", { precision: 18, scale: 4 }).notNull(),
    igstAmount: numeric("igst_amount", { precision: 18, scale: 4 }).notNull(),
    cessAmount: numeric("cess_amount", { precision: 18, scale: 4 }).notNull(),
    lineTotal: numeric("line_total", { precision: 18, scale: 4 }).notNull(),
  },
  (table) => [
    unique("purchase_order_lines_organization_id_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "purchase_order_lines_org_order_fk",
      columns: [table.organizationId, table.purchaseOrderId],
      foreignColumns: [purchaseOrders.organizationId, purchaseOrders.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "purchase_order_lines_org_item_fk",
      columns: [table.organizationId, table.itemId],
      foreignColumns: [items.organizationId, items.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_order_lines_org_tax_fk",
      columns: [table.organizationId, table.taxRateId],
      foreignColumns: [taxRates.organizationId, taxRates.id],
    }).onDelete("restrict"),
  ],
);

export const purchaseBills = pgTable(
  "purchase_bills",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id").notNull(),
    warehouseId: uuid("warehouse_id"),
    vendorId: uuid("vendor_id").notNull(),
    purchaseOrderId: uuid("purchase_order_id"),
    billNumber: text("bill_number"),
    vendorBillNumber: text("vendor_bill_number"),
    vendorBillDate: date("vendor_bill_date"),
    billDate: date("bill_date").notNull(),
    dueDate: date("due_date").notNull(),
    financialYear: text("financial_year").notNull(),
    status: text("status").notNull().default("DRAFT"),
    paymentStatus: text("payment_status").notNull().default("UNPAID"),
    placeOfSupplyStateCode: char("place_of_supply_state_code", { length: 2 }).notNull(),
    supplyType: text("supply_type").notNull(),
    roundingMode: text("rounding_mode").notNull().default("nearest_rupee"),
    vendorName: text("vendor_name").notNull(),
    vendorGstin: text("vendor_gstin"),
    vendorStateCode: char("vendor_state_code", { length: 2 }).notNull(),
    branchGstin: text("branch_gstin"),
    branchStateCode: char("branch_state_code", { length: 2 }).notNull(),
    vendorBillingAddress: jsonb("vendor_billing_address").$type<Record<string, unknown>>(),
    subtotal: numeric("subtotal", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalDiscount: numeric("total_discount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    totalTaxable: numeric("total_taxable", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalCgst: numeric("total_cgst", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalSgst: numeric("total_sgst", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalIgst: numeric("total_igst", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalCess: numeric("total_cess", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalTax: numeric("total_tax", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    roundOff: numeric("round_off", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    grandTotal: numeric("grand_total", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    hsnSummary: jsonb("hsn_summary")
      .$type<HsnSummaryRow[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    tdsSection: text("tds_section"),
    tdsAmount: numeric("tds_amount", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    netPayable: numeric("net_payable", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    paidAmount: numeric("paid_amount", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    debitedAmount: numeric("debited_amount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    balanceDue: numeric("balance_due", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    journalEntryId: uuid("journal_entry_id"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    postedByUserId: uuid("posted_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedByUserId: uuid("voided_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    voidReason: text("void_reason"),
    reversalJournalEntryId: uuid("reversal_journal_entry_id"),
    notes: text("notes"),
    terms: text("terms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("purchase_bills_organization_id_id_unique").on(table.organizationId, table.id),
    unique("purchase_bills_org_company_number_unique").on(
      table.organizationId,
      table.companyId,
      table.billNumber,
    ),
    uniqueIndex("purchase_bills_unique_vendor_bill_posted_idx")
      .on(table.organizationId, table.companyId, table.vendorId, table.vendorBillNumber)
      .where(sql`${table.vendorBillNumber} IS NOT NULL AND ${table.status} = 'POSTED'`),
    foreignKey({
      name: "purchase_bills_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_bills_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_bills_org_warehouse_fk",
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_bills_org_vendor_fk",
      columns: [table.organizationId, table.vendorId],
      foreignColumns: [parties.organizationId, parties.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_bills_org_po_fk",
      columns: [table.organizationId, table.purchaseOrderId],
      foreignColumns: [purchaseOrders.organizationId, purchaseOrders.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_bills_org_journal_fk",
      columns: [table.organizationId, table.journalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_bills_org_reversal_journal_fk",
      columns: [table.organizationId, table.reversalJournalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    index("purchase_bills_org_company_date_idx").on(
      table.organizationId,
      table.companyId,
      table.billDate,
    ),
    check("purchase_bills_status_check", sql`${table.status} IN ('DRAFT', 'POSTED', 'VOIDED')`),
    check(
      "purchase_bills_payment_status_check",
      sql`${table.paymentStatus} IN ('UNPAID', 'PARTIALLY_PAID', 'PAID')`,
    ),
    check("purchase_bills_tds_non_negative_check", sql`${table.tdsAmount} >= 0`),
    check("purchase_bills_balance_check", sql`${table.balanceDue} >= 0`),
  ],
);

export const purchaseBillLines = pgTable(
  "purchase_bill_lines",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    purchaseBillId: uuid("purchase_bill_id").notNull(),
    lineNumber: smallint("line_number").notNull(),
    itemId: uuid("item_id"),
    itemType: text("item_type").notNull(),
    trackInventorySnapshot: boolean("track_inventory_snapshot").notNull().default(false),
    warehouseId: uuid("warehouse_id"),
    description: text("description").notNull(),
    hsnSacCode: text("hsn_sac_code").notNull(),
    unitOfMeasure: text("unit_of_measure").notNull().default("NOS"),
    quantity: numeric("quantity", { precision: 18, scale: 4 }).notNull(),
    unitPrice: numeric("unit_price", { precision: 18, scale: 4 }).notNull(),
    discountAmount: numeric("discount_amount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    taxRateId: uuid("tax_rate_id"),
    taxType: text("tax_type").notNull(),
    cgstPercent: numeric("cgst_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    sgstPercent: numeric("sgst_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    igstPercent: numeric("igst_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    cessPercent: numeric("cess_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    taxableAmount: numeric("taxable_amount", { precision: 18, scale: 4 }).notNull(),
    cgstAmount: numeric("cgst_amount", { precision: 18, scale: 4 }).notNull(),
    sgstAmount: numeric("sgst_amount", { precision: 18, scale: 4 }).notNull(),
    igstAmount: numeric("igst_amount", { precision: 18, scale: 4 }).notNull(),
    cessAmount: numeric("cess_amount", { precision: 18, scale: 4 }).notNull(),
    lineTotal: numeric("line_total", { precision: 18, scale: 4 }).notNull(),
    itcEligibility: text("itc_eligibility").notNull().default("ELIGIBLE"),
    landedUnitCost: numeric("landed_unit_cost", { precision: 18, scale: 4 }),
  },
  (table) => [
    unique("purchase_bill_lines_organization_id_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "purchase_bill_lines_org_bill_fk",
      columns: [table.organizationId, table.purchaseBillId],
      foreignColumns: [purchaseBills.organizationId, purchaseBills.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "purchase_bill_lines_org_item_fk",
      columns: [table.organizationId, table.itemId],
      foreignColumns: [items.organizationId, items.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_bill_lines_org_warehouse_fk",
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "purchase_bill_lines_org_tax_fk",
      columns: [table.organizationId, table.taxRateId],
      foreignColumns: [taxRates.organizationId, taxRates.id],
    }).onDelete("restrict"),
    check(
      "purchase_bill_lines_itc_eligibility_check",
      sql`${table.itcEligibility} IN ('ELIGIBLE', 'INELIGIBLE')`,
    ),
  ],
);

export const debitNotes = pgTable(
  "debit_notes",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id").notNull(),
    purchaseBillId: uuid("purchase_bill_id").notNull(),
    vendorId: uuid("vendor_id").notNull(),
    warehouseId: uuid("warehouse_id"),
    debitNoteNumber: text("debit_note_number"),
    debitNoteDate: date("debit_note_date").notNull(),
    financialYear: text("financial_year").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("DRAFT"),
    returnStockItems: boolean("return_stock_items").notNull().default(false),
    vendorStateCode: char("vendor_state_code", { length: 2 }).notNull(),
    placeOfSupplyStateCode: char("place_of_supply_state_code", { length: 2 }).notNull(),
    supplyType: text("supply_type").notNull(),
    roundingMode: text("rounding_mode").notNull().default("nearest_rupee"),
    subtotal: numeric("subtotal", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalDiscount: numeric("total_discount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    totalTaxable: numeric("total_taxable", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalCgst: numeric("total_cgst", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalSgst: numeric("total_sgst", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalIgst: numeric("total_igst", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalCess: numeric("total_cess", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    totalTax: numeric("total_tax", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    roundOff: numeric("round_off", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    grandTotal: numeric("grand_total", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    appliedAmount: numeric("applied_amount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    availableCreditAmount: numeric("available_credit_amount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    vendorName: text("vendor_name"),
    vendorGstin: text("vendor_gstin"),
    branchGstin: text("branch_gstin"),
    branchStateCode: char("branch_state_code", { length: 2 }),
    hsnSummary: jsonb("hsn_summary")
      .$type<HsnSummaryRow[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    journalEntryId: uuid("journal_entry_id"),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    postedByUserId: uuid("posted_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("debit_notes_organization_id_id_unique").on(table.organizationId, table.id),
    unique("debit_notes_org_company_number_unique").on(
      table.organizationId,
      table.companyId,
      table.debitNoteNumber,
    ),
    foreignKey({
      name: "debit_notes_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "debit_notes_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "debit_notes_org_bill_fk",
      columns: [table.organizationId, table.purchaseBillId],
      foreignColumns: [purchaseBills.organizationId, purchaseBills.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "debit_notes_org_vendor_fk",
      columns: [table.organizationId, table.vendorId],
      foreignColumns: [parties.organizationId, parties.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "debit_notes_org_warehouse_fk",
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "debit_notes_org_journal_fk",
      columns: [table.organizationId, table.journalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    index("debit_notes_org_bill_idx").on(table.organizationId, table.purchaseBillId),
    check("debit_notes_status_check", sql`${table.status} IN ('DRAFT', 'POSTED')`),
    check(
      "debit_notes_credit_amounts_check",
      sql`${table.appliedAmount} >= 0 AND ${table.availableCreditAmount} >= 0`,
    ),
  ],
);

export const debitNoteLines = pgTable(
  "debit_note_lines",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    debitNoteId: uuid("debit_note_id").notNull(),
    purchaseBillLineId: uuid("purchase_bill_line_id"),
    lineNumber: smallint("line_number").notNull(),
    itemId: uuid("item_id"),
    itemType: text("item_type").notNull(),
    trackInventorySnapshot: boolean("track_inventory_snapshot").notNull().default(false),
    description: text("description").notNull(),
    hsnSacCode: text("hsn_sac_code").notNull(),
    unitOfMeasure: text("unit_of_measure").notNull().default("NOS"),
    quantity: numeric("quantity", { precision: 18, scale: 4 }).notNull(),
    unitPrice: numeric("unit_price", { precision: 18, scale: 4 }).notNull(),
    discountAmount: numeric("discount_amount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    taxRateId: uuid("tax_rate_id"),
    taxType: text("tax_type").notNull(),
    cgstPercent: numeric("cgst_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    sgstPercent: numeric("sgst_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    igstPercent: numeric("igst_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    cessPercent: numeric("cess_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    taxableAmount: numeric("taxable_amount", { precision: 18, scale: 4 }).notNull(),
    cgstAmount: numeric("cgst_amount", { precision: 18, scale: 4 }).notNull(),
    sgstAmount: numeric("sgst_amount", { precision: 18, scale: 4 }).notNull(),
    igstAmount: numeric("igst_amount", { precision: 18, scale: 4 }).notNull(),
    cessAmount: numeric("cess_amount", { precision: 18, scale: 4 }).notNull(),
    lineTotal: numeric("line_total", { precision: 18, scale: 4 }).notNull(),
    itcEligibility: text("itc_eligibility").notNull().default("ELIGIBLE"),
    returnUnitCost: numeric("return_unit_cost", { precision: 18, scale: 4 }),
  },
  (table) => [
    unique("debit_note_lines_organization_id_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "debit_note_lines_org_note_fk",
      columns: [table.organizationId, table.debitNoteId],
      foreignColumns: [debitNotes.organizationId, debitNotes.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "debit_note_lines_org_bill_line_fk",
      columns: [table.organizationId, table.purchaseBillLineId],
      foreignColumns: [purchaseBillLines.organizationId, purchaseBillLines.id],
    }).onDelete("restrict"),
    index("debit_note_lines_org_bill_line_idx").on(table.organizationId, table.purchaseBillLineId),
    foreignKey({
      name: "debit_note_lines_org_item_fk",
      columns: [table.organizationId, table.itemId],
      foreignColumns: [items.organizationId, items.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "debit_note_lines_org_tax_fk",
      columns: [table.organizationId, table.taxRateId],
      foreignColumns: [taxRates.organizationId, taxRates.id],
    }).onDelete("restrict"),
    check(
      "debit_note_lines_itc_eligibility_check",
      sql`${table.itcEligibility} IN ('ELIGIBLE', 'INELIGIBLE')`,
    ),
  ],
);

export const debitNoteApplications = pgTable(
  "debit_note_applications",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id").notNull(),
    debitNoteId: uuid("debit_note_id").notNull(),
    applicationType: text("application_type").notNull(),
    targetPurchaseBillId: uuid("target_purchase_bill_id"),
    refundAccountId: uuid("refund_account_id"),
    paymentMode: text("payment_mode"),
    referenceNumber: text("reference_number"),
    applicationDate: date("application_date").notNull(),
    amount: numeric("amount", { precision: 18, scale: 4 }).notNull(),
    journalEntryId: uuid("journal_entry_id"),
    notes: text("notes"),
    createdByUserId: uuid("created_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("dn_applications_org_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "dn_applications_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "dn_applications_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "dn_applications_org_note_fk",
      columns: [table.organizationId, table.debitNoteId],
      foreignColumns: [debitNotes.organizationId, debitNotes.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "dn_applications_org_bill_fk",
      columns: [table.organizationId, table.targetPurchaseBillId],
      foreignColumns: [purchaseBills.organizationId, purchaseBills.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "dn_applications_org_refund_acct_fk",
      columns: [table.organizationId, table.refundAccountId],
      foreignColumns: [glAccounts.organizationId, glAccounts.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "dn_applications_org_journal_fk",
      columns: [table.organizationId, table.journalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    index("dn_applications_org_note_idx").on(table.organizationId, table.debitNoteId),
    index("dn_applications_org_bill_idx").on(table.organizationId, table.targetPurchaseBillId),
    check("dn_applications_type_check", sql`${table.applicationType} IN ('BILL_OFFSET', 'REFUND')`),
    check(
      "dn_applications_mode_check",
      sql`${table.paymentMode} IS NULL OR ${table.paymentMode} IN ('BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'CARD', 'OTHER')`,
    ),
    check("dn_applications_amount_check", sql`${table.amount} > 0`),
    check(
      "dn_applications_target_exclusivity_check",
      sql`(${table.applicationType} = 'BILL_OFFSET' AND ${table.targetPurchaseBillId} IS NOT NULL AND ${table.refundAccountId} IS NULL) OR (${table.applicationType} = 'REFUND' AND ${table.refundAccountId} IS NOT NULL AND ${table.targetPurchaseBillId} IS NULL)`,
    ),
  ],
);

export type PurchaseOrder = typeof purchaseOrders.$inferSelect;
export type PurchaseBill = typeof purchaseBills.$inferSelect;
export type DebitNote = typeof debitNotes.$inferSelect;
export type DebitNoteApplication = typeof debitNoteApplications.$inferSelect;
