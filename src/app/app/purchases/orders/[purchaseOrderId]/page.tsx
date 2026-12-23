import { notFound, redirect } from "next/navigation";

import { PurchaseOrderDetailClient } from "@/app/app/purchases/orders/[purchaseOrderId]/PurchaseOrderDetailClient";
import { listParties } from "@/modules/masters";
import { listBranches, listWarehouses } from "@/modules/platform";
import { getPurchaseOrderById } from "@/modules/purchases";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function PurchaseOrderDetailPage({
  params,
}: {
  params: Promise<{ purchaseOrderId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("purchase:read")) redirect("/app");

  const { purchaseOrderId } = await params;
  let order;
  try {
    order = await getPurchaseOrderById(ctx, purchaseOrderId);
  } catch {
    notFound();
  }

  const [parties, branches, warehouses] = await Promise.all([
    listParties(ctx, { companyId: order.companyId }),
    listBranches(ctx, order.companyId),
    listWarehouses(ctx, order.companyId),
  ]);

  const vendor = parties.find((p) => p.id === order.vendorId);
  const branch = branches.find((b) => b.id === order.branchId);

  return (
    <PurchaseOrderDetailClient
      order={order}
      vendorName={vendor?.name ?? "Vendor"}
      branchName={branch ? `${branch.name} (${branch.stateCode})` : "Branch"}
      warehouses={warehouses}
      canWrite={ctx.permissions.includes("purchase:write")}
    />
  );
}
