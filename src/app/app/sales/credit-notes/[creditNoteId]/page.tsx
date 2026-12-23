import { notFound, redirect } from "next/navigation";

import { CreditNoteDetailClient } from "@/app/app/sales/credit-notes/[creditNoteId]/CreditNoteDetailClient";
import type { SerializedComplianceStatus } from "@/components/compliance/DocumentCompliancePanel";
import { getDocumentComplianceStatus } from "@/modules/compliance";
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

  const [parties, parentInvoice, compliance] = await Promise.all([
    listParties(ctx, { companyId: note.companyId }),
    getInvoiceById(ctx, note.salesInvoiceId).catch(() => null),
    note.status === "POSTED"
      ? getDocumentComplianceStatus(ctx, {
          documentType: "CREDIT_NOTE",
          documentId: note.id,
        })
      : Promise.resolve(null),
  ]);

  const serializedCompliance: SerializedComplianceStatus | null = compliance
    ? {
        einvoice: compliance.einvoice
          ? {
              id: compliance.einvoice.id,
              status: compliance.einvoice.status,
              irn: compliance.einvoice.irn,
              ackNumber: compliance.einvoice.ackNumber,
              ackDate: compliance.einvoice.ackDate?.toISOString() ?? null,
              irpProvider: compliance.einvoice.irpProvider,
              cancelReasonCode: compliance.einvoice.cancelReasonCode,
              cancelRemarks: compliance.einvoice.cancelRemarks,
              cancelledAt: compliance.einvoice.cancelledAt?.toISOString() ?? null,
            }
          : null,
        ewayBill: compliance.ewayBill
          ? {
              id: compliance.ewayBill.id,
              status: compliance.ewayBill.status,
              ewayBillNumber: compliance.ewayBill.ewayBillNumber,
              ewayBillDate: compliance.ewayBill.ewayBillDate?.toISOString() ?? null,
              validUntil: compliance.ewayBill.validUntil?.toISOString() ?? null,
              transportMode: compliance.ewayBill.transportMode,
              distanceKm: compliance.ewayBill.distanceKm,
              transporterId: compliance.ewayBill.transporterId,
              transporterName: compliance.ewayBill.transporterName,
              transportDocNumber: compliance.ewayBill.transportDocNumber,
              transportDocDate: compliance.ewayBill.transportDocDate,
              vehicleNumber: compliance.ewayBill.vehicleNumber,
              vehicleType: compliance.ewayBill.vehicleType,
              cancelReasonCode: compliance.ewayBill.cancelReasonCode,
              cancelRemarks: compliance.ewayBill.cancelRemarks,
              cancelledAt: compliance.ewayBill.cancelledAt?.toISOString() ?? null,
            }
          : null,
        readiness: compliance.readiness,
        ewayBillAdvisory: compliance.ewayBillAdvisory,
        gspProvider: compliance.gspProvider,
        disclaimer: compliance.disclaimer,
      }
    : null;

  const customer = parties.find((p) => p.id === note.customerId);

  return (
    <CreditNoteDetailClient
      creditNote={note}
      customerName={customer?.name ?? "Customer"}
      parentInvoiceNumber={parentInvoice?.invoiceNumber ?? null}
      complianceStatus={serializedCompliance}
      canPost={ctx.permissions.includes("sales:post")}
    />
  );
}
