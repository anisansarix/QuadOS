import { redirect } from "next/navigation";

import { OpeningBalancesClient } from "@/app/app/accounting/opening-balances/OpeningBalancesClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { listOpeningVouchers } from "@/modules/accounting";
import { listGlAccounts, listItems, listParties } from "@/modules/masters";
import { listBranches, listCompanies, listWarehouses } from "@/modules/platform";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function OpeningBalancesPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("accounting:read")) redirect("/app");

  const companies = await listCompanies(ctx);
  const { companyId } = await searchParams;
  const selectedCompany =
    (companyId ? companies.find((c) => c.id === companyId) : undefined) ?? companies[0];
  if (!selectedCompany) redirect("/app/settings/company");

  const [vouchers, glAccounts, parties, items, branches, warehouses] = await Promise.all([
    listOpeningVouchers(ctx, selectedCompany.id),
    listGlAccounts(ctx, { companyId: selectedCompany.id }),
    listParties(ctx, { companyId: selectedCompany.id, isActive: true }),
    listItems(ctx, { companyId: selectedCompany.id, isActive: true }),
    listBranches(ctx, selectedCompany.id),
    listWarehouses(ctx, selectedCompany.id),
  ]);

  const trackedGoods = items.filter((i) => i.itemType === "GOODS" && i.trackInventory);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Opening Balances
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Post manual cutover GL/AR/AP balances and opening stock using the dedicated{" "}
            <span className="font-mono font-medium">OB</span> sequence (never consumes GST invoice
            numbers).
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <OpeningBalancesClient
        companyId={selectedCompany.id}
        hasInventoryModule={selectedCompany.moduleFlags?.inventory === true}
        vouchers={vouchers}
        glAccounts={glAccounts}
        parties={parties}
        trackedGoods={trackedGoods}
        branches={branches}
        warehouses={warehouses}
        canWriteAccounting={ctx.permissions.includes("accounting:write")}
        canWriteInventory={ctx.permissions.includes("inventory:write")}
      />
    </div>
  );
}
