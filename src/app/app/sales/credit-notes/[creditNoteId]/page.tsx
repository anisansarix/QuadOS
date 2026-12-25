import { notFound, redirect } from "next/navigation";

import { CreditNoteDetailClient } from "@/app/app/sales/credit-notes/[creditNoteId]/CreditNoteDetailClient";
import type { SerializedComplianceStatus } from "@/components/compliance/DocumentCompliancePanel";
import { toDecimal } from "@/lib/money";
import { getDocumentComplianceStatus } from "@/modules/compliance";
import { listGlAccounts, listParties } from "@/modules/masters";
import { getCreditNoteById, getInvoiceById, listInvoices } from "@/modules/sales";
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

  const canReadAccounting = ctx.permissions.includes("accounting:read");
  const [parties, parentInvoice, compliance, customerInvoices, glAccounts] = await Promise.all([
    listParties(ctx, { companyId: note.companyId }),
    getInvoiceById(ctx, note.salesInvoiceId).catch(() => null),
    note.status === "POSTED"
      ? getDocumentComplianceStatus(ctx, {
          documentType: "CREDIT_NOTE",
          documentId: note.id,
        })
      : Promise.resolve(null),
    note.status === "POSTED" && toDecimal(note.availableCreditAmount).gt(0)
      ? listInvoices(ctx, {
          companyId: note.companyId,
          customerId: note.customerId,
          status: "POSTED",
        })
      : Promise.resolve([]),
    note.status === "POSTED" && toDecimal(note.availableCreditAmount).gt(0) && canReadAccounting
      ? listGlAccounts(ctx, { companyId: note.companyId, accountType: "ASSET" })
      : Promise.resolve([]),
  ]);

  const openInvoices = customerInvoices
    .filter((inv) => toDecimal(inv.balanceDue).gt(0))
    .map((inv) => ({
      id: inv.id,
      invoiceNumber: inv.invoiceNumber ?? inv.id,
      invoiceDate: inv.invoiceDate,
      balanceDue: inv.balanceDue,
    }));

  const paymentAccounts = glAccounts
    .filter((acct) => acct.isActive && acct.isPaymentAccount)
    .map((acct) => ({
      id: acct.id,
      code: acct.code,
      name: acct.name,
    }));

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
        reportingWindow: compliance.reportingWindow,
        ewayBillAdvisory: compliance.ewayBillAdvisory,
        gspProvider: compliance.gspProvider,
        disclaimer: compliance.disclaimer,
      }
    : null;

  const customer = parties.find((p) => p.id === note.customerId);

  return (
    <CreditNoteDetailClient
      creditNote={{
        ...note,
        applications: note.applications.map((a) => ({
          id: a.id,
          applicationType: a.applicationType,
          targetSalesInvoiceId: a.targetSalesInvoiceId,
          applicationDate: a.applicationDate,
          amount: a.amount,
          paymentMode: a.paymentMode,
          referenceNumber: a.referenceNumber,
          notes: a.notes,
        })),
      }}
      customerName={note.customerName ?? customer?.name ?? "Customer"}
      parentInvoiceNumber={parentInvoice?.invoiceNumber ?? null}
      openInvoices={openInvoices}
      paymentAccounts={paymentAccounts}
      complianceStatus={serializedCompliance}
      canPost={ctx.permissions.includes("sales:post")}
    />
  );
}
