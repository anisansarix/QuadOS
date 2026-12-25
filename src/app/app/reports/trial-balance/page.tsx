import { redirect } from "next/navigation";

import { TrialBalanceClient } from "@/app/app/reports/trial-balance/TrialBalanceClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { formatIstDate } from "@/lib/time";
import { listCompanies } from "@/modules/platform";
import { getTrialBalance } from "@/modules/reports";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

function getCurrentIndianFyStart(todayIst: string): string {
  const [y, m] = todayIst.split("-").map(Number);
  const startYear = (m ?? 4) >= 4 ? y! : y! - 1;
  return `${startYear}-04-01`;
}

export default async function TrialBalancePage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string; fromDate?: string; toDate?: string }>;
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

  const today = formatIstDate(new Date());
  const fromDate = params.fromDate ?? getCurrentIndianFyStart(today);
  const toDate = params.toDate ?? today;

  const initialReport = await getTrialBalance(ctx, {
    companyId: selectedCompany.id,
    fromDate,
    toDate,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Trial Balance
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Double-entry closing balances with interactive GL Account Ledger drill-down.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <TrialBalanceClient companyId={selectedCompany.id} initialReport={initialReport} />
    </div>
  );
}
