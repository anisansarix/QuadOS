import { notFound, redirect } from "next/navigation";

import { DebitNoteDetailClient } from "@/app/app/purchases/debit-notes/[debitNoteId]/DebitNoteDetailClient";
import { toDecimal } from "@/lib/money";
import { listGlAccounts, listParties } from "@/modules/masters";
import { getDebitNoteById, getPurchaseBillById, listPurchaseBills } from "@/modules/purchases";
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

  const canReadAccounting = ctx.permissions.includes("accounting:read");
  const [parties, parentBill, vendorBills, glAccounts] = await Promise.all([
    listParties(ctx, { companyId: note.companyId }),
    getPurchaseBillById(ctx, note.purchaseBillId).catch(() => null),
    note.status === "POSTED" && toDecimal(note.availableCreditAmount).gt(0)
      ? listPurchaseBills(ctx, {
          companyId: note.companyId,
          vendorId: note.vendorId,
          status: "POSTED",
        })
      : Promise.resolve([]),
    note.status === "POSTED" && toDecimal(note.availableCreditAmount).gt(0) && canReadAccounting
      ? listGlAccounts(ctx, { companyId: note.companyId, accountType: "ASSET" })
      : Promise.resolve([]),
  ]);

  const openBills = vendorBills
    .filter((b) => toDecimal(b.balanceDue).gt(0))
    .map((b) => ({
      id: b.id,
      billNumber: b.billNumber ?? b.id,
      billDate: b.billDate,
      balanceDue: b.balanceDue,
    }));

  const paymentAccounts = glAccounts
    .filter((acct) => acct.isActive && acct.isPaymentAccount)
    .map((acct) => ({
      id: acct.id,
      code: acct.code,
      name: acct.name,
    }));

  const vendor = parties.find((p) => p.id === note.vendorId);

  return (
    <DebitNoteDetailClient
      debitNote={{
        ...note,
        applications: note.applications.map((a) => ({
          id: a.id,
          applicationType: a.applicationType,
          targetPurchaseBillId: a.targetPurchaseBillId,
          applicationDate: a.applicationDate,
          amount: a.amount,
          paymentMode: a.paymentMode,
          referenceNumber: a.referenceNumber,
          notes: a.notes,
        })),
      }}
      vendorName={note.vendorName ?? vendor?.name ?? "Vendor"}
      parentBillNumber={parentBill?.billNumber ?? null}
      openBills={openBills}
      paymentAccounts={paymentAccounts}
      canPost={ctx.permissions.includes("purchase:post")}
    />
  );
}
