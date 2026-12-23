GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "document_dispatches" TO "quados_app";
--> statement-breakpoint
ALTER TABLE "document_dispatches" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "document_dispatches" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "document_dispatches_tenant_isolation" ON "document_dispatches"
  FOR ALL
  TO "quados_app"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );
--> statement-breakpoint
CREATE POLICY "document_dispatches_migrator_all" ON "document_dispatches"
  FOR ALL
  TO "quados_migrator"
  USING (true)
  WITH CHECK (true);
