-- Forward-only migration: 0015_hardening_cess_and_constraints.sql
-- 1) Backfill CESS_INPUT (1450) and CESS_OUTPUT (2250) GL accounts for all existing companies
-- 2) Permit Indian GST state code '97' (Other Territory) in branches_state_code_check
-- 3) Ensure at most one default warehouse per (organization_id, company_id)

INSERT INTO "gl_accounts" (
  "organization_id",
  "company_id",
  "code",
  "name",
  "account_type",
  "system_role",
  "is_system",
  "is_active"
)
SELECT
  c."organization_id",
  c."id",
  v."code",
  v."name",
  v."account_type",
  v."system_role",
  true,
  true
FROM "companies" c
CROSS JOIN (
  VALUES
    ('1450', 'Input GST Cess', 'ASSET', 'CESS_INPUT'),
    ('2250', 'Output GST Cess', 'LIABILITY', 'CESS_OUTPUT')
) AS v("code", "name", "account_type", "system_role")
ON CONFLICT DO NOTHING;
--> statement-breakpoint
ALTER TABLE "branches"
  DROP CONSTRAINT IF EXISTS "branches_state_code_check";
--> statement-breakpoint
ALTER TABLE "branches"
  ADD CONSTRAINT "branches_state_code_check"
  CHECK ("state_code" ~ '^[0-3][0-9]$' OR "state_code" = '97');
--> statement-breakpoint
WITH ranked_defaults AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "organization_id", "company_id"
      ORDER BY "created_at" ASC, "id" ASC
    ) AS rn
  FROM "warehouses"
  WHERE "is_default" = true
)
UPDATE "warehouses" w
SET "is_default" = false, "updated_at" = NOW()
FROM ranked_defaults r
WHERE w."id" = r."id" AND r.rn > 1;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "warehouses_default_per_company_idx"
  ON "warehouses" ("organization_id", "company_id")
  WHERE "is_default" = true;
