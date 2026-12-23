CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"item_type" text NOT NULL,
	"sku" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"hsn_sac_code" text NOT NULL,
	"unit_of_measure" text DEFAULT 'NOS' NOT NULL,
	"track_inventory" boolean DEFAULT false NOT NULL,
	"default_tax_rate_id" uuid,
	"sale_price" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"purchase_price" numeric(18, 4) DEFAULT '0.0000' NOT NULL,
	"default_tds_section" text,
	"default_tds_rate" numeric(5, 2),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "items_org_company_sku_unique" UNIQUE("organization_id","company_id","sku"),
	CONSTRAINT "items_type_check" CHECK ("items"."item_type" IN ('GOODS', 'SERVICE')),
	CONSTRAINT "items_service_no_inventory_check" CHECK ("items"."item_type" = 'GOODS' OR "items"."track_inventory" = false),
	CONSTRAINT "items_non_negative_prices_check" CHECK ("items"."sale_price" >= 0 AND "items"."purchase_price" >= 0),
	CONSTRAINT "items_tds_rate_check" CHECK ("items"."default_tds_rate" IS NULL OR ("items"."default_tds_rate" >= 0 AND "items"."default_tds_rate" <= 100))
);
--> statement-breakpoint
CREATE TABLE "parties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"party_type" text NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"legal_name" text,
	"gstin" text,
	"pan" text,
	"state_code" char(2) NOT NULL,
	"email" text,
	"phone" text,
	"billing_address" jsonb,
	"shipping_address" jsonb,
	"credit_limit" numeric(18, 4),
	"payment_terms_days" smallint DEFAULT 0 NOT NULL,
	"default_tds_section" text,
	"default_tds_rate" numeric(5, 2),
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "parties_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "parties_org_company_code_unique" UNIQUE("organization_id","company_id","code"),
	CONSTRAINT "parties_type_check" CHECK ("parties"."party_type" IN ('CUSTOMER', 'VENDOR', 'BOTH')),
	CONSTRAINT "parties_state_code_check" CHECK ("parties"."state_code" ~ '^[0-9]{2}$'),
	CONSTRAINT "parties_gstin_format_check" CHECK ("parties"."gstin" IS NULL OR "parties"."gstin" ~ '^[0-9A-Z]{15}$'),
	CONSTRAINT "parties_payment_terms_check" CHECK ("parties"."payment_terms_days" >= 0),
	CONSTRAINT "parties_tds_rate_check" CHECK ("parties"."default_tds_rate" IS NULL OR ("parties"."default_tds_rate" >= 0 AND "parties"."default_tds_rate" <= 100))
);
--> statement-breakpoint
CREATE TABLE "system_tax_templates" (
	"code" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"tax_type" text NOT NULL,
	"rate_percent" numeric(6, 3) NOT NULL,
	"cgst_percent" numeric(6, 3) NOT NULL,
	"sgst_percent" numeric(6, 3) NOT NULL,
	"igst_percent" numeric(6, 3) NOT NULL,
	"cess_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tax_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"tax_type" text NOT NULL,
	"rate_percent" numeric(6, 3) NOT NULL,
	"cgst_percent" numeric(6, 3) NOT NULL,
	"sgst_percent" numeric(6, 3) NOT NULL,
	"igst_percent" numeric(6, 3) NOT NULL,
	"cess_percent" numeric(6, 3) DEFAULT '0.000' NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"is_default" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_rates_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "tax_rates_org_company_code_eff_unique" UNIQUE("organization_id","company_id","code","effective_from"),
	CONSTRAINT "tax_rates_type_check" CHECK ("tax_rates"."tax_type" IN ('GST', 'EXEMPT', 'NIL_RATED', 'NON_GST')),
	CONSTRAINT "tax_rates_non_negative_check" CHECK ("tax_rates"."rate_percent" >= 0 AND "tax_rates"."cgst_percent" >= 0 AND "tax_rates"."sgst_percent" >= 0 AND "tax_rates"."igst_percent" >= 0 AND "tax_rates"."cess_percent" >= 0),
	CONSTRAINT "tax_rates_gst_split_check" CHECK ("tax_rates"."tax_type" <> 'GST' OR ("tax_rates"."cgst_percent" + "tax_rates"."sgst_percent" = "tax_rates"."igst_percent" AND "tax_rates"."igst_percent" = "tax_rates"."rate_percent")),
	CONSTRAINT "tax_rates_effective_range_check" CHECK ("tax_rates"."effective_to" IS NULL OR "tax_rates"."effective_to" >= "tax_rates"."effective_from")
);
--> statement-breakpoint
CREATE TABLE "document_sequences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"branch_id" uuid,
	"document_type" text NOT NULL,
	"financial_year" text NOT NULL,
	"prefix" text NOT NULL,
	"next_number" integer DEFAULT 1 NOT NULL,
	"padding" smallint DEFAULT 4 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "doc_sequences_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "doc_sequences_scope_unique" UNIQUE NULLS NOT DISTINCT("organization_id","company_id","branch_id","document_type","financial_year"),
	CONSTRAINT "doc_sequences_next_number_check" CHECK ("document_sequences"."next_number" >= 1),
	CONSTRAINT "doc_sequences_padding_check" CHECK ("document_sequences"."padding" BETWEEN 3 AND 8),
	CONSTRAINT "doc_sequences_doc_type_check" CHECK ("document_sequences"."document_type" IN ('QUOTATION', 'SALES_ORDER', 'SALES_INVOICE', 'CREDIT_NOTE', 'PURCHASE_ORDER', 'PURCHASE_BILL', 'DEBIT_NOTE', 'PAYMENT_RECEIPT', 'PAYMENT_MADE', 'JOURNAL_ENTRY', 'OPENING_BALANCE'))
);
--> statement-breakpoint
CREATE TABLE "gl_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"account_type" text NOT NULL,
	"system_role" text,
	"is_system" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gl_accounts_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "gl_accounts_org_company_code_unique" UNIQUE("organization_id","company_id","code"),
	CONSTRAINT "gl_accounts_type_check" CHECK ("gl_accounts"."account_type" IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'))
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"status" text DEFAULT 'IN_PROGRESS' NOT NULL,
	"response_status" smallint,
	"response_body" jsonb,
	"resource_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "idempotency_keys_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "idempotency_keys_org_op_key_unique" UNIQUE("organization_id","operation","idempotency_key"),
	CONSTRAINT "idempotency_keys_status_check" CHECK ("idempotency_keys"."status" IN ('IN_PROGRESS', 'COMPLETED'))
);
--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_org_tax_rate_fk" FOREIGN KEY ("organization_id","default_tax_rate_id") REFERENCES "public"."tax_rates"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parties" ADD CONSTRAINT "parties_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "parties" ADD CONSTRAINT "parties_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_sequences" ADD CONSTRAINT "document_sequences_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_sequences" ADD CONSTRAINT "doc_sequences_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_sequences" ADD CONSTRAINT "doc_sequences_org_branch_fk" FOREIGN KEY ("organization_id","branch_id") REFERENCES "public"."branches"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gl_accounts" ADD CONSTRAINT "gl_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gl_accounts" ADD CONSTRAINT "gl_accounts_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "items_org_company_type_idx" ON "items" USING btree ("organization_id","company_id","item_type");--> statement-breakpoint
CREATE INDEX "parties_org_company_type_idx" ON "parties" USING btree ("organization_id","company_id","party_type");--> statement-breakpoint
CREATE INDEX "tax_rates_org_company_idx" ON "tax_rates" USING btree ("organization_id","company_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gl_accounts_org_company_system_role_idx" ON "gl_accounts" USING btree ("organization_id","company_id","system_role") WHERE "gl_accounts"."system_role" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "gl_accounts_org_company_type_idx" ON "gl_accounts" USING btree ("organization_id","company_id","account_type");--> statement-breakpoint
CREATE INDEX "idempotency_keys_expires_at_idx" ON "idempotency_keys" USING btree ("expires_at");