import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { companies } from "@/server/db/schema/companies";
import { organizations } from "@/server/db/schema/organizations";
import { branches } from "@/server/db/schema/platform";

export const DOCUMENT_TYPES = [
  "QUOTATION",
  "SALES_ORDER",
  "SALES_INVOICE",
  "CREDIT_NOTE",
  "PURCHASE_ORDER",
  "PURCHASE_BILL",
  "DEBIT_NOTE",
  "PAYMENT_RECEIPT",
  "PAYMENT_MADE",
  "JOURNAL_ENTRY",
  "OPENING_BALANCE",
] as const;

export type DocumentType = (typeof DOCUMENT_TYPES)[number];

/**
 * Named `gl_accounts` (never `accounts`) to avoid collision with Better Auth `auth_accounts`.
 */
export const glAccounts = pgTable(
  "gl_accounts",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    accountType: text("account_type").notNull(),
    systemRole: text("system_role"),
    isPaymentAccount: boolean("is_payment_account").notNull().default(false),
    isSystem: boolean("is_system").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("gl_accounts_organization_id_id_unique").on(table.organizationId, table.id),
    unique("gl_accounts_org_company_code_unique").on(
      table.organizationId,
      table.companyId,
      table.code,
    ),
    uniqueIndex("gl_accounts_org_company_system_role_idx")
      .on(table.organizationId, table.companyId, table.systemRole)
      .where(sql`${table.systemRole} IS NOT NULL`),
    foreignKey({
      name: "gl_accounts_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    index("gl_accounts_org_company_type_idx").on(
      table.organizationId,
      table.companyId,
      table.accountType,
    ),
    check(
      "gl_accounts_type_check",
      sql`${table.accountType} IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE')`,
    ),
    check(
      "gl_accounts_payment_asset_check",
      sql`NOT ${table.isPaymentAccount} OR ${table.accountType} = 'ASSET'`,
    ),
  ],
);

export const documentSequences = pgTable(
  "document_sequences",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id"),
    documentType: text("document_type").notNull(),
    financialYear: text("financial_year").notNull(),
    prefix: text("prefix").notNull(),
    nextNumber: integer("next_number").notNull().default(1),
    padding: smallint("padding").notNull().default(4),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("doc_sequences_organization_id_id_unique").on(table.organizationId, table.id),
    unique("doc_sequences_scope_unique")
      .on(
        table.organizationId,
        table.companyId,
        table.branchId,
        table.documentType,
        table.financialYear,
      )
      .nullsNotDistinct(),
    foreignKey({
      name: "doc_sequences_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "doc_sequences_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    check("doc_sequences_next_number_check", sql`${table.nextNumber} >= 1`),
    check("doc_sequences_padding_check", sql`${table.padding} BETWEEN 3 AND 8`),
    check(
      "doc_sequences_doc_type_check",
      sql`${table.documentType} IN ('QUOTATION', 'SALES_ORDER', 'SALES_INVOICE', 'CREDIT_NOTE', 'PURCHASE_ORDER', 'PURCHASE_BILL', 'DEBIT_NOTE', 'PAYMENT_RECEIPT', 'PAYMENT_MADE', 'JOURNAL_ENTRY', 'OPENING_BALANCE')`,
    ),
  ],
);

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    operation: text("operation").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    requestHash: text("request_hash").notNull(),
    status: text("status").notNull().default("IN_PROGRESS"),
    responseStatus: smallint("response_status"),
    responseBody: jsonb("response_body"),
    resourceId: uuid("resource_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    unique("idempotency_keys_organization_id_id_unique").on(table.organizationId, table.id),
    unique("idempotency_keys_org_op_key_unique").on(
      table.organizationId,
      table.operation,
      table.idempotencyKey,
    ),
    index("idempotency_keys_expires_at_idx").on(table.expiresAt),
    check("idempotency_keys_status_check", sql`${table.status} IN ('IN_PROGRESS', 'COMPLETED')`),
  ],
);

export type GlAccount = typeof glAccounts.$inferSelect;
export type DocumentSequence = typeof documentSequences.$inferSelect;
export type IdempotencyKey = typeof idempotencyKeys.$inferSelect;
