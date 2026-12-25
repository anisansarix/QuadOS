import { redirect } from "next/navigation";

import { BalanceSheetClient } from "@/app/app/reports/balance-sheet/BalanceSheetClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { formatIstDate } from "@/lib/time";
import { listCompanies } from "@/modules/platform";
import { getBalanceSheet } from "@/modules/reports";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function BalanceSheetPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string; asOfDate?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("report:read")) redirect("/app");

  const companies = await listCompanies(ctx);
  const params = await searchParams;
  const selectedCompany =
    (params.companyId ? companies.find((c) => c.id === params.companyId) : undefined) ??
    companies[0];
  if (!selectedCompany) redirect("/app/settings/company");

  const asOfDate = params.asOfDate ?? formatIstDate(new Date());
  const initialReport = await getBalanceSheet(ctx, {
    companyId: selectedCompany.id,
    asOfDate,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Balance Sheet
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Assets, Liabilities, and Equity with Indian FY separation of Prior Periods Earnings vs.
            Current FY Net Profit.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <BalanceSheetClient companyId={selectedCompany.id} initialReport={initialReport} />
    </div>
  );
}
