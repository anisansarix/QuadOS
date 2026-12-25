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

import { companies } from "@/server/db/schema/companies";
import { organizations } from "@/server/db/schema/organizations";

/**
 * Non-tenant read-only reference table holding default Indian GST slabs.
 * Copied into each company's tenant-scoped `tax_rates` table on creation so
 * `tax_rates.organization_id` is ALWAYS NOT NULL under uniform FORCE RLS.
 */
export const systemTaxTemplates = pgTable("system_tax_templates", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  taxType: text("tax_type").notNull(),
  ratePercent: numeric("rate_percent", { precision: 6, scale: 3 }).notNull(),
  cgstPercent: numeric("cgst_percent", { precision: 6, scale: 3 }).notNull(),
  sgstPercent: numeric("sgst_percent", { precision: 6, scale: 3 }).notNull(),
  igstPercent: numeric("igst_percent", { precision: 6, scale: 3 }).notNull(),
  cessPercent: numeric("cess_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
  effectiveFrom: date("effective_from").notNull().default("2017-07-01"),
  effectiveTo: date("effective_to"),
  isDefault: boolean("is_default").notNull().default(false),
  sortOrder: smallint("sort_order").notNull().default(0),
});

export const taxRates = pgTable(
  "tax_rates",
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
    taxType: text("tax_type").notNull(),
    ratePercent: numeric("rate_percent", { precision: 6, scale: 3 }).notNull(),
    cgstPercent: numeric("cgst_percent", { precision: 6, scale: 3 }).notNull(),
    sgstPercent: numeric("sgst_percent", { precision: 6, scale: 3 }).notNull(),
    igstPercent: numeric("igst_percent", { precision: 6, scale: 3 }).notNull(),
    cessPercent: numeric("cess_percent", { precision: 6, scale: 3 }).notNull().default("0.000"),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
    isDefault: boolean("is_default").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("tax_rates_organization_id_id_unique").on(table.organizationId, table.id),
    unique("tax_rates_org_company_code_eff_unique").on(
      table.organizationId,
      table.companyId,
      table.code,
      table.effectiveFrom,
    ),
    foreignKey({
      name: "tax_rates_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    index("tax_rates_org_company_idx").on(table.organizationId, table.companyId),
    check(
      "tax_rates_type_check",
      sql`${table.taxType} IN ('GST', 'EXEMPT', 'NIL_RATED', 'NON_GST')`,
    ),
    check(
      "tax_rates_non_negative_check",
      sql`${table.ratePercent} >= 0 AND ${table.cgstPercent} >= 0 AND ${table.sgstPercent} >= 0 AND ${table.igstPercent} >= 0 AND ${table.cessPercent} >= 0`,
    ),
    check(
      "tax_rates_gst_split_check",
      sql`${table.taxType} <> 'GST' OR (${table.cgstPercent} + ${table.sgstPercent} = ${table.igstPercent} AND ${table.igstPercent} = ${table.ratePercent})`,
    ),
    check(
      "tax_rates_effective_range_check",
      sql`${table.effectiveTo} IS NULL OR ${table.effectiveTo} >= ${table.effectiveFrom}`,
    ),
  ],
);

export const parties = pgTable(
  "parties",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    partyType: text("party_type").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    gstin: text("gstin"),
    pan: text("pan"),
    stateCode: char("state_code", { length: 2 }).notNull(),
    email: text("email"),
    phone: text("phone"),
    billingAddress: jsonb("billing_address").$type<Record<string, unknown>>(),
    shippingAddress: jsonb("shipping_address").$type<Record<string, unknown>>(),
    creditLimit: numeric("credit_limit", { precision: 18, scale: 4 }),
    paymentTermsDays: smallint("payment_terms_days").notNull().default(0),
    defaultTdsSection: text("default_tds_section"),
    defaultTdsRate: numeric("default_tds_rate", { precision: 5, scale: 2 }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("parties_organization_id_id_unique").on(table.organizationId, table.id),
    unique("parties_org_company_code_unique").on(table.organizationId, table.companyId, table.code),
    foreignKey({
      name: "parties_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    index("parties_org_company_type_idx").on(
      table.organizationId,
      table.companyId,
      table.partyType,
    ),
    check("parties_type_check", sql`${table.partyType} IN ('CUSTOMER', 'VENDOR', 'BOTH')`),
    check("parties_state_code_check", sql`${table.stateCode} ~ '^[0-9]{2}$'`),
    check(
      "parties_gstin_format_check",
      sql`${table.gstin} IS NULL OR ${table.gstin} ~ '^[0-9A-Z]{15}$'`,
    ),
    check("parties_payment_terms_check", sql`${table.paymentTermsDays} >= 0`),
    check(
      "parties_tds_rate_check",
      sql`${table.defaultTdsRate} IS NULL OR (${table.defaultTdsRate} >= 0 AND ${table.defaultTdsRate} <= 100)`,
    ),
  ],
);

export const items = pgTable(
  "items",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    itemType: text("item_type").notNull(),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    hsnSacCode: text("hsn_sac_code").notNull(),
    unitOfMeasure: text("unit_of_measure").notNull().default("NOS"),
    trackInventory: boolean("track_inventory").notNull().default(false),
    defaultTaxRateId: uuid("default_tax_rate_id"),
    salePrice: numeric("sale_price", { precision: 18, scale: 4 }).notNull().default("0.0000"),
    purchasePrice: numeric("purchase_price", { precision: 18, scale: 4 })
      .notNull()
      .default("0.0000"),
    defaultTdsSection: text("default_tds_section"),
    defaultTdsRate: numeric("default_tds_rate", { precision: 5, scale: 2 }),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("items_organization_id_id_unique").on(table.organizationId, table.id),
    unique("items_org_company_sku_unique").on(table.organizationId, table.companyId, table.sku),
    foreignKey({
      name: "items_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "items_org_tax_rate_fk",
      columns: [table.organizationId, table.defaultTaxRateId],
      foreignColumns: [taxRates.organizationId, taxRates.id],
    }).onDelete("restrict"),
    index("items_org_company_type_idx").on(table.organizationId, table.companyId, table.itemType),
    check("items_type_check", sql`${table.itemType} IN ('GOODS', 'SERVICE')`),
    check(
      "items_service_no_inventory_check",
      sql`${table.itemType} = 'GOODS' OR ${table.trackInventory} = false`,
    ),
    check(
      "items_non_negative_prices_check",
      sql`${table.salePrice} >= 0 AND ${table.purchasePrice} >= 0`,
    ),
    check(
      "items_tds_rate_check",
      sql`${table.defaultTdsRate} IS NULL OR (${table.defaultTdsRate} >= 0 AND ${table.defaultTdsRate} <= 100)`,
    ),
  ],
);

export type SystemTaxTemplate = typeof systemTaxTemplates.$inferSelect;
export type TaxRate = typeof taxRates.$inferSelect;
export type Party = typeof parties.$inferSelect;
export type Item = typeof items.$inferSelect;
