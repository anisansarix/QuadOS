ALTER TABLE "credit_note_lines"
  ADD COLUMN IF NOT EXISTS "sales_invoice_line_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "credit_note_lines"
    ADD CONSTRAINT "credit_note_lines_org_invoice_line_fk"
    FOREIGN KEY ("organization_id", "sales_invoice_line_id")
    REFERENCES "sales_invoice_lines"("organization_id", "id")
    ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "credit_note_lines_org_invoice_line_idx"
  ON "credit_note_lines" ("organization_id", "sales_invoice_line_id");
--> statement-breakpoint
ALTER TABLE "debit_note_lines"
  ADD COLUMN IF NOT EXISTS "purchase_bill_line_id" uuid;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "debit_note_lines"
    ADD CONSTRAINT "debit_note_lines_org_bill_line_fk"
    FOREIGN KEY ("organization_id", "purchase_bill_line_id")
    REFERENCES "purchase_bill_lines"("organization_id", "id")
    ON DELETE RESTRICT;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "debit_note_lines_org_bill_line_idx"
  ON "debit_note_lines" ("organization_id", "purchase_bill_line_id");
--> statement-breakpoint
ALTER TABLE "credit_notes"
  ADD COLUMN IF NOT EXISTS "applied_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
  ADD COLUMN IF NOT EXISTS "available_credit_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
  ADD COLUMN IF NOT EXISTS "supplier_gstin" text,
  ADD COLUMN IF NOT EXISTS "supplier_state_code" char(2),
  ADD COLUMN IF NOT EXISTS "customer_name" text,
  ADD COLUMN IF NOT EXISTS "customer_gstin" text,
  ADD COLUMN IF NOT EXISTS "customer_state_code" char(2);
--> statement-breakpoint
ALTER TABLE "credit_notes" DROP CONSTRAINT IF EXISTS "credit_notes_credit_amounts_check";
--> statement-breakpoint
ALTER TABLE "credit_notes"
  ADD CONSTRAINT "credit_notes_credit_amounts_check"
  CHECK ("applied_amount" >= 0 AND "available_credit_amount" >= 0);
--> statement-breakpoint
UPDATE "credit_notes" AS cn
SET
  "applied_amount" = CASE WHEN cn."status" = 'POSTED' THEN cn."grand_total" ELSE '0.0000' END,
  "available_credit_amount" = '0.0000',
  "customer_name" = COALESCE(cn."customer_name", p."name"),
  "customer_gstin" = COALESCE(cn."customer_gstin", p."gstin"),
  "customer_state_code" = COALESCE(cn."customer_state_code", p."state_code"),
  "supplier_gstin" = COALESCE(cn."supplier_gstin", b."gstin"),
  "supplier_state_code" = COALESCE(cn."supplier_state_code", b."state_code")
FROM "parties" AS p, "branches" AS b
WHERE p."organization_id" = cn."organization_id"
  AND p."id" = cn."customer_id"
  AND b."organization_id" = cn."organization_id"
  AND b."id" = cn."branch_id";
--> statement-breakpoint
ALTER TABLE "debit_notes"
  ADD COLUMN IF NOT EXISTS "applied_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
  ADD COLUMN IF NOT EXISTS "available_credit_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
  ADD COLUMN IF NOT EXISTS "vendor_name" text,
  ADD COLUMN IF NOT EXISTS "vendor_gstin" text,
  ADD COLUMN IF NOT EXISTS "branch_gstin" text,
  ADD COLUMN IF NOT EXISTS "branch_state_code" char(2);
--> statement-breakpoint
ALTER TABLE "debit_notes" DROP CONSTRAINT IF EXISTS "debit_notes_credit_amounts_check";
--> statement-breakpoint
ALTER TABLE "debit_notes"
  ADD CONSTRAINT "debit_notes_credit_amounts_check"
  CHECK ("applied_amount" >= 0 AND "available_credit_amount" >= 0);
--> statement-breakpoint
UPDATE "debit_notes" AS dn
SET
  "applied_amount" = CASE WHEN dn."status" = 'POSTED' THEN dn."grand_total" ELSE '0.0000' END,
  "available_credit_amount" = '0.0000',
  "vendor_name" = COALESCE(dn."vendor_name", p."name"),
  "vendor_gstin" = COALESCE(dn."vendor_gstin", p."gstin"),
  "branch_gstin" = COALESCE(dn."branch_gstin", b."gstin"),
  "branch_state_code" = COALESCE(dn."branch_state_code", b."state_code")
FROM "parties" AS p, "branches" AS b
WHERE p."organization_id" = dn."organization_id"
  AND p."id" = dn."vendor_id"
  AND b."organization_id" = dn."organization_id"
  AND b."id" = dn."branch_id";
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "credit_note_applications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE RESTRICT,
  "company_id" uuid NOT NULL,
  "branch_id" uuid NOT NULL,
  "credit_note_id" uuid NOT NULL,
  "application_type" text NOT NULL,
  "target_sales_invoice_id" uuid,
  "refund_account_id" uuid,
  "payment_mode" text,
  "reference_number" text,
  "application_date" date NOT NULL,
  "amount" numeric(18, 4) NOT NULL,
  "journal_entry_id" uuid,
  "notes" text,
  "created_by_user_id" uuid REFERENCES "auth_users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "cn_applications_org_id_unique" UNIQUE ("organization_id", "id"),
  CONSTRAINT "cn_applications_org_company_fk" FOREIGN KEY ("organization_id", "company_id") REFERENCES "companies"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "cn_applications_org_branch_fk" FOREIGN KEY ("organization_id", "branch_id") REFERENCES "branches"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "cn_applications_org_note_fk" FOREIGN KEY ("organization_id", "credit_note_id") REFERENCES "credit_notes"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "cn_applications_org_invoice_fk" FOREIGN KEY ("organization_id", "target_sales_invoice_id") REFERENCES "sales_invoices"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "cn_applications_org_refund_acct_fk" FOREIGN KEY ("organization_id", "refund_account_id") REFERENCES "gl_accounts"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "cn_applications_org_journal_fk" FOREIGN KEY ("organization_id", "journal_entry_id") REFERENCES "journal_entries"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "cn_applications_type_check" CHECK ("application_type" IN ('INVOICE_OFFSET', 'REFUND')),
  CONSTRAINT "cn_applications_mode_check" CHECK ("payment_mode" IS NULL OR "payment_mode" IN ('BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'CARD', 'OTHER')),
  CONSTRAINT "cn_applications_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "cn_applications_target_exclusivity_check" CHECK (
    ("application_type" = 'INVOICE_OFFSET' AND "target_sales_invoice_id" IS NOT NULL AND "refund_account_id" IS NULL)
    OR ("application_type" = 'REFUND' AND "refund_account_id" IS NOT NULL AND "target_sales_invoice_id" IS NULL)
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cn_applications_org_note_idx"
  ON "credit_note_applications" ("organization_id", "credit_note_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cn_applications_org_invoice_idx"
  ON "credit_note_applications" ("organization_id", "target_sales_invoice_id");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "credit_note_applications" TO "quados_app";
--> statement-breakpoint
ALTER TABLE "credit_note_applications" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "credit_note_applications" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "credit_note_applications_migrator_admin" ON "credit_note_applications";
--> statement-breakpoint
CREATE POLICY "credit_note_applications_migrator_admin" ON "credit_note_applications"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "credit_note_applications_tenant_isolation" ON "credit_note_applications";
--> statement-breakpoint
CREATE POLICY "credit_note_applications_tenant_isolation" ON "credit_note_applications"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "debit_note_applications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL REFERENCES "organizations"("id") ON DELETE RESTRICT,
  "company_id" uuid NOT NULL,
  "branch_id" uuid NOT NULL,
  "debit_note_id" uuid NOT NULL,
  "application_type" text NOT NULL,
  "target_purchase_bill_id" uuid,
  "refund_account_id" uuid,
  "payment_mode" text,
  "reference_number" text,
  "application_date" date NOT NULL,
  "amount" numeric(18, 4) NOT NULL,
  "journal_entry_id" uuid,
  "notes" text,
  "created_by_user_id" uuid REFERENCES "auth_users"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "dn_applications_org_id_unique" UNIQUE ("organization_id", "id"),
  CONSTRAINT "dn_applications_org_company_fk" FOREIGN KEY ("organization_id", "company_id") REFERENCES "companies"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "dn_applications_org_branch_fk" FOREIGN KEY ("organization_id", "branch_id") REFERENCES "branches"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "dn_applications_org_note_fk" FOREIGN KEY ("organization_id", "debit_note_id") REFERENCES "debit_notes"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "dn_applications_org_bill_fk" FOREIGN KEY ("organization_id", "target_purchase_bill_id") REFERENCES "purchase_bills"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "dn_applications_org_refund_acct_fk" FOREIGN KEY ("organization_id", "refund_account_id") REFERENCES "gl_accounts"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "dn_applications_org_journal_fk" FOREIGN KEY ("organization_id", "journal_entry_id") REFERENCES "journal_entries"("organization_id", "id") ON DELETE RESTRICT,
  CONSTRAINT "dn_applications_type_check" CHECK ("application_type" IN ('BILL_OFFSET', 'REFUND')),
  CONSTRAINT "dn_applications_mode_check" CHECK ("payment_mode" IS NULL OR "payment_mode" IN ('BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'CARD', 'OTHER')),
  CONSTRAINT "dn_applications_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "dn_applications_target_exclusivity_check" CHECK (
    ("application_type" = 'BILL_OFFSET' AND "target_purchase_bill_id" IS NOT NULL AND "refund_account_id" IS NULL)
    OR ("application_type" = 'REFUND' AND "refund_account_id" IS NOT NULL AND "target_purchase_bill_id" IS NULL)
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dn_applications_org_note_idx"
  ON "debit_note_applications" ("organization_id", "debit_note_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "dn_applications_org_bill_idx"
  ON "debit_note_applications" ("organization_id", "target_purchase_bill_id");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "debit_note_applications" TO "quados_app";
--> statement-breakpoint
ALTER TABLE "debit_note_applications" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "debit_note_applications" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "debit_note_applications_migrator_admin" ON "debit_note_applications";
--> statement-breakpoint
CREATE POLICY "debit_note_applications_migrator_admin" ON "debit_note_applications"
  AS PERMISSIVE FOR ALL TO "quados_migrator" USING (true) WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "debit_note_applications_tenant_isolation" ON "debit_note_applications";
--> statement-breakpoint
CREATE POLICY "debit_note_applications_tenant_isolation" ON "debit_note_applications"
  AS PERMISSIVE FOR ALL TO "quados_app"
  USING ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid)
  WITH CHECK ("organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
