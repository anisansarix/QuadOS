import { redirect } from "next/navigation";

import { PurchaseOrdersClient } from "@/app/app/purchases/orders/PurchaseOrdersClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { listItems, listParties, listTaxRates } from "@/modules/masters";
import { listBranches, listCompanies, listWarehouses } from "@/modules/platform";
import { listPurchaseOrders } from "@/modules/purchases";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function PurchaseOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("purchase:read")) redirect("/app");

  const companies = await listCompanies(ctx);
  const { companyId } = await searchParams;
  const selectedCompany =
    (companyId ? companies.find((c) => c.id === companyId) : undefined) ?? companies[0];
  if (!selectedCompany) redirect("/app/settings/company");

  const [orders, branches, warehouses, parties, items, taxRates] = await Promise.all([
    listPurchaseOrders(ctx, { companyId: selectedCompany.id }),
    listBranches(ctx, selectedCompany.id),
    listWarehouses(ctx, selectedCompany.id),
    listParties(ctx, { companyId: selectedCompany.id, isActive: true }),
    listItems(ctx, { companyId: selectedCompany.id, isActive: true }),
    listTaxRates(ctx, { companyId: selectedCompany.id }),
  ]);

  const vendors = parties.filter((p) => p.partyType === "VENDOR" || p.partyType === "BOTH");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Purchase Orders
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Issue vendor purchase orders with live Input GST previews and convert them to Purchase
            Bills.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <PurchaseOrdersClient
        companyId={selectedCompany.id}
        roundingMode={
          selectedCompany.roundingMode === "exact_paise" ? "exact_paise" : "nearest_rupee"
        }
        orders={orders}
        branches={branches}
        warehouses={warehouses}
        vendors={vendors}
        items={items}
        taxRates={taxRates}
        canWrite={ctx.permissions.includes("purchase:write")}
      />
    </div>
  );
}
