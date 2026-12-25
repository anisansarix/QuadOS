ALTER TABLE "companies"
  ADD COLUMN IF NOT EXISTS "books_locked_through" date;
--> statement-breakpoint
ALTER TABLE "companies"
  ADD COLUMN IF NOT EXISTS "max_future_posting_days" smallint DEFAULT 30 NOT NULL;
--> statement-breakpoint
ALTER TABLE "companies" DROP CONSTRAINT IF EXISTS "companies_max_future_posting_days_check";
--> statement-breakpoint
ALTER TABLE "companies"
  ADD CONSTRAINT "companies_max_future_posting_days_check"
  CHECK ("max_future_posting_days" >= 0 AND "max_future_posting_days" <= 365);
--> statement-breakpoint
ALTER TABLE "journal_entries" DROP CONSTRAINT IF EXISTS "journal_entries_source_doc_type_check";
--> statement-breakpoint
ALTER TABLE "journal_entries"
  ADD CONSTRAINT "journal_entries_source_doc_type_check"
  CHECK ("source_doc_type" IN (
    'SALES_INVOICE', 'CREDIT_NOTE', 'PAYMENT_RECEIPT',
    'PURCHASE_BILL', 'DEBIT_NOTE', 'PAYMENT_MADE',
    'OPENING_BALANCE', 'MANUAL', 'CONTRA', 'REVERSAL'
  ));
--> statement-breakpoint
ALTER TABLE "stock_ledger_entries" DROP CONSTRAINT IF EXISTS "stock_ledger_source_doc_type_check";
--> statement-breakpoint
ALTER TABLE "stock_ledger_entries"
  ADD CONSTRAINT "stock_ledger_source_doc_type_check"
  CHECK ("source_doc_type" IN (
    'SALES_INVOICE', 'CREDIT_NOTE', 'PURCHASE_BILL',
    'DEBIT_NOTE', 'OPENING_STOCK', 'ADJUSTMENT', 'REVERSAL'
  ));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "journal_reversals" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "organization_id" uuid NOT NULL,
  "company_id" uuid NOT NULL,
  "reversed_journal_entry_id" uuid NOT NULL,
  "reversing_journal_entry_id" uuid NOT NULL,
  "reversal_date" date NOT NULL,
  "reason" text NOT NULL,
  "reversed_by_user_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "journal_reversals_org_reversed_unique"
    UNIQUE("organization_id", "reversed_journal_entry_id"),
  CONSTRAINT "journal_reversals_org_reversing_unique"
    UNIQUE("organization_id", "reversing_journal_entry_id"),
  CONSTRAINT "journal_reversals_not_self_check"
    CHECK ("reversed_journal_entry_id" <> "reversing_journal_entry_id"),
  CONSTRAINT "journal_reversals_org_fk"
    FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict,
  CONSTRAINT "journal_reversals_org_company_fk"
    FOREIGN KEY ("organization_id", "company_id") REFERENCES "public"."companies"("organization_id", "id") ON DELETE restrict,
  CONSTRAINT "journal_reversals_org_reversed_fk"
    FOREIGN KEY ("organization_id", "reversed_journal_entry_id") REFERENCES "public"."journal_entries"("organization_id", "id") ON DELETE restrict,
  CONSTRAINT "journal_reversals_org_reversing_fk"
    FOREIGN KEY ("organization_id", "reversing_journal_entry_id") REFERENCES "public"."journal_entries"("organization_id", "id") ON DELETE restrict,
  CONSTRAINT "journal_reversals_reversed_by_fk"
    FOREIGN KEY ("reversed_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "journal_reversals_org_company_idx"
  ON "journal_reversals" ("organization_id", "company_id", "reversal_date");
--> statement-breakpoint
ALTER TABLE "journal_reversals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "journal_reversals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP POLICY IF EXISTS "journal_reversals_migrator_admin" ON "journal_reversals";
--> statement-breakpoint
CREATE POLICY "journal_reversals_migrator_admin" ON "journal_reversals"
  AS PERMISSIVE FOR ALL TO "quados_migrator"
  USING (true)
  WITH CHECK (true);
--> statement-breakpoint
DROP POLICY IF EXISTS "journal_reversals_app_select" ON "journal_reversals";
--> statement-breakpoint
CREATE POLICY "journal_reversals_app_select" ON "journal_reversals"
  AS PERMISSIVE FOR SELECT TO "quados_app"
  USING (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );
--> statement-breakpoint
DROP POLICY IF EXISTS "journal_reversals_app_insert" ON "journal_reversals";
--> statement-breakpoint
CREATE POLICY "journal_reversals_app_insert" ON "journal_reversals"
  AS PERMISSIVE FOR INSERT TO "quados_app"
  WITH CHECK (
    "organization_id" = NULLIF(current_setting('app.current_organization_id', true), '')::uuid
  );
--> statement-breakpoint
GRANT SELECT, INSERT ON TABLE "journal_reversals" TO "quados_app";
--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE "journal_reversals" FROM "quados_app";
--> statement-breakpoint
ALTER TABLE "sales_invoices" DROP CONSTRAINT IF EXISTS "sales_invoices_status_check";
--> statement-breakpoint
ALTER TABLE "sales_invoices"
  ADD CONSTRAINT "sales_invoices_status_check"
  CHECK ("status" IN ('DRAFT', 'POSTED', 'VOIDED'));
--> statement-breakpoint
ALTER TABLE "sales_invoices"
  ADD COLUMN IF NOT EXISTS "voided_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "sales_invoices"
  ADD COLUMN IF NOT EXISTS "voided_by_user_id" uuid REFERENCES "public"."auth_users"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "sales_invoices"
  ADD COLUMN IF NOT EXISTS "void_reason" text;
--> statement-breakpoint
ALTER TABLE "sales_invoices"
  ADD COLUMN IF NOT EXISTS "reversal_journal_entry_id" uuid;
--> statement-breakpoint
ALTER TABLE "sales_invoices" DROP CONSTRAINT IF EXISTS "sales_invoices_org_reversal_journal_fk";
--> statement-breakpoint
ALTER TABLE "sales_invoices"
  ADD CONSTRAINT "sales_invoices_org_reversal_journal_fk"
  FOREIGN KEY ("organization_id", "reversal_journal_entry_id")
  REFERENCES "public"."journal_entries"("organization_id", "id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "purchase_bills" DROP CONSTRAINT IF EXISTS "purchase_bills_status_check";
--> statement-breakpoint
ALTER TABLE "purchase_bills"
  ADD CONSTRAINT "purchase_bills_status_check"
  CHECK ("status" IN ('DRAFT', 'POSTED', 'VOIDED'));
--> statement-breakpoint
ALTER TABLE "purchase_bills"
  ADD COLUMN IF NOT EXISTS "voided_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "purchase_bills"
  ADD COLUMN IF NOT EXISTS "voided_by_user_id" uuid REFERENCES "public"."auth_users"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "purchase_bills"
  ADD COLUMN IF NOT EXISTS "void_reason" text;
--> statement-breakpoint
ALTER TABLE "purchase_bills"
  ADD COLUMN IF NOT EXISTS "reversal_journal_entry_id" uuid;
--> statement-breakpoint
ALTER TABLE "purchase_bills" DROP CONSTRAINT IF EXISTS "purchase_bills_org_reversal_journal_fk";
--> statement-breakpoint
ALTER TABLE "purchase_bills"
  ADD CONSTRAINT "purchase_bills_org_reversal_journal_fk"
  FOREIGN KEY ("organization_id", "reversal_journal_entry_id")
  REFERENCES "public"."journal_entries"("organization_id", "id") ON DELETE restrict;
--> statement-breakpoint
ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'POSTED' NOT NULL;
--> statement-breakpoint
ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "allocated_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL;
--> statement-breakpoint
ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "unallocated_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL;
--> statement-breakpoint
ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "voided_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "voided_by_user_id" uuid REFERENCES "public"."auth_users"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "void_reason" text;
--> statement-breakpoint
ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "reversal_journal_entry_id" uuid;
--> statement-breakpoint
UPDATE "payments"
  SET "allocated_amount" = "gross_amount",
      "unallocated_amount" = '0.0000'
  WHERE "allocated_amount" = 0 AND "unallocated_amount" = 0 AND "status" = 'POSTED';
--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_status_check";
--> statement-breakpoint
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_status_check"
  CHECK ("status" IN ('POSTED', 'VOIDED'));
--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_allocation_balance_check";
--> statement-breakpoint
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_allocation_balance_check"
  CHECK (
    "allocated_amount" >= 0
    AND "unallocated_amount" >= 0
    AND (
      ("status" = 'VOIDED' AND "allocated_amount" = 0 AND "unallocated_amount" = 0)
      OR ("status" = 'POSTED' AND "allocated_amount" + "unallocated_amount" = "gross_amount")
    )
  );
--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT IF EXISTS "payments_org_reversal_journal_fk";
--> statement-breakpoint
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_org_reversal_journal_fk"
  FOREIGN KEY ("organization_id", "reversal_journal_entry_id")
  REFERENCES "public"."journal_entries"("organization_id", "id") ON DELETE restrict;
