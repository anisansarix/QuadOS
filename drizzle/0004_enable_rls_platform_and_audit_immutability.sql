-- Phase 3.1: Enforce FORCE ROW LEVEL SECURITY on platform tables,
-- pre-tenant org-discovery SELECT policies, and append-only audit_logs immutability.

-- Identity tables stay outside tenant FORCE RLS for pre-tenant login/session lookups.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth_users", "auth_sessions", "auth_accounts", "auth_verifications" TO "quados_app";
--> statement-breakpoint
-- Tenant-scoped tables grants.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "branches", "warehouses", "roles", "organization_memberships" TO "quados_app";
--> statement-breakpoint
-- audit_logs is strictly append-only for quados_app.
GRANT SELECT, INSERT ON TABLE "audit_logs" TO "quados_app";
--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE "audit_logs" FROM "quados_app";
--> statement-breakpoint
-- BRANCHES
ALTER TABLE "branches" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "branches" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "branches_migrator_admin" ON "branches"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "branches_tenant_isolation" ON "branches"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- WAREHOUSES
ALTER TABLE "warehouses" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "warehouses" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "warehouses_migrator_admin" ON "warehouses"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "warehouses_tenant_isolation" ON "warehouses"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- ROLES
ALTER TABLE "roles" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "roles" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "roles_migrator_admin" ON "roles"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "roles_tenant_isolation" ON "roles"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- ORGANIZATION_MEMBERSHIPS (SELECT allows pre-tenant discovery by app.current_user_id)
ALTER TABLE "organization_memberships" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "organization_memberships" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "org_memberships_migrator_admin" ON "organization_memberships"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "org_memberships_select" ON "organization_memberships"
  AS PERMISSIVE FOR SELECT TO "quados_app"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR "user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
  );
--> statement-breakpoint
CREATE POLICY "org_memberships_insert" ON "organization_memberships"
  AS PERMISSIVE FOR INSERT TO "quados_app"
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "org_memberships_update" ON "organization_memberships"
  AS PERMISSIVE FOR UPDATE TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "org_memberships_delete" ON "organization_memberships"
  AS PERMISSIVE FOR DELETE TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- ORGANIZATIONS (split policy so active members can discover orgs pre-tenant)
DROP POLICY "organizations_tenant_isolation" ON "organizations";
--> statement-breakpoint
CREATE POLICY "organizations_select" ON "organizations"
  AS PERMISSIVE FOR SELECT TO "quados_app"
  USING (
    "id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR EXISTS (
      SELECT 1 FROM "organization_memberships" m
      WHERE m."organization_id" = "organizations"."id"
        AND m."user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        AND m."status" = 'active'
    )
  );
--> statement-breakpoint
CREATE POLICY "organizations_insert" ON "organizations"
  AS PERMISSIVE FOR INSERT TO "quados_app"
  WITH CHECK ("id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "organizations_update" ON "organizations"
  AS PERMISSIVE FOR UPDATE TO "quados_app"
  USING ("id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "organizations_delete" ON "organizations"
  AS PERMISSIVE FOR DELETE TO "quados_app"
  USING ("id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
-- AUDIT_LOGS (append-only for quados_app: SELECT + INSERT only)
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "audit_logs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "audit_logs_migrator_admin" ON "audit_logs"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY "audit_logs_select" ON "audit_logs"
  AS PERMISSIVE FOR SELECT TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY "audit_logs_insert" ON "audit_logs"
  AS PERMISSIVE FOR INSERT TO "quados_app"
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
