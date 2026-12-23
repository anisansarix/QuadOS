import { notFound, redirect } from "next/navigation";

import { PurchaseBillDetailClient } from "@/app/app/purchases/bills/[billId]/PurchaseBillDetailClient";
import { listItems, listTaxRates } from "@/modules/masters";
import { listBranches, listWarehouses } from "@/modules/platform";
import { getPurchaseBillById } from "@/modules/purchases";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function PurchaseBillDetailPage({
  params,
}: {
  params: Promise<{ billId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("purchase:read")) redirect("/app");

  const { billId } = await params;
  let bill;
  try {
    bill = await getPurchaseBillById(ctx, billId);
  } catch {
    notFound();
  }

  const [branches, warehouses, items, taxRates] = await Promise.all([
    listBranches(ctx, bill.companyId),
    listWarehouses(ctx, bill.companyId),
    listItems(ctx, { companyId: bill.companyId, isActive: true }),
    listTaxRates(ctx, { companyId: bill.companyId }),
  ]);

  const branch = branches.find((b) => b.id === bill.branchId);

  return (
    <PurchaseBillDetailClient
      bill={bill}
      branchName={branch ? `${branch.name} (${branch.stateCode})` : "Branch"}
      warehouses={warehouses}
      items={items}
      taxRates={taxRates}
      canWrite={ctx.permissions.includes("purchase:write")}
      canPost={ctx.permissions.includes("purchase:post")}
    />
  );
}
