import { redirect } from "next/navigation";

import { DebitNotesClient } from "@/app/app/purchases/debit-notes/DebitNotesClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { listParties } from "@/modules/masters";
import { listCompanies } from "@/modules/platform";
import { listDebitNotes, listPurchaseBills } from "@/modules/purchases";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function DebitNotesPage({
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

  const [debitNotes, bills, parties] = await Promise.all([
    listDebitNotes(ctx, { companyId: selectedCompany.id }),
    listPurchaseBills(ctx, { companyId: selectedCompany.id }),
    listParties(ctx, { companyId: selectedCompany.id }),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Debit Notes
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Reverse Purchase Bill balances for price variances or returned goods.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <DebitNotesClient debitNotes={debitNotes} bills={bills} parties={parties} />
    </div>
  );
}
