-- Phase 4.3a: Enforce FORCE ROW LEVEL SECURITY on all Procure-to-Pay tables.

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "purchase_orders",
  "purchase_order_lines",
  "purchase_bills",
  "purchase_bill_lines",
  "debit_notes",
  "debit_note_lines"
TO "quados_app";
--> statement-breakpoint
-- PURCHASE_ORDERS
ALTER TABLE "purchase_orders" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchase_orders" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "purchase_orders_migrator_admin" ON "purchase_orders"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "purchase_orders_tenant_isolation" ON "purchase_orders"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- PURCHASE_ORDER_LINES
ALTER TABLE "purchase_order_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchase_order_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "purchase_order_lines_migrator_admin" ON "purchase_order_lines"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "purchase_order_lines_tenant_isolation" ON "purchase_order_lines"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- PURCHASE_BILLS
ALTER TABLE "purchase_bills" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchase_bills" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "purchase_bills_migrator_admin" ON "purchase_bills"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "purchase_bills_tenant_isolation" ON "purchase_bills"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- PURCHASE_BILL_LINES
ALTER TABLE "purchase_bill_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "purchase_bill_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "purchase_bill_lines_migrator_admin" ON "purchase_bill_lines"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "purchase_bill_lines_tenant_isolation" ON "purchase_bill_lines"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- DEBIT_NOTES
ALTER TABLE "debit_notes" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "debit_notes" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "debit_notes_migrator_admin" ON "debit_notes"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "debit_notes_tenant_isolation" ON "debit_notes"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- DEBIT_NOTE_LINES
ALTER TABLE "debit_note_lines" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "debit_note_lines" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "debit_note_lines_migrator_admin" ON "debit_note_lines"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "debit_note_lines_tenant_isolation" ON "debit_note_lines"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
