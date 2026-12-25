ALTER TABLE "auth_users"
  ADD COLUMN IF NOT EXISTS "two_factor_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "auth_two_factors" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "secret" text NOT NULL,
  "backup_codes" text NOT NULL,
  "user_id" uuid NOT NULL,
  "verified" boolean DEFAULT true NOT NULL,
  "failed_verification_count" integer DEFAULT 0 NOT NULL,
  "locked_until" timestamp with time zone,
  CONSTRAINT "auth_two_factors_user_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "public"."auth_users"("id") ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auth_two_factors_user_id_idx"
  ON "auth_two_factors" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auth_two_factors_secret_idx"
  ON "auth_two_factors" USING btree ("secret");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "auth_two_factors" TO "quados_app";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "organization_invitations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL,
  "email" text NOT NULL,
  "role_id" uuid NOT NULL,
  "token_hash" text NOT NULL,
  "status" text DEFAULT 'PENDING' NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "invited_by_user_id" uuid,
  "accepted_by_user_id" uuid,
  "accepted_at" timestamp with time zone,
  "revoked_by_user_id" uuid,
  "revoked_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "organization_invitations_token_hash_unique" UNIQUE("token_hash"),
  CONSTRAINT "organization_invitations_org_fk"
    FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict,
  CONSTRAINT "organization_invitations_org_role_fk"
    FOREIGN KEY ("organization_id", "role_id") REFERENCES "public"."roles"("organization_id", "id") ON DELETE restrict,
  CONSTRAINT "organization_invitations_invited_by_fk"
    FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null,
  CONSTRAINT "organization_invitations_accepted_by_fk"
    FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null,
  CONSTRAINT "organization_invitations_revoked_by_fk"
    FOREIGN KEY ("revoked_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null,
  CONSTRAINT "organization_invitations_status_check"
    CHECK ("status" IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "org_invitations_pending_email_unique_idx"
  ON "organization_invitations" ("organization_id", lower("email"))
  WHERE "status" = 'PENDING';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "org_invitations_org_status_created_idx"
  ON "organization_invitations" ("organization_id", "status", "created_at");
--> statement-breakpoint
ALTER TABLE "organization_invitations" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "organization_invitations" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "organization_invitations_migrator_admin" ON "organization_invitations";
--> statement-breakpoint
CREATE POLICY "organization_invitations_migrator_admin" ON "organization_invitations"
  AS PERMISSIVE FOR ALL TO "quados_migrator"
  USING (true)
  WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "organization_invitations_app_select" ON "organization_invitations";
--> statement-breakpoint
CREATE POLICY "organization_invitations_app_select" ON "organization_invitations"
  AS PERMISSIVE FOR SELECT TO "quados_app"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
    OR "token_hash" = NULLIF(current_setting('app.current_invitation_token_hash', true), '')
  );
--> statement-breakpoint
DROP POLICY IF EXISTS "organization_invitations_app_insert" ON "organization_invitations";
--> statement-breakpoint
CREATE POLICY "organization_invitations_app_insert" ON "organization_invitations"
  AS PERMISSIVE FOR INSERT TO "quados_app"
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );
--> statement-breakpoint
DROP POLICY IF EXISTS "organization_invitations_app_update" ON "organization_invitations";
--> statement-breakpoint
CREATE POLICY "organization_invitations_app_update" ON "organization_invitations"
  AS PERMISSIVE FOR UPDATE TO "quados_app"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  )
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );
--> statement-breakpoint
DROP POLICY IF EXISTS "organization_invitations_app_delete" ON "organization_invitations";
--> statement-breakpoint
CREATE POLICY "organization_invitations_app_delete" ON "organization_invitations"
  AS PERMISSIVE FOR DELETE TO "quados_app"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "organization_invitations" TO "quados_app";
