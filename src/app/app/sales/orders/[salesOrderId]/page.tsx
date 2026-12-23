import { notFound, redirect } from "next/navigation";

import { SalesOrderDetailClient } from "@/app/app/sales/orders/[salesOrderId]/SalesOrderDetailClient";
import { listParties } from "@/modules/masters";
import { listBranches, listWarehouses } from "@/modules/platform";
import { getSalesOrderById } from "@/modules/sales";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function SalesOrderDetailPage({
  params,
}: {
  params: Promise<{ salesOrderId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("sales:read")) redirect("/app");

  const { salesOrderId } = await params;
  let order;
  try {
    order = await getSalesOrderById(ctx, salesOrderId);
  } catch {
    notFound();
  }

  const [parties, branches, warehouses] = await Promise.all([
    listParties(ctx, { companyId: order.companyId }),
    listBranches(ctx, order.companyId),
    listWarehouses(ctx, order.companyId),
  ]);

  const customer = parties.find((p) => p.id === order.customerId);
  const branch = branches.find((b) => b.id === order.branchId);

  return (
    <SalesOrderDetailClient
      order={order}
      customerName={customer?.name ?? "Customer"}
      branchName={branch ? `${branch.name} (${branch.stateCode})` : "Branch"}
      warehouses={warehouses}
      canWrite={ctx.permissions.includes("sales:write")}
    />
  );
}
