import { notFound, redirect } from "next/navigation";

import { DebitNoteDetailClient } from "@/app/app/purchases/debit-notes/[debitNoteId]/DebitNoteDetailClient";
import { listParties } from "@/modules/masters";
import { getDebitNoteById, getPurchaseBillById } from "@/modules/purchases";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function DebitNoteDetailPage({
  params,
}: {
  params: Promise<{ debitNoteId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("purchase:read")) redirect("/app");

  const { debitNoteId } = await params;
  let note;
  try {
    note = await getDebitNoteById(ctx, debitNoteId);
  } catch {
    notFound();
  }

  const [parties, parentBill] = await Promise.all([
    listParties(ctx, { companyId: note.companyId }),
    getPurchaseBillById(ctx, note.purchaseBillId).catch(() => null),
  ]);

  const vendor = parties.find((p) => p.id === note.vendorId);

  return (
    <DebitNoteDetailClient
      debitNote={note}
      vendorName={vendor?.name ?? "Vendor"}
      parentBillNumber={parentBill?.billNumber ?? null}
      canPost={ctx.permissions.includes("purchase:post")}
    />
  );
}
