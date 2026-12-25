import { redirect } from "next/navigation";

import { ReceiptsClient } from "@/app/app/sales/receipts/ReceiptsClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { listParties } from "@/modules/masters";
import { listBranches, listCompanies } from "@/modules/platform";
import { listInvoices, listReceipts } from "@/modules/sales";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("sales:read")) redirect("/app");

  const companies = await listCompanies(ctx);
  const { companyId } = await searchParams;
  const selectedCompany =
    (companyId ? companies.find((c) => c.id === companyId) : undefined) ?? companies[0];
  if (!selectedCompany) redirect("/app/settings/company");

  const [receipts, invoices, branches, parties] = await Promise.all([
    listReceipts(ctx, { companyId: selectedCompany.id }),
    listInvoices(ctx, { companyId: selectedCompany.id, status: "POSTED" }),
    listBranches(ctx, selectedCompany.id),
    listParties(ctx, { companyId: selectedCompany.id }),
  ]);

  const openInvoices = invoices.filter((inv) => Number(inv.balanceDue) > 0);
  const customers = parties.filter((p) => p.partyType === "CUSTOMER" || p.partyType === "BOTH");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Payment Receipts
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Record customer payments against posted invoices with optional manual TDS deduction.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <ReceiptsClient
        companyId={selectedCompany.id}
        receipts={receipts}
        openInvoices={openInvoices}
        branches={branches}
        customers={customers}
        canPost={ctx.permissions.includes("sales:post")}
      />
    </div>
  );
}
