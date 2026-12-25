import { redirect } from "next/navigation";

import { ItemsClient } from "@/app/app/masters/items/ItemsClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { Alert } from "@/components/ui/alert";
import { listItems, listTaxRates } from "@/modules/masters";
import { listCompanies } from "@/modules/platform";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function ItemsPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("item:read")) {
    return <Alert variant="destructive">You do not have permission to view items.</Alert>;
  }

  const companies = await listCompanies(ctx);
  const { companyId: requestedCompanyId } = await searchParams;
  const selectedCompany =
    companies.find((c) => c.id === requestedCompanyId) ?? companies[0] ?? null;

  if (!selectedCompany) {
    return <Alert variant="warning">Create a company first in Company Settings.</Alert>;
  }

  const [items, taxRates] = await Promise.all([
    listItems(ctx, { companyId: selectedCompany.id }),
    ctx.permissions.includes("accounting:read")
      ? listTaxRates(ctx, { companyId: selectedCompany.id })
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Items &amp; Services
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Unified catalog supporting HSN-tracked Goods and SAC Services with TDS metadata.
          </p>
        </div>
        <CompanySelector
          companies={companies.map((c) => ({ id: c.id, name: c.name }))}
          selectedCompanyId={selectedCompany.id}
        />
      </div>
      <ItemsClient
        companyId={selectedCompany.id}
        inventoryEnabled={Boolean(selectedCompany.moduleFlags?.inventory)}
        initialItems={items}
        taxRates={taxRates.map((t) => ({
          id: t.id,
          code: t.code,
          name: t.name,
          ratePercent: t.ratePercent,
        }))}
        canWrite={ctx.permissions.includes("item:write")}
      />
    </div>
  );
}
