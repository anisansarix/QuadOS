import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { logger } from "@/lib/logger";
import { generateSalesInvoicePdfForTenant } from "@/modules/sales/invoice-pdf.service";
import { recordAuditLog } from "@/server/audit";
import { withTenantTx } from "@/server/db";
import { documentDispatches, salesInvoices } from "@/server/db/schema";
import { getEmailProvider, type EmailProvider } from "@/server/email";
import { sendOperationalAlert } from "@/server/monitoring/alerts";
import { getStorageProvider, type StorageProvider } from "@/server/storage";

export const sendInvoiceEmailPayloadSchema = z.object({
  organizationId: z.string().uuid(),
  dispatchId: z.string().uuid(),
  requestedByUserId: z.string().uuid().optional(),
});

export type SendInvoiceEmailPayload = z.infer<typeof sendInvoiceEmailPayloadSchema>;

export const DEFAULT_PROCESSING_LEASE_MS = 5 * 60 * 1000;

export interface SendInvoiceEmailDeps {
  storage?: StorageProvider;
  email?: EmailProvider;
  processingLeaseMs?: number;
  now?: () => Date;
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : "Unknown dispatch error";
  return raw.slice(0, 500);
}

/**
 * Executes a single invoice email dispatch job strictly inside `withTenantTx` (`quados_app`).
 * Idempotent: skips cleanly if the dispatch record is already `SENT`.
 */
export async function processSendInvoiceEmailJob(
  rawPayload: unknown,
  deps?: SendInvoiceEmailDeps,
): Promise<{ status: "SENT" | "SKIPPED"; providerMessageId?: string; storageKey?: string }> {
  const payload = sendInvoiceEmailPayloadSchema.parse(rawPayload);
  const storage = deps?.storage ?? getStorageProvider();
  const email = deps?.email ?? getEmailProvider();
  const processingLeaseMs = deps?.processingLeaseMs ?? DEFAULT_PROCESSING_LEASE_MS;
  const now = deps?.now ?? (() => new Date());

  // 1. Transition QUEUED/FAILED -> PROCESSING inside tenant RLS transaction
  const claimed = await withTenantTx(payload.organizationId, async (tx) => {
    const [dispatch] = await tx
      .select()
      .from(documentDispatches)
      .where(
        and(
          eq(documentDispatches.organizationId, payload.organizationId),
          eq(documentDispatches.id, payload.dispatchId),
        ),
      )
      .for("update")
      .limit(1);

    if (!dispatch) {
      throw new Error(`Dispatch record not found: ${payload.dispatchId}`);
    }

    if (dispatch.status === "SENT") {
      return { skip: true as const, dispatch };
    }

    const currentTime = now();
    if (dispatch.status === "PROCESSING") {
      const ageMs = currentTime.getTime() - dispatch.updatedAt.getTime();
      if (ageMs < processingLeaseMs) {
        return { skip: true as const, dispatch };
      }
      logger.warn(
        {
          event: "job.send_invoice_email.stale_lease_recovered",
          organizationId: payload.organizationId,
          dispatchId: payload.dispatchId,
          ageMs,
          processingLeaseMs,
        },
        "Recovering stale PROCESSING invoice email dispatch lease",
      );
    }

    const [updated] = await tx
      .update(documentDispatches)
      .set({ status: "PROCESSING", errorMessage: null, updatedAt: currentTime })
      .where(
        and(
          eq(documentDispatches.organizationId, payload.organizationId),
          eq(documentDispatches.id, payload.dispatchId),
        ),
      )
      .returning();

    const [invoice] = await tx
      .select({ invoiceNumber: salesInvoices.invoiceNumber })
      .from(salesInvoices)
      .where(
        and(
          eq(salesInvoices.organizationId, payload.organizationId),
          eq(salesInvoices.id, dispatch.documentId),
        ),
      )
      .limit(1);

    return {
      skip: false as const,
      dispatch: updated ?? dispatch,
      invoiceNumber: invoice?.invoiceNumber ?? dispatch.documentId,
    };
  });

  if (claimed.skip) {
    return {
      status: "SKIPPED",
      providerMessageId: claimed.dispatch.providerMessageId ?? undefined,
      storageKey: claimed.dispatch.storageKey ?? undefined,
    };
  }

  try {
    // 2. Render authoritative PDF bytes (includes active IRN QR & company branding)
    const { buffer: pdfBuffer, filename } = await generateSalesInvoicePdfForTenant(
      payload.organizationId,
      claimed.dispatch.documentId,
    );

    // 3. Archive immutable copy in StorageProvider strictly under orgs/<orgId>/...
    const relativeKey = `invoices/${claimed.dispatch.documentId}/${claimed.dispatch.id}.pdf`;
    const stored = await storage.putObject({
      organizationId: payload.organizationId,
      relativeKey,
      body: pdfBuffer,
      contentType: "application/pdf",
    });

    // 4. Send email with PDF attachment via EmailProvider
    const bodyText =
      claimed.dispatch.messageBody?.trim() ||
      `Please find attached GST Tax Invoice ${claimed.invoiceNumber} (${filename}).`;

    const emailResult = await email.sendEmail({
      to: claimed.dispatch.recipientEmail,
      subject: claimed.dispatch.subject,
      text: bodyText,
      attachments: [
        {
          filename,
          content: pdfBuffer,
          contentType: "application/pdf",
        },
      ],
    });

    // 5. Persist SENT state and immutable audit entry
    await withTenantTx(payload.organizationId, async (tx) => {
      await tx
        .update(documentDispatches)
        .set({
          status: "SENT",
          storageProvider: stored.provider,
          storageKey: stored.storageKey,
          emailProvider: emailResult.provider,
          providerMessageId: emailResult.messageId,
          errorMessage: null,
          sentAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(documentDispatches.organizationId, payload.organizationId),
            eq(documentDispatches.id, payload.dispatchId),
          ),
        );

      await recordAuditLog(tx, {
        organizationId: payload.organizationId,
        actorUserId: payload.requestedByUserId ?? null,
        action: "sales_invoice.emailed",
        entityType: "document_dispatch",
        entityId: payload.dispatchId,
        metadata: {
          invoiceId: claimed.dispatch.documentId,
          recipientEmail: claimed.dispatch.recipientEmail,
          storageProvider: stored.provider,
          storageKey: stored.storageKey,
          emailProvider: emailResult.provider,
          providerMessageId: emailResult.messageId,
          pdfBytes: pdfBuffer.byteLength,
        },
      });
    });

    return {
      status: "SENT",
      providerMessageId: emailResult.messageId,
      storageKey: stored.storageKey,
    };
  } catch (err) {
    const safeMsg = sanitizeErrorMessage(err);
    logger.error(
      {
        err,
        event: "job.send_invoice_email.failed",
        organizationId: payload.organizationId,
        dispatchId: payload.dispatchId,
      },
      "Failed to process send-invoice-email job",
    );

    void sendOperationalAlert({
      severity: "error",
      category: "job_failed",
      title: "send-invoice-email",
      message: safeMsg,
      metadata: {
        organizationId: payload.organizationId,
        dispatchId: payload.dispatchId,
      },
    });

    await withTenantTx(payload.organizationId, async (tx) => {
      await tx
        .update(documentDispatches)
        .set({
          status: "FAILED",
          errorMessage: safeMsg,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(documentDispatches.organizationId, payload.organizationId),
            eq(documentDispatches.id, payload.dispatchId),
          ),
        );
    }).catch(() => {
      // Preserve original error for pg-boss retry handling
    });

    throw err;
  }
}
