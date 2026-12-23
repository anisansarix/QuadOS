-- Phase 4.2a: Enforce FORCE ROW LEVEL SECURITY on all ledger and O2C tables.
-- journal_entries, journal_lines, and stock_ledger_entries are strictly append-only for quados_app.

-- Append-only ledger tables (SELECT + INSERT only for quados_app)
GRANT SELECT, INSERT ON TABLE "journal_entries", "journal_lines", "stock_ledger_entries" TO "quados_app";
--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE "journal_entries", "journal_lines", "stock_ledger_entries" FROM "quados_app";
--> statement-breakpoint
-- Standard tenant-scoped tables
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "stock_balances",
  "payments",
  "payment_allocations",
  "quotations",
  "quotation_lines",
  "sales_orders",
  "sales_order_lines",
  "sales_invoices",
  "sales_invoice_lines",
  "credit_notes",
  "credit_note_lines"
TO "quados_app";
--> statement-breakpoint
-- JOURNAL_ENTRIES (append-only)
ALTER TABLE "journal_entries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "journal_entries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "journal_entries_migrator_admin" ON "journal_entries"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "journal_entries_select" ON "journal_entries"
  AS PERMISSIVE FOR SELECT TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "journal_entries_insert" ON "journal_entries"
  AS PERMISSIVE FOR INSERT TO "quados_app"
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- JOURNAL_LINES (append-only)
ALTER TABLE "journal_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "journal_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "journal_lines_migrator_admin" ON "journal_lines"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "journal_lines_select" ON "journal_lines"
  AS PERMISSIVE FOR SELECT TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "journal_lines_insert" ON "journal_lines"
  AS PERMISSIVE FOR INSERT TO "quados_app"
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- STOCK_LEDGER_ENTRIES (append-only)
ALTER TABLE "stock_ledger_entries" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "stock_ledger_entries" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "stock_ledger_entries_migrator_admin" ON "stock_ledger_entries"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "stock_ledger_entries_select" ON "stock_ledger_entries"
  AS PERMISSIVE FOR SELECT TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "stock_ledger_entries_insert" ON "stock_ledger_entries"
  AS PERMISSIVE FOR INSERT TO "quados_app"
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- STOCK_BALANCES
ALTER TABLE "stock_balances" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "stock_balances" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "stock_balances_migrator_admin" ON "stock_balances"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "stock_balances_tenant_isolation" ON "stock_balances"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- PAYMENTS
ALTER TABLE "payments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "payments_migrator_admin" ON "payments"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "payments_tenant_isolation" ON "payments"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- PAYMENT_ALLOCATIONS
ALTER TABLE "payment_allocations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payment_allocations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "payment_allocations_migrator_admin" ON "payment_allocations"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "payment_allocations_tenant_isolation" ON "payment_allocations"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- QUOTATIONS
ALTER TABLE "quotations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "quotations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "quotations_migrator_admin" ON "quotations"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "quotations_tenant_isolation" ON "quotations"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- QUOTATION_LINES
ALTER TABLE "quotation_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "quotation_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "quotation_lines_migrator_admin" ON "quotation_lines"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "quotation_lines_tenant_isolation" ON "quotation_lines"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- SALES_ORDERS
ALTER TABLE "sales_orders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_orders" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sales_orders_migrator_admin" ON "sales_orders"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "sales_orders_tenant_isolation" ON "sales_orders"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- SALES_ORDER_LINES
ALTER TABLE "sales_order_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_order_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sales_order_lines_migrator_admin" ON "sales_order_lines"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "sales_order_lines_tenant_isolation" ON "sales_order_lines"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- SALES_INVOICES
ALTER TABLE "sales_invoices" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_invoices" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sales_invoices_migrator_admin" ON "sales_invoices"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "sales_invoices_tenant_isolation" ON "sales_invoices"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- SALES_INVOICE_LINES
ALTER TABLE "sales_invoice_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "sales_invoice_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "sales_invoice_lines_migrator_admin" ON "sales_invoice_lines"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "sales_invoice_lines_tenant_isolation" ON "sales_invoice_lines"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- CREDIT_NOTES
ALTER TABLE "credit_notes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "credit_notes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "credit_notes_migrator_admin" ON "credit_notes"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "credit_notes_tenant_isolation" ON "credit_notes"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- CREDIT_NOTE_LINES
ALTER TABLE "credit_note_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "credit_note_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "credit_note_lines_migrator_admin" ON "credit_note_lines"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "credit_note_lines_tenant_isolation" ON "credit_note_lines"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
