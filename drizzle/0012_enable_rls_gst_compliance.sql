-- Phase 5.2: Enforce FORCE ROW LEVEL SECURITY on GST E-Invoice and E-Way Bill tables.

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  "gst_einvoice_records",
  "gst_eway_bills"
TO "quados_app";
--> statement-breakpoint
-- GST_EINVOICE_RECORDS
ALTER TABLE "gst_einvoice_records" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "gst_einvoice_records" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "gst_einvoice_records_migrator_admin" ON "gst_einvoice_records"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "gst_einvoice_records_tenant_isolation" ON "gst_einvoice_records"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- GST_EWAY_BILLS
ALTER TABLE "gst_eway_bills" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "gst_eway_bills" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "gst_eway_bills_migrator_admin" ON "gst_eway_bills"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "gst_eway_bills_tenant_isolation" ON "gst_eway_bills"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
