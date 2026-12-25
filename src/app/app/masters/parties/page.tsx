import { redirect } from "next/navigation";

import { PartiesClient } from "@/app/app/masters/parties/PartiesClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { Alert } from "@/components/ui/alert";
import { listParties } from "@/modules/masters";
import { listCompanies } from "@/modules/platform";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function PartiesPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("party:read")) {
    return <Alert variant="destructive">You do not have permission to view parties.</Alert>;
  }

  const companies = await listCompanies(ctx);
  const { companyId: requestedCompanyId } = await searchParams;
  const selectedCompany =
    companies.find((c) => c.id === requestedCompanyId) ?? companies[0] ?? null;

  if (!selectedCompany) {
    return <Alert variant="warning">Create a company first in Company Settings.</Alert>;
  }

  const parties = await listParties(ctx, { companyId: selectedCompany.id });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Parties
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Manage customers, vendors, GSTIN registrations, and default TDS rules.
          </p>
        </div>
        <CompanySelector
          companies={companies.map((c) => ({ id: c.id, name: c.name }))}
          selectedCompanyId={selectedCompany.id}
        />
      </div>
      <PartiesClient
        companyId={selectedCompany.id}
        initialParties={parties}
        canWrite={ctx.permissions.includes("party:write")}
      />
    </div>
  );
}
