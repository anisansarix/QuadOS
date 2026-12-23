-- Seed read-only global Indian GST templates (copied into each company's tenant-scoped tax_rates)
INSERT INTO "system_tax_templates"
  ("code", "name", "tax_type", "rate_percent", "cgst_percent", "sgst_percent", "igst_percent", "cess_percent", "is_default", "sort_order")
VALUES
  ('GST_0',     'GST 0%',     'GST',       0.000,  0.000,  0.000,  0.000, 0.000, false, 1),
  ('GST_5',     'GST 5%',     'GST',       5.000,  2.500,  2.500,  5.000, 0.000, false, 2),
  ('GST_12',    'GST 12%',    'GST',      12.000,  6.000,  6.000, 12.000, 0.000, false, 3),
  ('GST_18',    'GST 18%',    'GST',      18.000,  9.000,  9.000, 18.000, 0.000, true,  4),
  ('GST_28',    'GST 28%',    'GST',      28.000, 14.000, 14.000, 28.000, 0.000, false, 5),
  ('EXEMPT',    'Exempt',     'EXEMPT',    0.000,  0.000,  0.000,  0.000, 0.000, false, 6),
  ('NIL_RATED', 'Nil Rated',  'NIL_RATED', 0.000,  0.000,  0.000,  0.000, 0.000, false, 7),
  ('NON_GST',   'Non-GST',    'NON_GST',   0.000,  0.000,  0.000,  0.000, 0.000, false, 8)
ON CONFLICT ("code") DO NOTHING;
--> statement-breakpoint
-- Read-only reference table grant
GRANT SELECT ON TABLE "system_tax_templates" TO "quados_app";
--> statement-breakpoint
GRANT ALL ON TABLE "system_tax_templates" TO "quados_migrator";
--> statement-breakpoint
-- Tenant-scoped table grants
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "tax_rates", "parties", "items", "gl_accounts", "document_sequences", "idempotency_keys" TO "quados_app";
--> statement-breakpoint
-- TAX_RATES
ALTER TABLE "tax_rates" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "tax_rates" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tax_rates_migrator_admin" ON "tax_rates"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "tax_rates_tenant_isolation" ON "tax_rates"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- PARTIES
ALTER TABLE "parties" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "parties" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "parties_migrator_admin" ON "parties"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "parties_tenant_isolation" ON "parties"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- ITEMS
ALTER TABLE "items" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "items" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "items_migrator_admin" ON "items"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "items_tenant_isolation" ON "items"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- GL_ACCOUNTS
ALTER TABLE "gl_accounts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "gl_accounts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "gl_accounts_migrator_admin" ON "gl_accounts"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "gl_accounts_tenant_isolation" ON "gl_accounts"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- DOCUMENT_SEQUENCES
ALTER TABLE "document_sequences" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "document_sequences" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "doc_sequences_migrator_admin" ON "document_sequences"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "doc_sequences_tenant_isolation" ON "document_sequences"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- IDEMPOTENCY_KEYS
ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "idempotency_keys" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "idempotency_keys_migrator_admin" ON "idempotency_keys"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "idempotency_keys_tenant_isolation" ON "idempotency_keys"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
