import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell/AppShell";
import { getIndianFinancialYearLabel } from "@/lib/time";
import { listBranches, listCompanies, listUserOrganizations } from "@/modules/platform";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession();
  if (!session) {
    redirect("/sign-in");
  }

  const organizations = await listUserOrganizations(session.user.id);
  if (organizations.length === 0) {
    redirect("/onboarding");
  }

  const activeOrg = session.activeOrganizationId
    ? organizations.find((o) => o.organizationId === session.activeOrganizationId)
    : undefined;

  if (!activeOrg) {
    redirect("/select-org");
  }

  const ctx = await requireTenantContext({ organizationId: activeOrg.organizationId });
  const [companies, branches] = await Promise.all([listCompanies(ctx), listBranches(ctx)]);
  const defaultBranch = branches.find((b) => b.isDefault) ?? branches[0];
  const hasInventoryModule = companies.some((c) => c.moduleFlags?.inventory === true);
  const canReadMembers = ctx.permissions.includes("member:read");
  const canReadAudit = ctx.permissions.includes("audit:read");
  const canReadParties = ctx.permissions.includes("party:read");
  const canReadItems = ctx.permissions.includes("item:read");
  const canReadAccounting = ctx.permissions.includes("accounting:read");
  const canReadSales = ctx.permissions.includes("sales:read");
  const canReadPurchases = ctx.permissions.includes("purchase:read");
  const canReadReports = ctx.permissions.includes("report:read");
  const canReadCompany = ctx.permissions.includes("company:read");
  const fyLabel = getIndianFinancialYearLabel(new Date());

  return (
    <AppShell
      user={{
        name: ctx.user.name,
        email: ctx.user.email,
        emailVerified: session.user.emailVerified,
      }}
      roleName={ctx.role.name}
      activeOrganizationId={ctx.organizationId}
      organizations={organizations}
      hasInventoryModule={hasInventoryModule}
      canReadMembers={canReadMembers}
      canReadAudit={canReadAudit}
      canReadParties={canReadParties}
      canReadItems={canReadItems}
      canReadAccounting={canReadAccounting}
      canReadSales={canReadSales}
      canReadPurchases={canReadPurchases}
      canReadReports={canReadReports}
      canReadCompany={canReadCompany}
      fyLabel={fyLabel}
      primaryGstin={defaultBranch?.gstin ?? null}
      primaryStateCode={defaultBranch?.stateCode ?? null}
    >
      {children}
    </AppShell>
  );
}
