CREATE TABLE "gst_einvoice_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"document_type" text NOT NULL,
	"document_id" uuid NOT NULL,
	"status" text DEFAULT 'NOT_GENERATED' NOT NULL,
	"irn" text,
	"ack_number" text,
	"ack_date" timestamp with time zone,
	"signed_qr_code" text,
	"signed_invoice_jwt" text,
	"irp_provider" text DEFAULT 'MANUAL_NIC_PORTAL' NOT NULL,
	"cancel_reason_code" text,
	"cancel_remarks" text,
	"cancelled_at" timestamp with time zone,
	"last_payload_snapshot" jsonb,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gst_einvoice_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "gst_einvoice_org_company_doc_unique" UNIQUE("organization_id","company_id","document_type","document_id"),
	CONSTRAINT "gst_einvoice_doc_type_check" CHECK ("gst_einvoice_records"."document_type" IN ('SALES_INVOICE', 'CREDIT_NOTE')),
	CONSTRAINT "gst_einvoice_status_check" CHECK ("gst_einvoice_records"."status" IN ('NOT_GENERATED', 'GENERATED', 'CANCELLED', 'FAILED'))
);
--> statement-breakpoint
CREATE TABLE "gst_eway_bills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"document_type" text NOT NULL,
	"document_id" uuid NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"eway_bill_number" text,
	"eway_bill_date" timestamp with time zone,
	"valid_until" timestamp with time zone,
	"supply_type" text DEFAULT 'O' NOT NULL,
	"sub_supply_type" text DEFAULT '1' NOT NULL,
	"transport_mode" text DEFAULT 'ROAD' NOT NULL,
	"distance_km" integer DEFAULT 0 NOT NULL,
	"transporter_id" text,
	"transporter_name" text,
	"transport_doc_number" text,
	"transport_doc_date" date,
	"vehicle_number" text,
	"vehicle_type" text DEFAULT 'REGULAR' NOT NULL,
	"cancel_reason_code" text,
	"cancel_remarks" text,
	"cancelled_at" timestamp with time zone,
	"last_payload_snapshot" jsonb,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gst_eway_bills_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "gst_eway_bills_org_company_doc_unique" UNIQUE("organization_id","company_id","document_type","document_id"),
	CONSTRAINT "gst_eway_bills_doc_type_check" CHECK ("gst_eway_bills"."document_type" IN ('SALES_INVOICE', 'CREDIT_NOTE')),
	CONSTRAINT "gst_eway_bills_status_check" CHECK ("gst_eway_bills"."status" IN ('DRAFT', 'GENERATED', 'CANCELLED')),
	CONSTRAINT "gst_eway_bills_transport_mode_check" CHECK ("gst_eway_bills"."transport_mode" IN ('ROAD', 'RAIL', 'AIR', 'SHIP')),
	CONSTRAINT "gst_eway_bills_distance_check" CHECK ("gst_eway_bills"."distance_km" >= 0 AND "gst_eway_bills"."distance_km" <= 4000),
	CONSTRAINT "gst_eway_bills_vehicle_type_check" CHECK ("gst_eway_bills"."vehicle_type" IN ('REGULAR', 'ODC'))
);
--> statement-breakpoint
ALTER TABLE "gst_einvoice_records" ADD CONSTRAINT "gst_einvoice_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gst_einvoice_records" ADD CONSTRAINT "gst_einvoice_records_created_by_user_id_auth_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gst_einvoice_records" ADD CONSTRAINT "gst_einvoice_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gst_eway_bills" ADD CONSTRAINT "gst_eway_bills_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gst_eway_bills" ADD CONSTRAINT "gst_eway_bills_created_by_user_id_auth_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gst_eway_bills" ADD CONSTRAINT "gst_eway_bills_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gst_einvoice_org_company_irn_unique_idx" ON "gst_einvoice_records" USING btree ("organization_id","company_id","irn") WHERE "gst_einvoice_records"."irn" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "gst_eway_bills_org_company_num_unique_idx" ON "gst_eway_bills" USING btree ("organization_id","company_id","eway_bill_number") WHERE "gst_eway_bills"."eway_bill_number" IS NOT NULL;