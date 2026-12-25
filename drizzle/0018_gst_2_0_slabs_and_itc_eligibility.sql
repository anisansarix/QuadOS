ALTER TABLE "system_tax_templates"
  ADD COLUMN IF NOT EXISTS "effective_from" date DEFAULT '2017-07-01' NOT NULL,
  ADD COLUMN IF NOT EXISTS "effective_to" date;
--> statement-breakpoint
UPDATE "system_tax_templates"
SET "effective_to" = '2025-09-21'
WHERE "code" IN ('GST_12', 'GST_28');
--> statement-breakpoint
INSERT INTO "system_tax_templates"
  ("code", "name", "tax_type", "rate_percent", "cgst_percent", "sgst_percent", "igst_percent", "cess_percent", "effective_from", "effective_to", "is_default", "sort_order")
VALUES
  ('GST_3',  'GST 3%',  'GST', 3.000,  1.500,  1.500,  3.000,  0.000, '2017-07-01', NULL, false, 2),
  ('GST_40', 'GST 40%', 'GST', 40.000, 20.000, 20.000, 40.000, 0.000, '2025-09-22', NULL, false, 6)
ON CONFLICT ("code") DO UPDATE SET
  "name" = EXCLUDED."name",
  "tax_type" = EXCLUDED."tax_type",
  "rate_percent" = EXCLUDED."rate_percent",
  "cgst_percent" = EXCLUDED."cgst_percent",
  "sgst_percent" = EXCLUDED."sgst_percent",
  "igst_percent" = EXCLUDED."igst_percent",
  "cess_percent" = EXCLUDED."cess_percent",
  "effective_from" = EXCLUDED."effective_from",
  "effective_to" = EXCLUDED."effective_to",
  "is_default" = EXCLUDED."is_default",
  "sort_order" = EXCLUDED."sort_order";
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 1  WHERE "code" = 'GST_0';
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 2  WHERE "code" = 'GST_3';
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 3  WHERE "code" = 'GST_5';
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 4  WHERE "code" = 'GST_12';
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 5  WHERE "code" = 'GST_18';
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 6  WHERE "code" = 'GST_28';
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 7  WHERE "code" = 'GST_40';
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 8  WHERE "code" = 'EXEMPT';
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 9  WHERE "code" = 'NIL_RATED';
--> statement-breakpoint
UPDATE "system_tax_templates" SET "sort_order" = 10 WHERE "code" = 'NON_GST';
--> statement-breakpoint
UPDATE "tax_rates"
SET "effective_to" = '2025-09-21'
WHERE "code" IN ('GST_12', 'GST_28')
  AND "effective_from" = '2017-07-01'
  AND "effective_to" IS NULL;
--> statement-breakpoint
INSERT INTO "tax_rates"
  ("organization_id", "company_id", "code", "name", "tax_type", "rate_percent", "cgst_percent", "sgst_percent", "igst_percent", "cess_percent", "effective_from", "effective_to", "is_default", "is_active")
SELECT
  c."organization_id",
  c."id",
  t."code",
  t."name",
  t."tax_type",
  t."rate_percent",
  t."cgst_percent",
  t."sgst_percent",
  t."igst_percent",
  t."cess_percent",
  t."effective_from",
  t."effective_to",
  t."is_default",
  true
FROM "companies" AS c
CROSS JOIN "system_tax_templates" AS t
WHERE t."code" IN ('GST_3', 'GST_40')
ON CONFLICT ("organization_id", "company_id", "code", "effective_from") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "purchase_bill_lines"
  ADD COLUMN IF NOT EXISTS "itc_eligibility" text DEFAULT 'ELIGIBLE' NOT NULL;
--> statement-breakpoint
ALTER TABLE "purchase_bill_lines" DROP CONSTRAINT IF EXISTS "purchase_bill_lines_itc_eligibility_check";
--> statement-breakpoint
ALTER TABLE "purchase_bill_lines"
  ADD CONSTRAINT "purchase_bill_lines_itc_eligibility_check"
  CHECK ("itc_eligibility" IN ('ELIGIBLE', 'INELIGIBLE'));
--> statement-breakpoint
ALTER TABLE "debit_note_lines"
  ADD COLUMN IF NOT EXISTS "itc_eligibility" text DEFAULT 'ELIGIBLE' NOT NULL;
--> statement-breakpoint
ALTER TABLE "debit_note_lines" DROP CONSTRAINT IF EXISTS "debit_note_lines_itc_eligibility_check";
--> statement-breakpoint
ALTER TABLE "debit_note_lines"
  ADD CONSTRAINT "debit_note_lines_itc_eligibility_check"
  CHECK ("itc_eligibility" IN ('ELIGIBLE', 'INELIGIBLE'));
