CREATE TABLE "debit_note_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"debit_note_id" uuid NOT NULL,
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
	"return_unit_cost" numeric(18, 4),
	CONSTRAINT "debit_note_lines_organization_id_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "debit_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"purchase_bill_id" uuid NOT NULL,
	"vendor_id" uuid NOT NULL,
	"warehouse_id" uuid,
	"debit_note_number" text,
	"debit_note_date" date NOT NULL,
	"financial_year" text NOT NULL,
	"reason" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"return_stock_items" boolean DEFAULT false NOT NULL,
	"vendor_state_code" char(2) NOT NULL,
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
	CONSTRAINT "debit_notes_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "debit_notes_org_company_number_unique" UNIQUE("organization_id","company_id","debit_note_number"),
	CONSTRAINT "debit_notes_status_check" CHECK ("debit_notes"."status" IN ('DRAFT', 'POSTED'))
);
--> statement-breakpoint
CREATE TABLE "purchase_bill_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"purchase_bill_id" uuid NOT NULL,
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
	"landed_unit_cost" numeric(18, 4),
	CONSTRAINT "purchase_bill_lines_organization_id_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "purchase_bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"warehouse_id" uuid,
	"vendor_id" uuid NOT NULL,
	"purchase_order_id" uuid,
	"bill_number" text,
	"vendor_bill_number" text,
	"vendor_bill_date" date,
	"bill_date" date NOT NULL,
	"due_date" date NOT NULL,
	"financial_year" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"payment_status" text DEFAULT 'UNPAID' NOT NULL,
	"place_of_supply_state_code" char(2) NOT NULL,
	"supply_type" text NOT NULL,
	"rounding_mode" text DEFAULT 'nearest_rupee' NOT NULL,
	"vendor_name" text NOT NULL,
	"vendor_gstin" text,
	"vendor_state_code" char(2) NOT NULL,
	"branch_gstin" text,
	"branch_state_code" char(2) NOT NULL,
	"vendor_billing_address" jsonb,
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
	"tds_section" text,
	"tds_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"net_payable" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"paid_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"debited_amount" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"balance_due" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"journal_entry_id" uuid,
	"posted_at" timestamp with time zone,
	"posted_by_user_id" uuid,
	"notes" text,
	"terms" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_bills_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "purchase_bills_org_company_number_unique" UNIQUE("organization_id","company_id","bill_number"),
	CONSTRAINT "purchase_bills_status_check" CHECK ("purchase_bills"."status" IN ('DRAFT', 'POSTED')),
	CONSTRAINT "purchase_bills_payment_status_check" CHECK ("purchase_bills"."payment_status" IN ('UNPAID', 'PARTIALLY_PAID', 'PAID')),
	CONSTRAINT "purchase_bills_tds_non_negative_check" CHECK ("purchase_bills"."tds_amount" >= 0),
	CONSTRAINT "purchase_bills_balance_check" CHECK ("purchase_bills"."balance_due" >= 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"purchase_order_id" uuid NOT NULL,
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
	CONSTRAINT "purchase_order_lines_organization_id_id_unique" UNIQUE("organization_id","id")
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"warehouse_id" uuid,
	"vendor_id" uuid NOT NULL,
	"order_number" text NOT NULL,
	"order_date" date NOT NULL,
	"expected_delivery_date" date,
	"financial_year" text NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"vendor_state_code" char(2) NOT NULL,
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
	CONSTRAINT "purchase_orders_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "purchase_orders_org_company_number_unique" UNIQUE("organization_id","company_id","order_number"),
	CONSTRAINT "purchase_orders_status_check" CHECK ("purchase_orders"."status" IN ('DRAFT', 'CONFIRMED', 'BILLED', 'CANCELLED'))
);
--> statement-breakpoint
ALTER TABLE "debit_note_lines" ADD CONSTRAINT "debit_note_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_note_lines" ADD CONSTRAINT "debit_note_lines_org_note_fk" FOREIGN KEY ("organization_id","debit_note_id") REFERENCES "public"."debit_notes"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_note_lines" ADD CONSTRAINT "debit_note_lines_org_item_fk" FOREIGN KEY ("organization_id","item_id") REFERENCES "public"."items"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_note_lines" ADD CONSTRAINT "debit_note_lines_org_tax_fk" FOREIGN KEY ("organization_id","tax_rate_id") REFERENCES "public"."tax_rates"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_posted_by_user_id_auth_users_id_fk" FOREIGN KEY ("posted_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_org_bill_fk" FOREIGN KEY ("organization_id","purchase_bill_id") REFERENCES "public"."purchase_bills"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_org_vendor_fk" FOREIGN KEY ("organization_id","vendor_id") REFERENCES "public"."parties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_org_warehouse_fk" FOREIGN KEY ("organization_id","warehouse_id") REFERENCES "public"."warehouses"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "debit_notes" ADD CONSTRAINT "debit_notes_org_journal_fk" FOREIGN KEY ("organization_id","journal_entry_id") REFERENCES "public"."journal_entries"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bill_lines" ADD CONSTRAINT "purchase_bill_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bill_lines" ADD CONSTRAINT "purchase_bill_lines_org_bill_fk" FOREIGN KEY ("organization_id","purchase_bill_id") REFERENCES "public"."purchase_bills"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bill_lines" ADD CONSTRAINT "purchase_bill_lines_org_item_fk" FOREIGN KEY ("organization_id","item_id") REFERENCES "public"."items"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bill_lines" ADD CONSTRAINT "purchase_bill_lines_org_warehouse_fk" FOREIGN KEY ("organization_id","warehouse_id") REFERENCES "public"."warehouses"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bill_lines" ADD CONSTRAINT "purchase_bill_lines_org_tax_fk" FOREIGN KEY ("organization_id","tax_rate_id") REFERENCES "public"."tax_rates"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_posted_by_user_id_auth_users_id_fk" FOREIGN KEY ("posted_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_org_warehouse_fk" FOREIGN KEY ("organization_id","warehouse_id") REFERENCES "public"."warehouses"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_org_vendor_fk" FOREIGN KEY ("organization_id","vendor_id") REFERENCES "public"."parties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_org_po_fk" FOREIGN KEY ("organization_id","purchase_order_id") REFERENCES "public"."purchase_orders"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_bills" ADD CONSTRAINT "purchase_bills_org_journal_fk" FOREIGN KEY ("organization_id","journal_entry_id") REFERENCES "public"."journal_entries"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_org_order_fk" FOREIGN KEY ("organization_id","purchase_order_id") REFERENCES "public"."purchase_orders"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_org_item_fk" FOREIGN KEY ("organization_id","item_id") REFERENCES "public"."items"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_org_tax_fk" FOREIGN KEY ("organization_id","tax_rate_id") REFERENCES "public"."tax_rates"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_org_warehouse_fk" FOREIGN KEY ("organization_id","warehouse_id") REFERENCES "public"."warehouses"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_org_vendor_fk" FOREIGN KEY ("organization_id","vendor_id") REFERENCES "public"."parties"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "debit_notes_org_bill_idx" ON "debit_notes" USING btree ("organization_id","purchase_bill_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_bills_unique_vendor_bill_posted_idx" ON "purchase_bills" USING btree ("organization_id","company_id","vendor_id","vendor_bill_number") WHERE "purchase_bills"."vendor_bill_number" IS NOT NULL AND "purchase_bills"."status" = 'POSTED';--> statement-breakpoint
CREATE INDEX "purchase_bills_org_company_date_idx" ON "purchase_bills" USING btree ("organization_id","company_id","bill_date");--> statement-breakpoint
CREATE INDEX "purchase_orders_org_company_date_idx" ON "purchase_orders" USING btree ("organization_id","company_id","order_date");