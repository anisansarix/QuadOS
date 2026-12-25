import { redirect } from "next/navigation";

import { InvoicesClient } from "@/app/app/sales/invoices/InvoicesClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { listItems, listParties, listTaxRates } from "@/modules/masters";
import { listBranches, listCompanies, listWarehouses } from "@/modules/platform";
import { listInvoices } from "@/modules/sales";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string; status?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("sales:read")) redirect("/app");

  const companies = await listCompanies(ctx);
  const { companyId, status } = await searchParams;
  const selectedCompany =
    (companyId ? companies.find((c) => c.id === companyId) : undefined) ?? companies[0];
  if (!selectedCompany) redirect("/app/settings/company");

  const [invoices, branches, warehouses, parties, items, taxRates] = await Promise.all([
    listInvoices(ctx, {
      companyId: selectedCompany.id,
      status: status && ["DRAFT", "POSTED"].includes(status) ? status : undefined,
    }),
    listBranches(ctx, selectedCompany.id),
    listWarehouses(ctx, selectedCompany.id),
    listParties(ctx, { companyId: selectedCompany.id, isActive: true }),
    listItems(ctx, { companyId: selectedCompany.id, isActive: true }),
    listTaxRates(ctx, { companyId: selectedCompany.id }),
  ]);

  const customers = parties.filter((p) => p.partyType === "CUSTOMER" || p.partyType === "BOTH");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            GST Tax Invoices
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Draft, post sequential immutable invoices, download PDFs, and track receipts.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <InvoicesClient
        companyId={selectedCompany.id}
        roundingMode={
          selectedCompany.roundingMode === "exact_paise" ? "exact_paise" : "nearest_rupee"
        }
        initialStatusFilter={status ?? "ALL"}
        invoices={invoices}
        branches={branches}
        warehouses={warehouses}
        customers={customers}
        items={items}
        taxRates={taxRates}
        canWrite={ctx.permissions.includes("sales:write")}
      />
    </div>
  );
}
