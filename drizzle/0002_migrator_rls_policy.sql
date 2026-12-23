-- Allow the table-owner role `quados_migrator` (never used for app runtime traffic)
-- to perform migrations, backfills, and test fixture seeding/cleanup under FORCE RLS.
-- Runtime role `quados_app` remains strictly isolated by tenant-scoped policies in 0001.

CREATE POLICY "organizations_migrator_admin" ON "organizations"
  AS PERMISSIVE
  FOR ALL
  TO "quados_migrator"
  USING (true)
  WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "companies_migrator_admin" ON "companies"
  AS PERMISSIVE
  FOR ALL
  TO "quados_migrator"
  USING (true)
  WITH CHECK (true);
