import { redirect } from "next/navigation";

import { PartyReportsClient } from "@/app/app/reports/parties/PartyReportsClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { formatIstDate } from "@/lib/time";
import { listParties } from "@/modules/masters";
import { listCompanies } from "@/modules/platform";
import { getPartyAgingReport } from "@/modules/reports";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

function getCurrentIndianFyStart(todayIst: string): string {
  const [y, m] = todayIst.split("-").map(Number);
  const startYear = (m ?? 4) >= 4 ? y! : y! - 1;
  return `${startYear}-04-01`;
}

export default async function PartyReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("report:read")) redirect("/app");

  const companies = await listCompanies(ctx);
  const { companyId } = await searchParams;
  const selectedCompany =
    (companyId ? companies.find((c) => c.id === companyId) : undefined) ?? companies[0];
  if (!selectedCompany) redirect("/app/settings/company");

  const today = formatIstDate(new Date());
  const fromDate = getCurrentIndianFyStart(today);

  const [initialAging, parties] = await Promise.all([
    getPartyAgingReport(ctx, {
      companyId: selectedCompany.id,
      direction: "AR",
      asOfDate: today,
    }),
    listParties(ctx, { companyId: selectedCompany.id }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Party Ledger &amp; Aging
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            AR/AP overdue aging buckets and chronological control-account party statements.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <PartyReportsClient
        companyId={selectedCompany.id}
        defaultFromDate={fromDate}
        defaultToDate={today}
        initialAging={initialAging}
        parties={parties}
      />
    </div>
  );
}
