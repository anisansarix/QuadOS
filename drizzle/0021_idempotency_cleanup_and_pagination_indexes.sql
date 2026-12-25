CREATE OR REPLACE FUNCTION public.prune_expired_idempotency_keys()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  deleted_count integer;
BEGIN
  DELETE FROM public.idempotency_keys
  WHERE expires_at <= NOW();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.prune_expired_idempotency_keys() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.prune_expired_idempotency_keys() TO "quados_app";
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "parties_org_company_name_id_idx"
  ON "parties" ("organization_id", "company_id", "name", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "items_org_company_name_id_idx"
  ON "items" ("organization_id", "company_id", "name", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sales_invoices_org_company_date_id_idx"
  ON "sales_invoices" ("organization_id", "company_id", "invoice_date" DESC, "created_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "purchase_bills_org_company_date_id_idx"
  ON "purchase_bills" ("organization_id", "company_id", "bill_date" DESC, "created_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payments_org_company_date_id_idx"
  ON "payments" ("organization_id", "company_id", "payment_date" DESC, "created_at" DESC, "id" DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "journal_entries_org_company_date_id_idx"
  ON "journal_entries" ("organization_id", "company_id", "entry_date" DESC, "created_at" DESC, "id" DESC);
