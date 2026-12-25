import { asc } from "drizzle-orm";

import { glAccounts, systemTaxTemplates, taxRates } from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";

export const STANDARD_INDIAN_GL_ACCOUNTS = [
  { code: "1100", name: "Cash on Hand", accountType: "ASSET", systemRole: "CASH" },
  { code: "1110", name: "Bank Accounts", accountType: "ASSET", systemRole: "BANK" },
  { code: "1200", name: "Accounts Receivable", accountType: "ASSET", systemRole: "AR" },
  { code: "1300", name: "Inventory Asset", accountType: "ASSET", systemRole: "INVENTORY" },
  { code: "1410", name: "Input CGST", accountType: "ASSET", systemRole: "CGST_INPUT" },
  { code: "1420", name: "Input SGST", accountType: "ASSET", systemRole: "SGST_INPUT" },
  { code: "1430", name: "Input IGST", accountType: "ASSET", systemRole: "IGST_INPUT" },
  { code: "1440", name: "TDS Receivable", accountType: "ASSET", systemRole: "TDS_RECEIVABLE" },
  { code: "1450", name: "Input GST Cess", accountType: "ASSET", systemRole: "CESS_INPUT" },
  { code: "2100", name: "Accounts Payable", accountType: "LIABILITY", systemRole: "AP" },
  { code: "2210", name: "Output CGST", accountType: "LIABILITY", systemRole: "CGST_OUTPUT" },
  { code: "2220", name: "Output SGST", accountType: "LIABILITY", systemRole: "SGST_OUTPUT" },
  { code: "2230", name: "Output IGST", accountType: "LIABILITY", systemRole: "IGST_OUTPUT" },
  { code: "2240", name: "TDS Payable", accountType: "LIABILITY", systemRole: "TDS_PAYABLE" },
  { code: "2250", name: "Output GST Cess", accountType: "LIABILITY", systemRole: "CESS_OUTPUT" },
  {
    code: "3100",
    name: "Opening Balance Equity",
    accountType: "EQUITY",
    systemRole: "OPENING_BALANCE_EQUITY",
  },
  { code: "4100", name: "Sales Revenue (Goods)", accountType: "INCOME", systemRole: "SALES" },
  {
    code: "4200",
    name: "Service Revenue",
    accountType: "INCOME",
    systemRole: "SERVICE_REVENUE",
  },
  { code: "5100", name: "Cost of Goods Sold", accountType: "EXPENSE", systemRole: "COGS" },
  {
    code: "5200",
    name: "Purchase Expense",
    accountType: "EXPENSE",
    systemRole: "PURCHASE_EXPENSE",
  },
  {
    code: "5900",
    name: "Rounding Adjustment",
    accountType: "EXPENSE",
    systemRole: "ROUNDING_ADJUSTMENT",
  },
] as const;

/**
 * Idempotently copy global Indian GST templates into tenant-scoped `tax_rates`
 * and seed the 21 core Indian SMB Chart of Accounts rows in `gl_accounts`.
 */
export async function seedCompanyDefaults(
  tx: TenantTransaction,
  params: { organizationId: string; companyId: string },
): Promise<void> {
  const templates = await tx
    .select()
    .from(systemTaxTemplates)
    .orderBy(asc(systemTaxTemplates.sortOrder));

  if (templates.length > 0) {
    await tx
      .insert(taxRates)
      .values(
        templates.map((t) => ({
          organizationId: params.organizationId,
          companyId: params.companyId,
          code: t.code,
          name: t.name,
          taxType: t.taxType,
          ratePercent: t.ratePercent,
          cgstPercent: t.cgstPercent,
          sgstPercent: t.sgstPercent,
          igstPercent: t.igstPercent,
          cessPercent: t.cessPercent,
          effectiveFrom: t.effectiveFrom,
          effectiveTo: t.effectiveTo ?? null,
          isDefault: t.isDefault,
          isActive: true,
        })),
      )
      .onConflictDoNothing();
  }

  await tx
    .insert(glAccounts)
    .values(
      STANDARD_INDIAN_GL_ACCOUNTS.map((acct) => ({
        organizationId: params.organizationId,
        companyId: params.companyId,
        code: acct.code,
        name: acct.name,
        accountType: acct.accountType,
        systemRole: acct.systemRole,
        isPaymentAccount: acct.systemRole === "CASH" || acct.systemRole === "BANK",
        isSystem: true,
        isActive: true,
      })),
    )
    .onConflictDoNothing();
}
