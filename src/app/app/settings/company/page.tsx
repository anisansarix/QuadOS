import { CompanySettingsClient } from "@/app/app/settings/company/CompanySettingsClient";
import { listCompanies } from "@/modules/platform";
import { requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function CompanySettingsPage() {
  const ctx = await requireTenantContext();
  const companies = await listCompanies(ctx);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
          Company Settings
        </h1>
        <p className="text-sm text-[var(--q-ink-muted)]">
          Manage legal entities, Indian FY settings, invoice rounding, and active modules.
        </p>
      </div>
      <CompanySettingsClient
        companies={companies}
        canCreate={ctx.permissions.includes("company:create")}
        canUpdate={ctx.permissions.includes("company:update")}
      />
    </div>
  );
}
