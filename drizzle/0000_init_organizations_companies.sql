CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"legal_name" text NOT NULL,
	"pan" text,
	"financial_year_start_month" smallint DEFAULT 4 NOT NULL,
	"rounding_mode" text DEFAULT 'nearest_rupee' NOT NULL,
	"module_flags" jsonb DEFAULT '{"inventory":true,"services":true}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "companies_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "companies_fy_start_month_check" CHECK ("companies"."financial_year_start_month" >= 1 AND "companies"."financial_year_start_month" <= 12),
	CONSTRAINT "companies_rounding_mode_check" CHECK ("companies"."rounding_mode" IN ('nearest_rupee', 'exact_paise'))
);
--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "companies_organization_id_idx" ON "companies" USING btree ("organization_id");