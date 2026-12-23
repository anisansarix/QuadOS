import { notFound, redirect } from "next/navigation";

import { InvoiceDetailClient } from "@/app/app/sales/invoices/[invoiceId]/InvoiceDetailClient";
import { listItems, listTaxRates } from "@/modules/masters";
import { listBranches, listWarehouses } from "@/modules/platform";
import { getInvoiceById } from "@/modules/sales";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function InvoiceDetailPage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("sales:read")) redirect("/app");

  const { invoiceId } = await params;
  let invoice;
  try {
    invoice = await getInvoiceById(ctx, invoiceId);
  } catch {
    notFound();
  }

  const [branches, warehouses, items, taxRates] = await Promise.all([
    listBranches(ctx, invoice.companyId),
    listWarehouses(ctx, invoice.companyId),
    listItems(ctx, { companyId: invoice.companyId, isActive: true }),
    listTaxRates(ctx, { companyId: invoice.companyId }),
  ]);

  const branch = branches.find((b) => b.id === invoice.branchId);

  return (
    <InvoiceDetailClient
      invoice={{
        ...invoice,
        supplierStateCode: invoice.supplierStateCode ?? branch?.stateCode ?? "27",
      }}
      branchName={branch ? `${branch.name} (${branch.stateCode})` : "Branch"}
      warehouses={warehouses}
      items={items}
      taxRates={taxRates}
      canWrite={ctx.permissions.includes("sales:write")}
      canPost={ctx.permissions.includes("sales:post")}
    />
  );
}
