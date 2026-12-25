ALTER TABLE "gl_accounts"
  ADD COLUMN IF NOT EXISTS "is_payment_account" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "gl_accounts"
  SET "is_payment_account" = true
  WHERE "system_role" IN ('CASH', 'BANK');
--> statement-breakpoint
ALTER TABLE "gl_accounts" DROP CONSTRAINT IF EXISTS "gl_accounts_payment_asset_check";
--> statement-breakpoint
ALTER TABLE "gl_accounts"
  ADD CONSTRAINT "gl_accounts_payment_asset_check"
  CHECK (NOT "is_payment_account" OR "account_type" = 'ASSET');
