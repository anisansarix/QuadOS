import Link from "next/link";
import { redirect } from "next/navigation";

import { StockReportsClient } from "@/app/app/reports/stock/StockReportsClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { Alert } from "@/components/ui/alert";
import { listItems } from "@/modules/masters";
import { listCompanies, listWarehouses } from "@/modules/platform";
import { getStockLedger, getStockSummary } from "@/modules/reports";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function StockReportsPage({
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

  if (!selectedCompany.moduleFlags?.inventory) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Stock Summary &amp; Ledger
          </h1>
          <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
        </div>
        <Alert variant="default">
          Inventory module is disabled for this company. Enable it in{" "}
          <Link href="/app/settings/company" className="underline">
            Company Settings
          </Link>{" "}
          to track stock valuation and movement ledgers.
        </Alert>
      </div>
    );
  }

  const [initialSummary, initialLedger, warehouses, items] = await Promise.all([
    getStockSummary(ctx, { companyId: selectedCompany.id }),
    getStockLedger(ctx, { companyId: selectedCompany.id, limit: 200 }),
    listWarehouses(ctx, selectedCompany.id),
    listItems(ctx, { companyId: selectedCompany.id }),
  ]);

  const trackedGoods = items.filter((i) => i.itemType === "GOODS" && i.trackInventory);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Stock Summary &amp; Ledger
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            AS-2 moving weighted-average valuation and append-only stock movements.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <StockReportsClient
        companyId={selectedCompany.id}
        initialSummary={initialSummary}
        initialLedger={initialLedger}
        warehouses={warehouses}
        trackedGoods={trackedGoods}
      />
    </div>
  );
}
