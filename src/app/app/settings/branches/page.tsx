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
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950">
          Branches &amp; GSTINs
        </h1>
        <p className="text-sm text-neutral-600">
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
