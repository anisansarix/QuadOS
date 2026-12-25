import Link from "next/link";

import { WarehousesClient } from "@/app/app/settings/warehouses/WarehousesClient";
import { Alert } from "@/components/ui/alert";
import { listBranches, listCompanies, listWarehouses } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function WarehousesPage() {
  const ctx = await requireTenantContext();
  const [companies, branches, warehouses] = await Promise.all([
    listCompanies(ctx),
    listBranches(ctx),
    listWarehouses(ctx),
  ]);

  const inventoryEnabled = companies.some((c) => c.moduleFlags?.inventory === true);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
          Warehouses
        </h1>
        <p className="text-sm text-[var(--q-ink-muted)]">
          Manage physical stock locations across your companies and branches.
        </p>
      </div>
      {!inventoryEnabled ? (
        <Alert variant="warning">
          Inventory &amp; Warehouses is currently disabled for all companies. Enable it in{" "}
          <Link href="/app/settings/company" className="font-medium underline">
            Company Settings
          </Link>{" "}
          to manage stock locations.
        </Alert>
      ) : null}
      <WarehousesClient
        companies={companies.map((c) => ({ id: c.id, name: c.name }))}
        branches={branches.map((b) => ({
          id: b.id,
          companyId: b.companyId,
          name: b.name,
          code: b.code,
        }))}
        warehouses={warehouses}
        canCreate={ctx.permissions.includes("warehouse:create") && inventoryEnabled}
      />
    </div>
  );
}
