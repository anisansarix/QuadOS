import { redirect } from "next/navigation";

import { PaymentsMadeClient } from "@/app/app/purchases/payments/PaymentsMadeClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { listParties } from "@/modules/masters";
import { listBranches, listCompanies } from "@/modules/platform";
import { listPaymentsMade, listPurchaseBills } from "@/modules/purchases";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function PaymentsMadePage({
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

  const [payments, bills, branches, parties] = await Promise.all([
    listPaymentsMade(ctx, { companyId: selectedCompany.id }),
    listPurchaseBills(ctx, { companyId: selectedCompany.id, status: "POSTED" }),
    listBranches(ctx, selectedCompany.id),
    listParties(ctx, { companyId: selectedCompany.id }),
  ]);

  const openBills = bills.filter((b) => Number(b.balanceDue) > 0);
  const vendors = parties.filter((p) => p.partyType === "VENDOR" || p.partyType === "BOTH");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Payments Made
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Settle vendor purchase bills with optional payment-time TDS and double-deduction
            protection.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <PaymentsMadeClient
        companyId={selectedCompany.id}
        payments={payments}
        openBills={openBills}
        branches={branches}
        vendors={vendors}
        canPost={ctx.permissions.includes("purchase:post")}
      />
    </div>
  );
}
