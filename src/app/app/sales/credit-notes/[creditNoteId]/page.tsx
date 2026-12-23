import { notFound, redirect } from "next/navigation";

import { CreditNoteDetailClient } from "@/app/app/sales/credit-notes/[creditNoteId]/CreditNoteDetailClient";
import { listParties } from "@/modules/masters";
import { getCreditNoteById, getInvoiceById } from "@/modules/sales";
import { getServerSession, requireTenantContext } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function CreditNoteDetailPage({
  params,
}: {
  params: Promise<{ creditNoteId: string }>;
}) {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (!session.activeOrganizationId) redirect("/select-org");

  const ctx = await requireTenantContext();
  if (!ctx.permissions.includes("sales:read")) redirect("/app");

  const { creditNoteId } = await params;
  let note;
  try {
    note = await getCreditNoteById(ctx, creditNoteId);
  } catch {
    notFound();
  }

  const [parties, parentInvoice] = await Promise.all([
    listParties(ctx, { companyId: note.companyId }),
    getInvoiceById(ctx, note.salesInvoiceId).catch(() => null),
  ]);

  const customer = parties.find((p) => p.id === note.customerId);

  return (
    <CreditNoteDetailClient
      creditNote={note}
      customerName={customer?.name ?? "Customer"}
      parentInvoiceNumber={parentInvoice?.invoiceNumber ?? null}
      canPost={ctx.permissions.includes("sales:post")}
    />
  );
}
