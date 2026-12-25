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

export const quotations = pgTable(
  "quotations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    quotationNumber: text("quotation_number").notNull(),
    quotationDate: date("quotation_date").notNull(),
    validUntil: date("valid_until"),
    financialYear: text("financial_year").notNull(),
    status: text("status").notNull().default("DRAFT"),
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
    unique("quotations_organization_id_id_unique").on(table.organizationId, table.id),
    unique("quotations_org_company_number_unique").on(
      table.organizationId,
      table.companyId,
      table.quotationNumber,
    ),
    foreignKey({
      name: "quotations_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quotations_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quotations_org_customer_fk",
      columns: [table.organizationId, table.customerId],
      foreignColumns: [parties.organizationId, parties.id],
    }).onDelete("restrict"),
    index("quotations_org_company_date_idx").on(
      table.organizationId,
      table.companyId,
      table.quotationDate,
    ),
    check(
      "quotations_status_check",
      sql`${table.status} IN ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED')`,
    ),
  ],
);

export const quotationLines = pgTable(
  "quotation_lines",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    quotationId: uuid("quotation_id").notNull(),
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
    unique("quotation_lines_organization_id_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "quotation_lines_org_quote_fk",
      columns: [table.organizationId, table.quotationId],
      foreignColumns: [quotations.organizationId, quotations.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "quotation_lines_org_item_fk",
      columns: [table.organizationId, table.itemId],
      foreignColumns: [items.organizationId, items.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "quotation_lines_org_tax_fk",
      columns: [table.organizationId, table.taxRateId],
      foreignColumns: [taxRates.organizationId, taxRates.id],
    }).onDelete("restrict"),
  ],
);

export const salesOrders = pgTable(
  "sales_orders",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    quotationId: uuid("quotation_id"),
    orderNumber: text("order_number").notNull(),
    orderDate: date("order_date").notNull(),
    expectedDeliveryDate: date("expected_delivery_date"),
    financialYear: text("financial_year").notNull(),
    status: text("status").notNull().default("DRAFT"),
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
    unique("sales_orders_organization_id_id_unique").on(table.organizationId, table.id),
    unique("sales_orders_org_company_number_unique").on(
      table.organizationId,
      table.companyId,
      table.orderNumber,
    ),
    foreignKey({
      name: "sales_orders_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_orders_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_orders_org_customer_fk",
      columns: [table.organizationId, table.customerId],
      foreignColumns: [parties.organizationId, parties.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_orders_org_quotation_fk",
      columns: [table.organizationId, table.quotationId],
      foreignColumns: [quotations.organizationId, quotations.id],
    }).onDelete("restrict"),
    index("sales_orders_org_company_date_idx").on(
      table.organizationId,
      table.companyId,
      table.orderDate,
    ),
    check(
      "sales_orders_status_check",
      sql`${table.status} IN ('DRAFT', 'CONFIRMED', 'INVOICED', 'CANCELLED')`,
    ),
  ],
);

export const salesOrderLines = pgTable(
  "sales_order_lines",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    salesOrderId: uuid("sales_order_id").notNull(),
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
    unique("sales_order_lines_organization_id_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "sales_order_lines_org_order_fk",
      columns: [table.organizationId, table.salesOrderId],
      foreignColumns: [salesOrders.organizationId, salesOrders.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "sales_order_lines_org_item_fk",
      columns: [table.organizationId, table.itemId],
      foreignColumns: [items.organizationId, items.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_order_lines_org_tax_fk",
      columns: [table.organizationId, table.taxRateId],
      foreignColumns: [taxRates.organizationId, taxRates.id],
    }).onDelete("restrict"),
  ],
);

export const salesInvoices = pgTable(
  "sales_invoices",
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
    customerId: uuid("customer_id").notNull(),
    quotationId: uuid("quotation_id"),
    salesOrderId: uuid("sales_order_id"),
    invoiceNumber: text("invoice_number"),
    invoiceDate: date("invoice_date").notNull(),
    dueDate: date("due_date").notNull(),
    financialYear: text("financial_year").notNull(),
    status: text("status").notNull().default("DRAFT"),
    paymentStatus: text("payment_status").notNull().default("UNPAID"),
    placeOfSupplyStateCode: char("place_of_supply_state_code", { length: 2 }).notNull(),
    supplyType: text("supply_type").notNull(),
    roundingMode: text("rounding_mode").notNull().default("nearest_rupee"),
    supplierGstin: text("supplier_gstin"),
    supplierStateCode: char("supplier_state_code", { length: 2 }),
    customerName: text("customer_name").notNull(),
    customerGstin: text("customer_gstin"),
    customerStateCode: char("customer_state_code", { length: 2 }),
    billingAddress: jsonb("billing_address").$type<Record<string, unknown>>(),
    shippingAddress: jsonb("shipping_address").$type<Record<string, unknown>>(),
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
    paidAmount: numeric("paid_amount", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    creditedAmount: numeric("credited_amount", { precision: 18, scale: 4 })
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
    unique("sales_invoices_organization_id_id_unique").on(table.organizationId, table.id),
    unique("sales_invoices_org_company_number_unique").on(
      table.organizationId,
      table.companyId,
      table.invoiceNumber,
    ),
    foreignKey({
      name: "sales_invoices_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_invoices_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_invoices_org_warehouse_fk",
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_invoices_org_customer_fk",
      columns: [table.organizationId, table.customerId],
      foreignColumns: [parties.organizationId, parties.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_invoices_org_quotation_fk",
      columns: [table.organizationId, table.quotationId],
      foreignColumns: [quotations.organizationId, quotations.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_invoices_org_order_fk",
      columns: [table.organizationId, table.salesOrderId],
      foreignColumns: [salesOrders.organizationId, salesOrders.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_invoices_org_journal_fk",
      columns: [table.organizationId, table.journalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_invoices_org_reversal_journal_fk",
      columns: [table.organizationId, table.reversalJournalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    index("sales_invoices_org_company_date_idx").on(
      table.organizationId,
      table.companyId,
      table.invoiceDate,
    ),
    check("sales_invoices_status_check", sql`${table.status} IN ('DRAFT', 'POSTED', 'VOIDED')`),
    check(
      "sales_invoices_payment_status_check",
      sql`${table.paymentStatus} IN ('UNPAID', 'PARTIALLY_PAID', 'PAID')`,
    ),
    check("sales_invoices_balance_check", sql`${table.balanceDue} >= 0`),
  ],
);

export const salesInvoiceLines = pgTable(
  "sales_invoice_lines",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    salesInvoiceId: uuid("sales_invoice_id").notNull(),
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
    cogsUnitCost: numeric("cogs_unit_cost", { precision: 18, scale: 4 }),
  },
  (table) => [
    unique("sales_invoice_lines_organization_id_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "sales_invoice_lines_org_invoice_fk",
      columns: [table.organizationId, table.salesInvoiceId],
      foreignColumns: [salesInvoices.organizationId, salesInvoices.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "sales_invoice_lines_org_item_fk",
      columns: [table.organizationId, table.itemId],
      foreignColumns: [items.organizationId, items.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_invoice_lines_org_warehouse_fk",
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "sales_invoice_lines_org_tax_fk",
      columns: [table.organizationId, table.taxRateId],
      foreignColumns: [taxRates.organizationId, taxRates.id],
    }).onDelete("restrict"),
  ],
);

export const creditNotes = pgTable(
  "credit_notes",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id").notNull(),
    salesInvoiceId: uuid("sales_invoice_id").notNull(),
    customerId: uuid("customer_id").notNull(),
    warehouseId: uuid("warehouse_id"),
    creditNoteNumber: text("credit_note_number"),
    creditNoteDate: date("credit_note_date").notNull(),
    financialYear: text("financial_year").notNull(),
    reason: text("reason").notNull(),
    status: text("status").notNull().default("DRAFT"),
    restockItems: boolean("restock_items").notNull().default(false),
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
    supplierGstin: text("supplier_gstin"),
    supplierStateCode: char("supplier_state_code", { length: 2 }),
    customerName: text("customer_name"),
    customerGstin: text("customer_gstin"),
    customerStateCode: char("customer_state_code", { length: 2 }),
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
    unique("credit_notes_organization_id_id_unique").on(table.organizationId, table.id),
    unique("credit_notes_org_company_number_unique").on(
      table.organizationId,
      table.companyId,
      table.creditNoteNumber,
    ),
    foreignKey({
      name: "credit_notes_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "credit_notes_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "credit_notes_org_invoice_fk",
      columns: [table.organizationId, table.salesInvoiceId],
      foreignColumns: [salesInvoices.organizationId, salesInvoices.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "credit_notes_org_customer_fk",
      columns: [table.organizationId, table.customerId],
      foreignColumns: [parties.organizationId, parties.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "credit_notes_org_warehouse_fk",
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "credit_notes_org_journal_fk",
      columns: [table.organizationId, table.journalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    index("credit_notes_org_invoice_idx").on(table.organizationId, table.salesInvoiceId),
    check("credit_notes_status_check", sql`${table.status} IN ('DRAFT', 'POSTED')`),
    check(
      "credit_notes_credit_amounts_check",
      sql`${table.appliedAmount} >= 0 AND ${table.availableCreditAmount} >= 0`,
    ),
  ],
);

export const creditNoteLines = pgTable(
  "credit_note_lines",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    creditNoteId: uuid("credit_note_id").notNull(),
    salesInvoiceLineId: uuid("sales_invoice_line_id"),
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
    restockUnitCost: numeric("restock_unit_cost", { precision: 18, scale: 4 }),
  },
  (table) => [
    unique("credit_note_lines_organization_id_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "credit_note_lines_org_note_fk",
      columns: [table.organizationId, table.creditNoteId],
      foreignColumns: [creditNotes.organizationId, creditNotes.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "credit_note_lines_org_invoice_line_fk",
      columns: [table.organizationId, table.salesInvoiceLineId],
      foreignColumns: [salesInvoiceLines.organizationId, salesInvoiceLines.id],
    }).onDelete("restrict"),
    index("credit_note_lines_org_invoice_line_idx").on(
      table.organizationId,
      table.salesInvoiceLineId,
    ),
    foreignKey({
      name: "credit_note_lines_org_item_fk",
      columns: [table.organizationId, table.itemId],
      foreignColumns: [items.organizationId, items.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "credit_note_lines_org_tax_fk",
      columns: [table.organizationId, table.taxRateId],
      foreignColumns: [taxRates.organizationId, taxRates.id],
    }).onDelete("restrict"),
  ],
);

export const creditNoteApplications = pgTable(
  "credit_note_applications",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id").notNull(),
    creditNoteId: uuid("credit_note_id").notNull(),
    applicationType: text("application_type").notNull(),
    targetSalesInvoiceId: uuid("target_sales_invoice_id"),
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
    unique("cn_applications_org_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "cn_applications_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "cn_applications_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "cn_applications_org_note_fk",
      columns: [table.organizationId, table.creditNoteId],
      foreignColumns: [creditNotes.organizationId, creditNotes.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "cn_applications_org_invoice_fk",
      columns: [table.organizationId, table.targetSalesInvoiceId],
      foreignColumns: [salesInvoices.organizationId, salesInvoices.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "cn_applications_org_refund_acct_fk",
      columns: [table.organizationId, table.refundAccountId],
      foreignColumns: [glAccounts.organizationId, glAccounts.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "cn_applications_org_journal_fk",
      columns: [table.organizationId, table.journalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    index("cn_applications_org_note_idx").on(table.organizationId, table.creditNoteId),
    index("cn_applications_org_invoice_idx").on(table.organizationId, table.targetSalesInvoiceId),
    check(
      "cn_applications_type_check",
      sql`${table.applicationType} IN ('INVOICE_OFFSET', 'REFUND')`,
    ),
    check(
      "cn_applications_mode_check",
      sql`${table.paymentMode} IS NULL OR ${table.paymentMode} IN ('BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'CARD', 'OTHER')`,
    ),
    check("cn_applications_amount_check", sql`${table.amount} > 0`),
    check(
      "cn_applications_target_exclusivity_check",
      sql`(${table.applicationType} = 'INVOICE_OFFSET' AND ${table.targetSalesInvoiceId} IS NOT NULL AND ${table.refundAccountId} IS NULL) OR (${table.applicationType} = 'REFUND' AND ${table.refundAccountId} IS NOT NULL AND ${table.targetSalesInvoiceId} IS NULL)`,
    ),
  ],
);

export type Quotation = typeof quotations.$inferSelect;
export type SalesOrder = typeof salesOrders.$inferSelect;
export type SalesInvoice = typeof salesInvoices.$inferSelect;
export type CreditNote = typeof creditNotes.$inferSelect;
export type CreditNoteApplication = typeof creditNoteApplications.$inferSelect;
