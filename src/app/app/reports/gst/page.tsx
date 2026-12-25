import { redirect } from "next/navigation";

import { GstReportsClient } from "@/app/app/reports/gst/GstReportsClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { formatIstDate } from "@/lib/time";
import { listCompanies } from "@/modules/platform";
import { getGstPurchaseRegister, getGstSalesRegister } from "@/modules/reports";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

function getCurrentIndianFyStart(todayIst: string): string {
  const [y, m] = todayIst.split("-").map(Number);
  const startYear = (m ?? 4) >= 4 ? y! : y! - 1;
  return `${startYear}-04-01`;
}

export default async function GstReportsPage({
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

  const [initialSales, initialPurchases] = await Promise.all([
    getGstSalesRegister(ctx, { companyId: selectedCompany.id, fromDate, toDate }),
    getGstPurchaseRegister(ctx, { companyId: selectedCompany.id, fromDate, toDate }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            GST &amp; TDS Registers
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            GSTR-1/3B ready sales &amp; purchase registers, HSN/SAC summary, TDS totals, and safe
            CSV downloads.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <GstReportsClient
        companyId={selectedCompany.id}
        initialSales={initialSales}
        initialPurchases={initialPurchases}
      />
    </div>
  );
}
