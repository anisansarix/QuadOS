CREATE TABLE "journal_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid,
	"entry_number" text NOT NULL,
	"entry_date" date NOT NULL,
	"financial_year" text NOT NULL,
	"source_doc_type" text NOT NULL,
	"source_doc_id" uuid,
	"narration" text,
	"total_debit" numeric(18, 4) NOT NULL,
	"total_credit" numeric(18, 4) NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journal_entries_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "journal_entries_org_company_number_unique" UNIQUE("organization_id","company_id","entry_number"),
	CONSTRAINT "journal_entries_balanced_check" CHECK ("journal_entries"."total_debit" = "journal_entries"."total_credit" AND "journal_entries"."total_debit" > 0),
	CONSTRAINT "journal_entries_source_doc_type_check" CHECK ("journal_entries"."source_doc_type" IN ('SALES_INVOICE', 'CREDIT_NOTE', 'PAYMENT_RECEIPT', 'PURCHASE_BILL', 'DEBIT_NOTE', 'PAYMENT_MADE', 'OPENING_BALANCE', 'MANUAL'))
);
--> statement-breakpoint
CREATE TABLE "journal_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"journal_entry_id" uuid NOT NULL,
	"line_number" smallint NOT NULL,
	"gl_account_id" uuid NOT NULL,
	"party_id" uuid,
	"debit" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"credit" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journal_lines_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "journal_lines_debit_credit_check" CHECK ("journal_lines"."debit" >= 0 AND "journal_lines"."credit" >= 0 AND NOT ("journal_lines"."debit" > 0 AND "journal_lines"."credit" > 0) AND ("journal_lines"."debit" > 0 OR "journal_lines"."credit" > 0))
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"target_doc_type" text NOT NULL,
	"target_doc_id" uuid NOT NULL,
	"allocated_amount" numeric(18, 4) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_allocations_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "payment_allocations_unique" UNIQUE("organization_id","payment_id","target_doc_type","target_doc_id"),
	CONSTRAINT "payment_allocations_target_type_check" CHECK ("payment_allocations"."target_doc_type" IN ('SALES_INVOICE', 'PURCHASE_BILL')),
	CONSTRAINT "payment_allocations_amount_check" CHECK ("payment_allocations"."allocated_amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"party_id" uuid NOT NULL,
	"payment_direction" text NOT NULL,
	"payment_number" text NOT NULL,
	"payment_date" date NOT NULL,
	"financial_year" text NOT NULL,
	"payment_mode" text NOT NULL,
	"deposit_account_id" uuid NOT NULL,
	"reference_number" text,
	"net_amount" numeric(18, 4) NOT NULL,
	"tds_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tds_section" text,
	"gross_amount" numeric(18, 4) NOT NULL,
	"notes" text,
	"journal_entry_id" uuid,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "payments_org_company_number_unique" UNIQUE("organization_id","company_id","payment_number"),
	CONSTRAINT "payments_direction_check" CHECK ("payments"."payment_direction" IN ('RECEIPT', 'PAYMENT')),
	CONSTRAINT "payments_mode_check" CHECK ("payments"."payment_mode" IN ('BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'CARD', 'OTHER')),
	CONSTRAINT "payments_amounts_check" CHECK ("payments"."net_amount" >= 0 AND "payments"."tds_amount" >= 0 AND "payments"."gross_amount" > 0 AND "payments"."gross_amount" = "payments"."net_amount" + "payments"."tds_amount")
);
--> statement-breakpoint
CREATE TABLE "stock_balances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"qty_on_hand" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"avg_unit_cost" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"valuation_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_balances_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "stock_balances_scope_unique" UNIQUE("organization_id","company_id","warehouse_id","item_id")
);
--> statement-breakpoint
CREATE TABLE "stock_ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"warehouse_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"movement_date" date NOT NULL,
	"source_doc_type" text NOT NULL,
	"source_doc_id" uuid NOT NULL,
	"source_line_id" uuid,
	"qty_delta" numeric(18, 4) NOT NULL,
	"unit_cost" numeric(18, 4) NOT NULL,
	"value_delta" numeric(18, 4) NOT NULL,
	"running_qty" numeric(18, 4) NOT NULL,
	"running_avg_cost" numeric(18, 4) NOT NULL,
	"running_valuation" numeric(18, 4) NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_ledger_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "stock_ledger_qty_nonzero_check" CHECK ("stock_ledger_entries"."qty_delta" <> 0),
	CONSTRAINT "stock_ledger_unit_cost_check" CHECK ("stock_ledger_entries"."unit_cost" >= 0),
	CONSTRAINT "stock_ledger_source_doc_type_check" CHECK ("stock_ledger_entries"."source_doc_type" IN ('SALES_INVOICE', 'CREDIT_NOTE', 'PURCHASE_BILL', 'DEBIT_NOTE', 'OPENING_STOCK', 'ADJUSTMENT'))
);
--> statement-breakpoint
CREATE TABLE "credit_note_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"credit_note_id" uuid NOT NULL,
	"line_number" smallint NOT NULL,
	"item_id" uuid,
	"item_type" text NOT NULL,
	"track_inventory_snapshot" boolean DEFAULT false NOT NULL,
	"description" text NOT NULL,
	"hsn_sac_code" text NOT NULL,
	"unit_of_measure" text DEFAULT 'NOS' NOT NULL,
	"quantity" numeric(18, 4) NOT NULL,
	"unit_price" numeric(18, 4) NOT NULL,
	"discount_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_rate_id" uuid,
	"tax_type" text NOT NULL,
	"cgst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"sgst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"igst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"cess_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"taxable_amount" numeric(18, 4) NOT NULL,
	"cgst_amount" numeric(18, 4) NOT NULL,
	"sgst_amount" numeric(18, 4) NOT NULL,
	"igst_amount" numeric(18, 4) NOT NULL,
	"cess_amount" numeric(18, 4) NOT NULL,
	"line_total" numeric(18, 4) NOT NULL,
	"restock_unit_cost" numeric(18, 4),
	CONSTRAINT "credit_note_lines_organization_id_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "credit_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"sales_invoice_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"warehouse_id" uuid,
	"credit_note_number" text,
	"credit_note_date" date NOT NULL,
	"financial_year" text NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"restock_items" boolean DEFAULT false NOT NULL,
	"place_of_supply_state_code" char(2) NOT NULL,
	"supply_type" text NOT NULL,
	"rounding_mode" text DEFAULT 'nearest_rupee' NOT NULL,
	"subtotal" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_discount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_taxable" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_cgst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_sgst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_igst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_cess" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_tax" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"round_off" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"grand_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"hsn_summary" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"journal_entry_id" uuid,
	"posted_at" timestamp with time zone,
	"posted_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_notes_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "credit_notes_org_company_number_unique" UNIQUE("organization_id","company_id","credit_note_number"),
	CONSTRAINT "credit_notes_status_check" CHECK ("credit_notes"."status" IN ('DRAFT', 'POSTED'))
);
--> statement-breakpoint
CREATE TABLE "quotation_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"quotation_id" uuid NOT NULL,
	"line_number" smallint NOT NULL,
	"item_id" uuid,
	"item_type" text NOT NULL,
	"description" text NOT NULL,
	"hsn_sac_code" text NOT NULL,
	"unit_of_measure" text DEFAULT 'NOS' NOT NULL,
	"quantity" numeric(18, 4) NOT NULL,
	"unit_price" numeric(18, 4) NOT NULL,
	"discount_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_rate_id" uuid,
	"tax_type" text NOT NULL,
	"cgst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"sgst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"igst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"cess_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"taxable_amount" numeric(18, 4) NOT NULL,
	"cgst_amount" numeric(18, 4) NOT NULL,
	"sgst_amount" numeric(18, 4) NOT NULL,
	"igst_amount" numeric(18, 4) NOT NULL,
	"cess_amount" numeric(18, 4) NOT NULL,
	"line_total" numeric(18, 4) NOT NULL,
	CONSTRAINT "quotation_lines_organization_id_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "quotations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"quotation_number" text NOT NULL,
	"quotation_date" date NOT NULL,
	"valid_until" date,
	"financial_year" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"place_of_supply_state_code" char(2) NOT NULL,
	"supply_type" text NOT NULL,
	"rounding_mode" text DEFAULT 'nearest_rupee' NOT NULL,
	"subtotal" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_discount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_taxable" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_cgst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_sgst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_igst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_cess" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_tax" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"round_off" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"grand_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"notes" text,
	"terms" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "quotations_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "quotations_org_company_number_unique" UNIQUE("organization_id","company_id","quotation_number"),
	CONSTRAINT "quotations_status_check" CHECK ("quotations"."status" IN ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED'))
);
--> statement-breakpoint
CREATE TABLE "sales_invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"sales_invoice_id" uuid NOT NULL,
	"line_number" smallint NOT NULL,
	"item_id" uuid,
	"item_type" text NOT NULL,
	"track_inventory_snapshot" boolean DEFAULT false NOT NULL,
	"warehouse_id" uuid,
	"description" text NOT NULL,
	"hsn_sac_code" text NOT NULL,
	"unit_of_measure" text DEFAULT 'NOS' NOT NULL,
	"quantity" numeric(18, 4) NOT NULL,
	"unit_price" numeric(18, 4) NOT NULL,
	"discount_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_rate_id" uuid,
	"tax_type" text NOT NULL,
	"cgst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"sgst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"igst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"cess_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"taxable_amount" numeric(18, 4) NOT NULL,
	"cgst_amount" numeric(18, 4) NOT NULL,
	"sgst_amount" numeric(18, 4) NOT NULL,
	"igst_amount" numeric(18, 4) NOT NULL,
	"cess_amount" numeric(18, 4) NOT NULL,
	"line_total" numeric(18, 4) NOT NULL,
	"cogs_unit_cost" numeric(18, 4),
	CONSTRAINT "sales_invoice_lines_organization_id_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "sales_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"warehouse_id" uuid,
	"customer_id" uuid NOT NULL,
	"quotation_id" uuid,
	"sales_order_id" uuid,
	"invoice_number" text,
	"invoice_date" date NOT NULL,
	"due_date" date NOT NULL,
	"financial_year" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"payment_status" text DEFAULT 'UNPAID' NOT NULL,
	"place_of_supply_state_code" char(2) NOT NULL,
	"supply_type" text NOT NULL,
	"rounding_mode" text DEFAULT 'nearest_rupee' NOT NULL,
	"supplier_gstin" text,
	"supplier_state_code" char(2),
	"customer_name" text NOT NULL,
	"customer_gstin" text,
	"customer_state_code" char(2),
	"billing_address" jsonb,
	"shipping_address" jsonb,
	"subtotal" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_discount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_taxable" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_cgst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_sgst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_igst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_cess" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_tax" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"round_off" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"grand_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"hsn_summary" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"paid_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"credited_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"balance_due" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"journal_entry_id" uuid,
	"posted_at" timestamp with time zone,
	"posted_by_user_id" uuid,
	"notes" text,
	"terms" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_invoices_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "sales_invoices_org_company_number_unique" UNIQUE("organization_id","company_id","invoice_number"),
	CONSTRAINT "sales_invoices_status_check" CHECK ("sales_invoices"."status" IN ('DRAFT', 'POSTED')),
	CONSTRAINT "sales_invoices_payment_status_check" CHECK ("sales_invoices"."payment_status" IN ('UNPAID', 'PARTIALLY_PAID', 'PAID')),
	CONSTRAINT "sales_invoices_balance_check" CHECK ("sales_invoices"."balance_due" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sales_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"sales_order_id" uuid NOT NULL,
	"line_number" smallint NOT NULL,
	"item_id" uuid,
	"item_type" text NOT NULL,
	"description" text NOT NULL,
	"hsn_sac_code" text NOT NULL,
	"unit_of_measure" text DEFAULT 'NOS' NOT NULL,
	"quantity" numeric(18, 4) NOT NULL,
	"unit_price" numeric(18, 4) NOT NULL,
	"discount_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"tax_rate_id" uuid,
	"tax_type" text NOT NULL,
	"cgst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"sgst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"igst_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"cess_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"taxable_amount" numeric(18, 4) NOT NULL,
	"cgst_amount" numeric(18, 4) NOT NULL,
	"sgst_amount" numeric(18, 4) NOT NULL,
	"igst_amount" numeric(18, 4) NOT NULL,
	"cess_amount" numeric(18, 4) NOT NULL,
	"line_total" numeric(18, 4) NOT NULL,
	CONSTRAINT "sales_order_lines_organization_id_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "sales_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"quotation_id" uuid,
	"order_number" text NOT NULL,
	"order_date" date NOT NULL,
	"expected_delivery_date" date,
	"financial_year" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"place_of_supply_state_code" char(2) NOT NULL,
	"supply_type" text NOT NULL,
	"rounding_mode" text DEFAULT 'nearest_rupee' NOT NULL,
	"subtotal" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_discount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_taxable" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_cgst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_sgst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_igst" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_cess" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"total_tax" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"round_off" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"grand_total" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"notes" text,
	"terms" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_orders_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "sales_orders_org_company_number_unique" UNIQUE("organization_id","company_id","order_number"),
	CONSTRAINT "sales_orders_status_check" CHECK ("sales_orders"."status" IN ('DRAFT', 'CONFIRMED', 'INVOICED', 'CANCELLED'))
);
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "pdf_settings" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_created_by_user_id_auth_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_org_entry_fk" FOREIGN KEY ("organization_id","journal_entry_id") REFERENCES "public"."journal_entries"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_org_account_fk" FOREIGN KEY ("organization_id","gl_account_id") REFERENCES "public"."gl_accounts"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_org_party_fk" FOREIGN KEY ("organization_id","party_id") REFERENCES "public"."parties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_org_payment_fk" FOREIGN KEY ("organization_id","payment_id") REFERENCES "public"."payments"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_created_by_user_id_auth_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_org_party_fk" FOREIGN KEY ("organization_id","party_id") REFERENCES "public"."parties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_org_deposit_account_fk" FOREIGN KEY ("organization_id","deposit_account_id") REFERENCES "public"."gl_accounts"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_org_journal_fk" FOREIGN KEY ("organization_id","journal_entry_id") REFERENCES "public"."journal_entries"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_org_warehouse_fk" FOREIGN KEY ("organization_id","warehouse_id") REFERENCES "public"."warehouses"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_balances" ADD CONSTRAINT "stock_balances_org_item_fk" FOREIGN KEY ("organization_id","item_id") REFERENCES "public"."items"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_entries" ADD CONSTRAINT "stock_ledger_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_entries" ADD CONSTRAINT "stock_ledger_entries_created_by_user_id_auth_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_entries" ADD CONSTRAINT "stock_ledger_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_entries" ADD CONSTRAINT "stock_ledger_org_warehouse_fk" FOREIGN KEY ("organization_id","warehouse_id") REFERENCES "public"."warehouses"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_ledger_entries" ADD CONSTRAINT "stock_ledger_org_item_fk" FOREIGN KEY ("organization_id","item_id") REFERENCES "public"."items"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_note_lines" ADD CONSTRAINT "credit_note_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_note_lines" ADD CONSTRAINT "credit_note_lines_org_note_fk" FOREIGN KEY ("organization_id","credit_note_id") REFERENCES "public"."credit_notes"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_note_lines" ADD CONSTRAINT "credit_note_lines_org_item_fk" FOREIGN KEY ("organization_id","item_id") REFERENCES "public"."items"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_note_lines" ADD CONSTRAINT "credit_note_lines_org_tax_fk" FOREIGN KEY ("organization_id","tax_rate_id") REFERENCES "public"."tax_rates"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_posted_by_user_id_auth_users_id_fk" FOREIGN KEY ("posted_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_org_invoice_fk" FOREIGN KEY ("organization_id","sales_invoice_id") REFERENCES "public"."sales_invoices"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_org_customer_fk" FOREIGN KEY ("organization_id","customer_id") REFERENCES "public"."parties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_org_warehouse_fk" FOREIGN KEY ("organization_id","warehouse_id") REFERENCES "public"."warehouses"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_notes" ADD CONSTRAINT "credit_notes_org_journal_fk" FOREIGN KEY ("organization_id","journal_entry_id") REFERENCES "public"."journal_entries"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_org_quote_fk" FOREIGN KEY ("organization_id","quotation_id") REFERENCES "public"."quotations"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_org_item_fk" FOREIGN KEY ("organization_id","item_id") REFERENCES "public"."items"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_org_tax_fk" FOREIGN KEY ("organization_id","tax_rate_id") REFERENCES "public"."tax_rates"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_org_customer_fk" FOREIGN KEY ("organization_id","customer_id") REFERENCES "public"."parties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_org_invoice_fk" FOREIGN KEY ("organization_id","sales_invoice_id") REFERENCES "public"."sales_invoices"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_org_item_fk" FOREIGN KEY ("organization_id","item_id") REFERENCES "public"."items"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_org_warehouse_fk" FOREIGN KEY ("organization_id","warehouse_id") REFERENCES "public"."warehouses"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoice_lines" ADD CONSTRAINT "sales_invoice_lines_org_tax_fk" FOREIGN KEY ("organization_id","tax_rate_id") REFERENCES "public"."tax_rates"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_posted_by_user_id_auth_users_id_fk" FOREIGN KEY ("posted_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_org_warehouse_fk" FOREIGN KEY ("organization_id","warehouse_id") REFERENCES "public"."warehouses"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_org_customer_fk" FOREIGN KEY ("organization_id","customer_id") REFERENCES "public"."parties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_org_quotation_fk" FOREIGN KEY ("organization_id","quotation_id") REFERENCES "public"."quotations"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_org_order_fk" FOREIGN KEY ("organization_id","sales_order_id") REFERENCES "public"."sales_orders"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_org_journal_fk" FOREIGN KEY ("organization_id","journal_entry_id") REFERENCES "public"."journal_entries"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_org_order_fk" FOREIGN KEY ("organization_id","sales_order_id") REFERENCES "public"."sales_orders"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_org_item_fk" FOREIGN KEY ("organization_id","item_id") REFERENCES "public"."items"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_org_tax_fk" FOREIGN KEY ("organization_id","tax_rate_id") REFERENCES "public"."tax_rates"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_org_customer_fk" FOREIGN KEY ("organization_id","customer_id") REFERENCES "public"."parties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_org_quotation_fk" FOREIGN KEY ("organization_id","quotation_id") REFERENCES "public"."quotations"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "journal_entries_org_company_date_idx" ON "journal_entries" USING btree ("organization_id","company_id","entry_date");--> statement-breakpoint
CREATE INDEX "journal_lines_org_entry_idx" ON "journal_lines" USING btree ("organization_id","journal_entry_id");--> statement-breakpoint
CREATE INDEX "journal_lines_org_account_idx" ON "journal_lines" USING btree ("organization_id","gl_account_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_target_idx" ON "payment_allocations" USING btree ("organization_id","target_doc_type","target_doc_id");--> statement-breakpoint
CREATE INDEX "payments_org_company_date_idx" ON "payments" USING btree ("organization_id","company_id","payment_date");--> statement-breakpoint
CREATE INDEX "stock_ledger_lookup_idx" ON "stock_ledger_entries" USING btree ("organization_id","warehouse_id","item_id","created_at");--> statement-breakpoint
CREATE INDEX "credit_notes_org_invoice_idx" ON "credit_notes" USING btree ("organization_id","sales_invoice_id");--> statement-breakpoint
CREATE INDEX "quotations_org_company_date_idx" ON "quotations" USING btree ("organization_id","company_id","quotation_date");--> statement-breakpoint
CREATE INDEX "sales_invoices_org_company_date_idx" ON "sales_invoices" USING btree ("organization_id","company_id","invoice_date");--> statement-breakpoint
CREATE INDEX "sales_orders_org_company_date_idx" ON "sales_orders" USING btree ("organization_id","company_id","order_date");