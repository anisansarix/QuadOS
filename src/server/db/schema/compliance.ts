import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { authUsers } from "@/server/db/schema/auth";
import { companies } from "@/server/db/schema/companies";
import { organizations } from "@/server/db/schema/organizations";

export const gstEinvoiceRecords = pgTable(
  "gst_einvoice_records",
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
    status: text("status").notNull().default("NOT_GENERATED"),
    irn: text("irn"),
    ackNumber: text("ack_number"),
    ackDate: timestamp("ack_date", { withTimezone: true }),
    signedQrCode: text("signed_qr_code"),
    signedInvoiceJwt: text("signed_invoice_jwt"),
    irpProvider: text("irp_provider").notNull().default("MANUAL_NIC_PORTAL"),
    cancelReasonCode: text("cancel_reason_code"),
    cancelRemarks: text("cancel_remarks"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    lastPayloadSnapshot: jsonb("last_payload_snapshot").$type<Record<string, unknown>>(),
    createdByUserId: uuid("created_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("gst_einvoice_organization_id_id_unique").on(table.organizationId, table.id),
    unique("gst_einvoice_org_company_doc_unique").on(
      table.organizationId,
      table.companyId,
      table.documentType,
      table.documentId,
    ),
    uniqueIndex("gst_einvoice_org_company_irn_unique_idx")
      .on(table.organizationId, table.companyId, table.irn)
      .where(sql`${table.irn} IS NOT NULL`),
    foreignKey({
      name: "gst_einvoice_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    check(
      "gst_einvoice_doc_type_check",
      sql`${table.documentType} IN ('SALES_INVOICE', 'CREDIT_NOTE')`,
    ),
    check(
      "gst_einvoice_status_check",
      sql`${table.status} IN ('NOT_GENERATED', 'GENERATED', 'CANCELLED', 'FAILED')`,
    ),
  ],
);

export const gstEwayBills = pgTable(
  "gst_eway_bills",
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
    status: text("status").notNull().default("DRAFT"),
    ewayBillNumber: text("eway_bill_number"),
    ewayBillDate: timestamp("eway_bill_date", { withTimezone: true }),
    validUntil: timestamp("valid_until", { withTimezone: true }),
    supplyType: text("supply_type").notNull().default("O"),
    subSupplyType: text("sub_supply_type").notNull().default("1"),
    transportMode: text("transport_mode").notNull().default("ROAD"),
    distanceKm: integer("distance_km").notNull().default(0),
    transporterId: text("transporter_id"),
    transporterName: text("transporter_name"),
    transportDocNumber: text("transport_doc_number"),
    transportDocDate: date("transport_doc_date"),
    vehicleNumber: text("vehicle_number"),
    vehicleType: text("vehicle_type").notNull().default("REGULAR"),
    cancelReasonCode: text("cancel_reason_code"),
    cancelRemarks: text("cancel_remarks"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    lastPayloadSnapshot: jsonb("last_payload_snapshot").$type<Record<string, unknown>>(),
    createdByUserId: uuid("created_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("gst_eway_bills_organization_id_id_unique").on(table.organizationId, table.id),
    unique("gst_eway_bills_org_company_doc_unique").on(
      table.organizationId,
      table.companyId,
      table.documentType,
      table.documentId,
    ),
    uniqueIndex("gst_eway_bills_org_company_num_unique_idx")
      .on(table.organizationId, table.companyId, table.ewayBillNumber)
      .where(sql`${table.ewayBillNumber} IS NOT NULL`),
    foreignKey({
      name: "gst_eway_bills_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    check(
      "gst_eway_bills_doc_type_check",
      sql`${table.documentType} IN ('SALES_INVOICE', 'CREDIT_NOTE')`,
    ),
    check(
      "gst_eway_bills_status_check",
      sql`${table.status} IN ('DRAFT', 'GENERATED', 'CANCELLED')`,
    ),
    check(
      "gst_eway_bills_transport_mode_check",
      sql`${table.transportMode} IN ('ROAD', 'RAIL', 'AIR', 'SHIP')`,
    ),
    check(
      "gst_eway_bills_distance_check",
      sql`${table.distanceKm} >= 0 AND ${table.distanceKm} <= 4000`,
    ),
    check("gst_eway_bills_vehicle_type_check", sql`${table.vehicleType} IN ('REGULAR', 'ODC')`),
  ],
);

export type GstEinvoiceRecord = typeof gstEinvoiceRecords.$inferSelect;
export type GstEwayBill = typeof gstEwayBills.$inferSelect;
