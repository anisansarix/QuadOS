CREATE TABLE "document_dispatches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"company_id" uuid NOT NULL,
	"document_type" text NOT NULL,
	"document_id" uuid NOT NULL,
	"channel" text DEFAULT 'EMAIL' NOT NULL,
	"recipient_email" text NOT NULL,
	"subject" text NOT NULL,
	"message_body" text,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"job_id" text,
	"storage_provider" text,
	"storage_key" text,
	"email_provider" text,
	"provider_message_id" text,
	"error_message" text,
	"requested_by_user_id" uuid,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_dispatches_organization_id_id_unique" UNIQUE("organization_id","id"),
	CONSTRAINT "document_dispatches_doc_type_check" CHECK ("document_dispatches"."document_type" IN ('SALES_INVOICE', 'CREDIT_NOTE', 'QUOTATION', 'PURCHASE_ORDER')),
	CONSTRAINT "document_dispatches_channel_check" CHECK ("document_dispatches"."channel" IN ('EMAIL')),
	CONSTRAINT "document_dispatches_status_check" CHECK ("document_dispatches"."status" IN ('QUEUED', 'PROCESSING', 'SENT', 'FAILED'))
);
--> statement-breakpoint
ALTER TABLE "document_dispatches" ADD CONSTRAINT "document_dispatches_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_dispatches" ADD CONSTRAINT "document_dispatches_requested_by_user_id_auth_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."auth_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_dispatches" ADD CONSTRAINT "document_dispatches_org_company_fk" FOREIGN KEY ("organization_id","company_id") REFERENCES "public"."companies"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "document_dispatches_org_doc_created_idx" ON "document_dispatches" USING btree ("organization_id","document_type","document_id","created_at");