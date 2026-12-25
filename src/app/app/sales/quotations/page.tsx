import { redirect } from "next/navigation";

import { QuotationsClient } from "@/app/app/sales/quotations/QuotationsClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { listItems, listParties, listTaxRates } from "@/modules/masters";
import { listBranches, listCompanies } from "@/modules/platform";
import { listQuotations } from "@/modules/sales";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function QuotationsPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("sales:read")) {
    redirect("/app");
  }

  const companies = await listCompanies(ctx);
  const { companyId } = await searchParams;
  const selectedCompany =
    (companyId ? companies.find((c) => c.id === companyId) : undefined) ?? companies[0];
  if (!selectedCompany) redirect("/app/settings/company");

  const [quotations, branches, parties, items, taxRates] = await Promise.all([
    listQuotations(ctx, { companyId: selectedCompany.id }),
    listBranches(ctx, selectedCompany.id),
    listParties(ctx, { companyId: selectedCompany.id, isActive: true }),
    listItems(ctx, { companyId: selectedCompany.id, isActive: true }),
    listTaxRates(ctx, { companyId: selectedCompany.id }),
  ]);

  const customers = parties.filter((p) => p.partyType === "CUSTOMER" || p.partyType === "BOTH");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Quotations
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Create GST-calculated proposals and convert them directly to Sales Orders or Tax
            Invoices.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <QuotationsClient
        companyId={selectedCompany.id}
        roundingMode={
          selectedCompany.roundingMode === "exact_paise" ? "exact_paise" : "nearest_rupee"
        }
        quotations={quotations}
        branches={branches}
        customers={customers}
        items={items}
        taxRates={taxRates}
        canWrite={ctx.permissions.includes("sales:write")}
      />
    </div>
  );
}
