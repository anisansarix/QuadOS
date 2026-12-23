import { notFound, redirect } from "next/navigation";

import { QuotationDetailClient } from "@/app/app/sales/quotations/[quotationId]/QuotationDetailClient";
import { listParties } from "@/modules/masters";
import { listBranches, listWarehouses } from "@/modules/platform";
import { getQuotationById } from "@/modules/sales";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function QuotationDetailPage({
  params,
}: {
  params: Promise<{ quotationId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("sales:read")) redirect("/app");

  const { quotationId } = await params;
  let quotation;
  try {
    quotation = await getQuotationById(ctx, quotationId);
  } catch {
    notFound();
  }

  const [parties, branches, warehouses] = await Promise.all([
    listParties(ctx, { companyId: quotation.companyId }),
    listBranches(ctx, quotation.companyId),
    listWarehouses(ctx, quotation.companyId),
  ]);

  const customer = parties.find((p) => p.id === quotation.customerId);
  const branch = branches.find((b) => b.id === quotation.branchId);

  return (
    <QuotationDetailClient
      quotation={quotation}
      customerName={customer?.name ?? "Customer"}
      branchName={branch ? `${branch.name} (${branch.stateCode})` : "Branch"}
      warehouses={warehouses}
      canWrite={ctx.permissions.includes("sales:write")}
    />
  );
}
