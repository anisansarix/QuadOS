import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import { authUsers } from "@/server/db/schema/auth";
import { companies } from "@/server/db/schema/companies";
import { organizations } from "@/server/db/schema/organizations";

export const documentDispatches = pgTable(
  "document_dispatches",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    documentType: text("document_type").notNull(),
    documentId: uuid("document_id").notNull(),
    channel: text("channel").notNull().default("EMAIL"),
    recipientEmail: text("recipient_email").notNull(),
    subject: text("subject").notNull(),
    messageBody: text("message_body"),
    status: text("status").notNull().default("QUEUED"),
    jobId: text("job_id"),
    storageProvider: text("storage_provider"),
    storageKey: text("storage_key"),
    emailProvider: text("email_provider"),
    providerMessageId: text("provider_message_id"),
    errorMessage: text("error_message"),
    requestedByUserId: uuid("requested_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("document_dispatches_organization_id_id_unique").on(table.organizationId, table.id),
    index("document_dispatches_org_doc_created_idx").on(
      table.organizationId,
      table.documentType,
      table.documentId,
      table.createdAt,
    ),
    foreignKey({
      name: "document_dispatches_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    check(
      "document_dispatches_doc_type_check",
      sql`${table.documentType} IN ('SALES_INVOICE', 'CREDIT_NOTE', 'QUOTATION', 'PURCHASE_ORDER')`,
    ),
    check("document_dispatches_channel_check", sql`${table.channel} IN ('EMAIL')`),
    check(
      "document_dispatches_status_check",
      sql`${table.status} IN ('QUEUED', 'PROCESSING', 'SENT', 'FAILED')`,
    ),
  ],
);

export type DocumentDispatch = typeof documentDispatches.$inferSelect;
