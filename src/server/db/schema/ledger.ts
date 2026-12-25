import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  numeric,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { authUsers } from "@/server/db/schema/auth";
import { companies } from "@/server/db/schema/companies";
import { glAccounts } from "@/server/db/schema/finance";
import { items, parties } from "@/server/db/schema/masters";
import { organizations } from "@/server/db/schema/organizations";
import { branches, warehouses } from "@/server/db/schema/platform";

export const JOURNAL_SOURCE_DOC_TYPES = [
  "SALES_INVOICE",
  "CREDIT_NOTE",
  "PAYMENT_RECEIPT",
  "PURCHASE_BILL",
  "DEBIT_NOTE",
  "PAYMENT_MADE",
  "OPENING_BALANCE",
  "MANUAL",
  "CONTRA",
  "REVERSAL",
] as const;

export type JournalSourceDocType = (typeof JOURNAL_SOURCE_DOC_TYPES)[number];

/** Append-only double-entry journal header (UPDATE/DELETE revoked from quados_app). */
export const journalEntries = pgTable(
  "journal_entries",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id"),
    entryNumber: text("entry_number").notNull(),
    entryDate: date("entry_date").notNull(),
    financialYear: text("financial_year").notNull(),
    sourceDocType: text("source_doc_type").notNull(),
    sourceDocId: uuid("source_doc_id"),
    narration: text("narration"),
    totalDebit: numeric("total_debit", { precision: 18, scale: 4 }).notNull(),
    totalCredit: numeric("total_credit", { precision: 18, scale: 4 }).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("journal_entries_organization_id_id_unique").on(table.organizationId, table.id),
    unique("journal_entries_org_company_number_unique").on(
      table.organizationId,
      table.companyId,
      table.entryNumber,
    ),
    foreignKey({
      name: "journal_entries_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "journal_entries_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    index("journal_entries_org_company_date_idx").on(
      table.organizationId,
      table.companyId,
      table.entryDate,
    ),
    check(
      "journal_entries_balanced_check",
      sql`${table.totalDebit} = ${table.totalCredit} AND ${table.totalDebit} > 0`,
    ),
    check(
      "journal_entries_source_doc_type_check",
      sql`${table.sourceDocType} IN ('SALES_INVOICE', 'CREDIT_NOTE', 'PAYMENT_RECEIPT', 'PURCHASE_BILL', 'DEBIT_NOTE', 'PAYMENT_MADE', 'OPENING_BALANCE', 'MANUAL', 'CONTRA', 'REVERSAL')`,
    ),
  ],
);

/** Append-only double-entry journal line (UPDATE/DELETE revoked from quados_app). */
export const journalLines = pgTable(
  "journal_lines",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    journalEntryId: uuid("journal_entry_id").notNull(),
    lineNumber: smallint("line_number").notNull(),
    glAccountId: uuid("gl_account_id").notNull(),
    partyId: uuid("party_id"),
    debit: numeric("debit", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    credit: numeric("credit", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("journal_lines_organization_id_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "journal_lines_org_entry_fk",
      columns: [table.organizationId, table.journalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "journal_lines_org_account_fk",
      columns: [table.organizationId, table.glAccountId],
      foreignColumns: [glAccounts.organizationId, glAccounts.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "journal_lines_org_party_fk",
      columns: [table.organizationId, table.partyId],
      foreignColumns: [parties.organizationId, parties.id],
    }).onDelete("restrict"),
    index("journal_lines_org_entry_idx").on(table.organizationId, table.journalEntryId),
    index("journal_lines_org_account_idx").on(table.organizationId, table.glAccountId),
    check(
      "journal_lines_debit_credit_check",
      sql`${table.debit} >= 0 AND ${table.credit} >= 0 AND NOT (${table.debit} > 0 AND ${table.credit} > 0) AND (${table.debit} > 0 OR ${table.credit} > 0)`,
    ),
  ],
);

/** Mutable locked summary updated strictly by `recordStockMovement`. */
export const stockBalances = pgTable(
  "stock_balances",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    itemId: uuid("item_id").notNull(),
    qtyOnHand: numeric("qty_on_hand", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    avgUnitCost: numeric("avg_unit_cost", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    valuationAmount: numeric("valuation_amount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("stock_balances_organization_id_id_unique").on(table.organizationId, table.id),
    unique("stock_balances_scope_unique").on(
      table.organizationId,
      table.companyId,
      table.warehouseId,
      table.itemId,
    ),
    foreignKey({
      name: "stock_balances_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_balances_org_warehouse_fk",
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_balances_org_item_fk",
      columns: [table.organizationId, table.itemId],
      foreignColumns: [items.organizationId, items.id],
    }).onDelete("restrict"),
  ],
);

/** Append-only stock movement ledger (UPDATE/DELETE revoked from quados_app). */
export const stockLedgerEntries = pgTable(
  "stock_ledger_entries",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    warehouseId: uuid("warehouse_id").notNull(),
    itemId: uuid("item_id").notNull(),
    movementDate: date("movement_date").notNull(),
    sourceDocType: text("source_doc_type").notNull(),
    sourceDocId: uuid("source_doc_id").notNull(),
    sourceLineId: uuid("source_line_id"),
    qtyDelta: numeric("qty_delta", { precision: 18, scale: 4 }).notNull(),
    unitCost: numeric("unit_cost", { precision: 18, scale: 4 }).notNull(),
    valueDelta: numeric("value_delta", { precision: 18, scale: 4 }).notNull(),
    runningQty: numeric("running_qty", { precision: 18, scale: 4 }).notNull(),
    runningAvgCost: numeric("running_avg_cost", { precision: 18, scale: 4 }).notNull(),
    runningValuation: numeric("running_valuation", { precision: 18, scale: 4 }).notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("stock_ledger_organization_id_id_unique").on(table.organizationId, table.id),
    foreignKey({
      name: "stock_ledger_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_ledger_org_warehouse_fk",
      columns: [table.organizationId, table.warehouseId],
      foreignColumns: [warehouses.organizationId, warehouses.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "stock_ledger_org_item_fk",
      columns: [table.organizationId, table.itemId],
      foreignColumns: [items.organizationId, items.id],
    }).onDelete("restrict"),
    index("stock_ledger_lookup_idx").on(
      table.organizationId,
      table.warehouseId,
      table.itemId,
      table.createdAt,
    ),
    check("stock_ledger_qty_nonzero_check", sql`${table.qtyDelta} <> 0`),
    check("stock_ledger_unit_cost_check", sql`${table.unitCost} >= 0`),
    check(
      "stock_ledger_source_doc_type_check",
      sql`${table.sourceDocType} IN ('SALES_INVOICE', 'CREDIT_NOTE', 'PURCHASE_BILL', 'DEBIT_NOTE', 'OPENING_STOCK', 'ADJUSTMENT', 'REVERSAL')`,
    ),
  ],
);

/** Shared settlement header for O2C Receipts and P2P Payments. */
export const payments = pgTable(
  "payments",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id").notNull(),
    partyId: uuid("party_id").notNull(),
    paymentDirection: text("payment_direction").notNull(),
    paymentNumber: text("payment_number").notNull(),
    paymentDate: date("payment_date").notNull(),
    financialYear: text("financial_year").notNull(),
    paymentMode: text("payment_mode").notNull(),
    depositAccountId: uuid("deposit_account_id").notNull(),
    referenceNumber: text("reference_number"),
    netAmount: numeric("net_amount", { precision: 18, scale: 4 }).notNull(),
    tdsAmount: numeric("tds_amount", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    tdsSection: text("tds_section"),
    grossAmount: numeric("gross_amount", { precision: 18, scale: 4 }).notNull(),
    status: text("status").notNull().default("POSTED"),
    allocatedAmount: numeric("allocated_amount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    unallocatedAmount: numeric("unallocated_amount", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    notes: text("notes"),
    journalEntryId: uuid("journal_entry_id"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedByUserId: uuid("voided_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    voidReason: text("void_reason"),
    reversalJournalEntryId: uuid("reversal_journal_entry_id"),
    createdByUserId: uuid("created_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("payments_organization_id_id_unique").on(table.organizationId, table.id),
    unique("payments_org_company_number_unique").on(
      table.organizationId,
      table.companyId,
      table.paymentNumber,
    ),
    foreignKey({
      name: "payments_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "payments_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "payments_org_party_fk",
      columns: [table.organizationId, table.partyId],
      foreignColumns: [parties.organizationId, parties.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "payments_org_deposit_account_fk",
      columns: [table.organizationId, table.depositAccountId],
      foreignColumns: [glAccounts.organizationId, glAccounts.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "payments_org_journal_fk",
      columns: [table.organizationId, table.journalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "payments_org_reversal_journal_fk",
      columns: [table.organizationId, table.reversalJournalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    index("payments_org_company_date_idx").on(
      table.organizationId,
      table.companyId,
      table.paymentDate,
    ),
    check("payments_direction_check", sql`${table.paymentDirection} IN ('RECEIPT', 'PAYMENT')`),
    check(
      "payments_mode_check",
      sql`${table.paymentMode} IN ('BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'CARD', 'OTHER')`,
    ),
    check("payments_status_check", sql`${table.status} IN ('POSTED', 'VOIDED')`),
    check(
      "payments_amounts_check",
      sql`${table.netAmount} >= 0 AND ${table.tdsAmount} >= 0 AND ${table.grossAmount} > 0 AND ${table.grossAmount} = ${table.netAmount} + ${table.tdsAmount}`,
    ),
    check(
      "payments_allocation_balance_check",
      sql`${table.allocatedAmount} >= 0 AND ${table.unallocatedAmount} >= 0 AND ((${table.status} = 'VOIDED' AND ${table.allocatedAmount} = 0 AND ${table.unallocatedAmount} = 0) OR (${table.status} = 'POSTED' AND ${table.allocatedAmount} + ${table.unallocatedAmount} = ${table.grossAmount}))`,
    ),
  ],
);

export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    paymentId: uuid("payment_id").notNull(),
    targetDocType: text("target_doc_type").notNull(),
    targetDocId: uuid("target_doc_id").notNull(),
    allocatedAmount: numeric("allocated_amount", { precision: 18, scale: 4 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("payment_allocations_organization_id_id_unique").on(table.organizationId, table.id),
    unique("payment_allocations_unique").on(
      table.organizationId,
      table.paymentId,
      table.targetDocType,
      table.targetDocId,
    ),
    foreignKey({
      name: "payment_allocations_org_payment_fk",
      columns: [table.organizationId, table.paymentId],
      foreignColumns: [payments.organizationId, payments.id],
    }).onDelete("restrict"),
    index("payment_allocations_target_idx").on(
      table.organizationId,
      table.targetDocType,
      table.targetDocId,
    ),
    check(
      "payment_allocations_target_type_check",
      sql`${table.targetDocType} IN ('SALES_INVOICE', 'PURCHASE_BILL')`,
    ),
    check("payment_allocations_amount_check", sql`${table.allocatedAmount} > 0`),
  ],
);

/** Append-only reversal linkage table (UPDATE/DELETE revoked from quados_app). */
export const journalReversals = pgTable(
  "journal_reversals",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    reversedJournalEntryId: uuid("reversed_journal_entry_id").notNull(),
    reversingJournalEntryId: uuid("reversing_journal_entry_id").notNull(),
    reversalDate: date("reversal_date").notNull(),
    reason: text("reason").notNull(),
    reversedByUserId: uuid("reversed_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("journal_reversals_org_reversed_unique").on(
      table.organizationId,
      table.reversedJournalEntryId,
    ),
    unique("journal_reversals_org_reversing_unique").on(
      table.organizationId,
      table.reversingJournalEntryId,
    ),
    foreignKey({
      name: "journal_reversals_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "journal_reversals_org_reversed_fk",
      columns: [table.organizationId, table.reversedJournalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "journal_reversals_org_reversing_fk",
      columns: [table.organizationId, table.reversingJournalEntryId],
      foreignColumns: [journalEntries.organizationId, journalEntries.id],
    }).onDelete("restrict"),
    index("journal_reversals_org_company_idx").on(
      table.organizationId,
      table.companyId,
      table.reversalDate,
    ),
    check(
      "journal_reversals_not_self_check",
      sql`${table.reversedJournalEntryId} <> ${table.reversingJournalEntryId}`,
    ),
  ],
);

export type JournalEntry = typeof journalEntries.$inferSelect;
export type JournalLine = typeof journalLines.$inferSelect;
export type JournalReversal = typeof journalReversals.$inferSelect;
export type StockBalance = typeof stockBalances.$inferSelect;
export type StockLedgerEntry = typeof stockLedgerEntries.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type PaymentAllocation = typeof paymentAllocations.$inferSelect;
