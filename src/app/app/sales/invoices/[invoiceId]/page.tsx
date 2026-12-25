import { notFound, redirect } from "next/navigation";

import { InvoiceDetailClient } from "@/app/app/sales/invoices/[invoiceId]/InvoiceDetailClient";
import type { SerializedComplianceStatus } from "@/components/compliance/DocumentCompliancePanel";
import type { SerializedDispatch } from "@/components/sales/InvoiceDispatchPanel";
import { getDocumentComplianceStatus } from "@/modules/compliance";
import { listItems, listParties, listTaxRates } from "@/modules/masters";
import { listBranches, listWarehouses } from "@/modules/platform";
import { getInvoiceById, listInvoiceDispatches } from "@/modules/sales";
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

  const [branches, warehouses, items, taxRates, parties, compliance, dispatches] =
    await Promise.all([
      listBranches(ctx, invoice.companyId),
      listWarehouses(ctx, invoice.companyId),
      listItems(ctx, { companyId: invoice.companyId, isActive: true }),
      listTaxRates(ctx, { companyId: invoice.companyId }),
      listParties(ctx, { companyId: invoice.companyId }),
      invoice.status === "POSTED"
        ? getDocumentComplianceStatus(ctx, {
            documentType: "SALES_INVOICE",
            documentId: invoice.id,
          })
        : Promise.resolve(null),
      invoice.status === "POSTED" ? listInvoiceDispatches(ctx, invoice.id) : Promise.resolve([]),
    ]);

  const customer = parties.find((p) => p.id === invoice.customerId);
  const serializedDispatches: SerializedDispatch[] = dispatches.map((d) => ({
    id: d.id,
    recipientEmail: d.recipientEmail,
    subject: d.subject,
    status: d.status,
    storageProvider: d.storageProvider,
    storageKey: d.storageKey,
    emailProvider: d.emailProvider,
    providerMessageId: d.providerMessageId,
    errorMessage: d.errorMessage,
    sentAt: d.sentAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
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
      complianceStatus={serializedCompliance}
      customerEmail={customer?.email ?? null}
      initialDispatches={serializedDispatches}
      canWrite={ctx.permissions.includes("sales:write")}
      canPost={ctx.permissions.includes("sales:post")}
    />
  );
}
