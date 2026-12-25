import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  foreignKey,
  index,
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

export const branches = pgTable(
  "branches",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    name: text("name").notNull(),
    code: text("code").notNull(),
    gstin: text("gstin"),
    stateCode: char("state_code", { length: 2 }).notNull(),
    addressLine1: text("address_line1"),
    addressLine2: text("address_line2"),
    city: text("city"),
    pincode: text("pincode"),
    isDefault: boolean("is_default").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("branches_organization_id_id_unique").on(table.organizationId, table.id),
    unique("branches_org_company_code_unique").on(
      table.organizationId,
      table.companyId,
      table.code,
    ),
    foreignKey({
      name: "branches_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    uniqueIndex("branches_default_per_company_idx")
      .on(table.organizationId, table.companyId)
      .where(sql`${table.isDefault} = true`),
    index("branches_organization_id_idx").on(table.organizationId),
    check(
      "branches_state_code_check",
      sql`${table.stateCode} ~ '^[0-3][0-9]$' OR ${table.stateCode} = '97'`,
    ),
    check(
      "branches_gstin_format_check",
      sql`${table.gstin} IS NULL OR ${table.gstin} ~ '^[0-9A-Z]{15}$'`,
    ),
  ],
);

export const warehouses = pgTable(
  "warehouses",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    companyId: uuid("company_id").notNull(),
    branchId: uuid("branch_id"),
    name: text("name").notNull(),
    code: text("code").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("warehouses_organization_id_id_unique").on(table.organizationId, table.id),
    unique("warehouses_org_company_code_unique").on(
      table.organizationId,
      table.companyId,
      table.code,
    ),
    foreignKey({
      name: "warehouses_org_company_fk",
      columns: [table.organizationId, table.companyId],
      foreignColumns: [companies.organizationId, companies.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "warehouses_org_branch_fk",
      columns: [table.organizationId, table.branchId],
      foreignColumns: [branches.organizationId, branches.id],
    }).onDelete("restrict"),
    uniqueIndex("warehouses_default_per_company_idx")
      .on(table.organizationId, table.companyId)
      .where(sql`${table.isDefault} = true`),
    index("warehouses_organization_id_idx").on(table.organizationId),
  ],
);

export const roles = pgTable(
  "roles",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    isSystem: boolean("is_system").notNull().default(false),
    permissions: text("permissions")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("roles_organization_id_id_unique").on(table.organizationId, table.id),
    unique("roles_organization_id_slug_unique").on(table.organizationId, table.slug),
    index("roles_organization_id_idx").on(table.organizationId),
  ],
);

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "restrict" }),
    roleId: uuid("role_id").notNull(),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("org_memberships_organization_id_id_unique").on(table.organizationId, table.id),
    unique("org_memberships_org_user_unique").on(table.organizationId, table.userId),
    foreignKey({
      name: "org_memberships_org_role_fk",
      columns: [table.organizationId, table.roleId],
      foreignColumns: [roles.organizationId, roles.id],
    }).onDelete("restrict"),
    index("org_memberships_user_id_idx").on(table.userId),
    index("org_memberships_organization_id_idx").on(table.organizationId),
    check(
      "org_memberships_status_check",
      sql`${table.status} IN ('active', 'invited', 'suspended')`,
    ),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    actorUserId: uuid("actor_user_id").references(() => authUsers.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    requestId: text("request_id"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_logs_org_created_at_idx").on(table.organizationId, table.createdAt),
    index("audit_logs_org_entity_idx").on(table.organizationId, table.entityType, table.entityId),
  ],
);

export const organizationInvitations = pgTable(
  "organization_invitations",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    email: text("email").notNull(),
    roleId: uuid("role_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    status: text("status").notNull().default("PENDING"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    invitedByUserId: uuid("invited_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    acceptedByUserId: uuid("accepted_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    revokedByUserId: uuid("revoked_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "organization_invitations_org_role_fk",
      columns: [table.organizationId, table.roleId],
      foreignColumns: [roles.organizationId, roles.id],
    }).onDelete("restrict"),
    uniqueIndex("org_invitations_pending_email_unique_idx")
      .on(table.organizationId, sql`lower(${table.email})`)
      .where(sql`${table.status} = 'PENDING'`),
    index("org_invitations_org_status_created_idx").on(
      table.organizationId,
      table.status,
      table.createdAt,
    ),
    check(
      "organization_invitations_status_check",
      sql`${table.status} IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')`,
    ),
  ],
);

export type Branch = typeof branches.$inferSelect;
export type Warehouse = typeof warehouses.$inferSelect;
export type Role = typeof roles.$inferSelect;
export type OrganizationMembership = typeof organizationMemberships.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;
export type OrganizationInvitation = typeof organizationInvitations.$inferSelect;
