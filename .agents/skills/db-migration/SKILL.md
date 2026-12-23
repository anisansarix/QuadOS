---
name: db-migration
description: >-
  Guides QuadOS Drizzle schema authoring, forward-only PostgreSQL 16 SQL
  migrations, dual-role FORCE RLS policies, and negative RLS integration
  testing. Use when adding or modifying database tables, columns, indexes,
  constraints, or RLS policies.
---

# QuadOS Database Migration Skill

Follow this checklist for every schema change in `src/server/db/schema/` and `drizzle/`.

## Schema Standards

- **Exact numeric types:** Use `numeric(..., { precision: 18, scale: 4 })` for money, tax rates, discounts, unit costs, and quantities. Never use `real`, `doublePrecision`, or float.
- **Dates & timestamps:** Use `timestamp(..., { withTimezone: true })` (UTC) for instants and `date(...)` for invoice/bill/accounting dates.
- **Naming rulings:**
  - Prefix Better Auth tables `auth_*` (`auth_users`, `auth_sessions`, `auth_accounts`, `auth_verifications`).
  - Name the ERP Chart of Accounts `gl_accounts`.
  - Keep global GST defaults in `system_tax_templates` (copy into org-scoped `tax_rates`). Never use nullable `organization_id` on tenant tables.
- **Tenant scoping & composite FKs:** Every tenant-owned table must include `organization_id UUID NOT NULL` and a composite unique constraint `UNIQUE (organization_id, id)` so child tables enforce composite foreign keys preventing cross-tenant references.
- **Opening balance sequences:** Use a dedicated `OPENING_BALANCE` (`OB`) sequence so statutory GST invoice numbering is never consumed.

## Migration & FORCE RLS Procedure

1. **Edit Drizzle schema** under `src/server/db/schema/` and export from `index.ts`.
2. **Generate migration:** Run `npm run db:generate` (creates versioned SQL in `drizzle/`). Never edit or squash an already-applied migration; always add a new forward migration.
3. **Add mandatory RLS migration SQL** (via `npx drizzle-kit generate --custom --name=enable_rls_<table>` when needed) for every new tenant table:
   - `GRANT SELECT, INSERT, UPDATE, DELETE` (omit `UPDATE`/`DELETE` on append-only ledgers and `audit_logs`) to `"quados_app"`.
   - `ALTER TABLE "<table>" ENABLE ROW LEVEL SECURITY;`
   - `ALTER TABLE "<table>" FORCE ROW LEVEL SECURITY;`
   - Fail-closed policy **`TO "quados_app"`** using `NULLIF(current_setting('app.current_organization_id', true), '')::uuid` for both `USING` and `WITH CHECK`.
   - Explicit owner policy **`FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true)`** (required because `FORCE ROW LEVEL SECURITY` also restricts table owners).
4. **Apply & verify idempotency:**
   - `npm run db:migrate` (dev) and `npm run db:migrate:test` (test).
   - Re-run `npm run db:migrate:test` to confirm clean idempotent no-op.
5. **Add/run negative RLS tests:** Verify via `npm run test:integration` that `quados_app` (`NOBYPASSRLS`) fails closed without context and cannot read/update/delete/forge another tenant's rows.
