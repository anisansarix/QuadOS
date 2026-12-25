import { redirect } from "next/navigation";

import { PdfSettingsClient } from "@/app/app/settings/pdf/PdfSettingsClient";
import { CompanySelector } from "@/components/masters/CompanySelector";
import { getCompanyPdfSettings, listCompanies } from "@/modules/platform";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function PdfSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  const companies = await listCompanies(ctx);
  const { companyId } = await searchParams;
  const selectedCompany =
    (companyId ? companies.find((c) => c.id === companyId) : undefined) ?? companies[0];

  if (!selectedCompany) {
    redirect("/app/settings/company");
  }

  const initialSettings = await getCompanyPdfSettings(ctx, selectedCompany.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--q-font-display)] text-2xl font-semibold tracking-tight text-[var(--q-ink)]">
            Invoice PDF Template
          </h1>
          <p className="text-sm text-[var(--q-ink-muted)]">
            Customize brand color, logo, bank details, UPI QR code, and layout toggles for GST Tax
            Invoice PDFs.
          </p>
        </div>
        <CompanySelector companies={companies} selectedCompanyId={selectedCompany.id} />
      </div>

      <PdfSettingsClient
        companyId={selectedCompany.id}
        companyName={selectedCompany.legalName ?? selectedCompany.name}
        initialSettings={initialSettings}
        canUpdate={ctx.permissions.includes("company:update")}
      />
    </div>
  );
}
