import { redirect } from "next/navigation";

import { ProfitAndLossClient } from "@/app/app/reports/profit-and-loss/ProfitAndLossClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { formatIstDate } from "@/lib/time";
import { listCompanies } from "@/modules/platform";
import { getProfitAndLoss } from "@/modules/reports";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

function getCurrentIndianFyStart(todayIst: string): string {
  const [y, m] = todayIst.split("-").map(Number);
  const startYear = (m ?? 4) >= 4 ? y! : y! - 1;
  return `${startYear}-04-01`;
}

export default async function ProfitAndLossPage({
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

  const initialReport = await getProfitAndLoss(ctx, {
    companyId: selectedCompany.id,
    fromDate,
    toDate,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Profit &amp; Loss Statement
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Operating revenue, direct costs, gross profit, and net profit derived from double-entry
            journals.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <ProfitAndLossClient companyId={selectedCompany.id} initialReport={initialReport} />
    </div>
  );
}
