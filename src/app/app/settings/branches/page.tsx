import { BranchesClient } from "@/app/app/settings/branches/BranchesClient";
import { listBranches, listCompanies } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function BranchesPage() {
  const ctx = await requireTenantContext();
  const [companies, branches] = await Promise.all([listCompanies(ctx), listBranches(ctx)]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
          Branches &amp; GSTINs
        </h1>
        <p className="text-sm text-[var(--q-ink-muted)]">
          Manage state-wise GST registrations and default billing branches.
        </p>
      </div>
      <BranchesClient
        companies={companies.map((c) => ({ id: c.id, name: c.name }))}
        branches={branches}
        canCreate={ctx.permissions.includes("branch:create")}
        canUpdate={ctx.permissions.includes("branch:update")}
      />
    </div>
  );
}
