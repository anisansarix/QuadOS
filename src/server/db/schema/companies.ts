import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { organizations } from "@/server/db/schema/organizations";

export interface CompanyModuleFlags {
  inventory: boolean;
  services: boolean;
}

export const companies = pgTable(
  "companies",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    legalName: text("legal_name").notNull(),
    pan: text("pan"),
    financialYearStartMonth: smallint("financial_year_start_month").notNull().default(4),
    roundingMode: text("rounding_mode").notNull().default("nearest_rupee"),
    moduleFlags: jsonb("module_flags")
      .$type<CompanyModuleFlags>()
      .notNull()
      .default(sql`'{"inventory":true,"services":true}'::jsonb`),
    pdfSettings: jsonb("pdf_settings")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    booksLockedThrough: date("books_locked_through"),
    maxFuturePostingDays: smallint("max_future_posting_days").notNull().default(30),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("companies_organization_id_id_unique").on(table.organizationId, table.id),
    index("companies_organization_id_idx").on(table.organizationId),
    check(
      "companies_fy_start_month_check",
      sql`${table.financialYearStartMonth} >= 1 AND ${table.financialYearStartMonth} <= 12`,
    ),
    check(
      "companies_rounding_mode_check",
      sql`${table.roundingMode} IN ('nearest_rupee', 'exact_paise')`,
    ),
    check(
      "companies_max_future_posting_days_check",
      sql`${table.maxFuturePostingDays} >= 0 AND ${table.maxFuturePostingDays} <= 365`,
    ),
  ],
);

export type Company = typeof companies.$inferSelect;
export type NewCompany = typeof companies.$inferInsert;
