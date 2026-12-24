import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { logger } from "@/lib/logger";
import { recordAuditLog } from "@/server/audit";
import type { TenantContext } from "@/server/auth/context";
import { authorize } from "@/server/auth/permissions";
import { withTenantTx } from "@/server/db";
import { companies, documentDispatches, salesInvoices } from "@/server/db/schema";
import { withIdempotency } from "@/server/finance/idempotency";
import { ConflictError, NotFoundError } from "@/server/http/errors";
import { getJobQueue, JOB_QUEUES } from "@/server/jobs/boss";
import type { SendInvoiceEmailPayload } from "@/server/jobs/handlers/send-invoice-email";
import { getStorageProvider, type StorageProvider } from "@/server/storage";

export const queueInvoiceEmailSchema = z.object({
  recipientEmail: z.string().trim().email("Valid recipient email is required"),
  subject: z.string().trim().min(1).max(200).optional(),
  messageBody: z.string().trim().max(2000).optional().nullable(),
});

export type QueueInvoiceEmailInput = z.infer<typeof queueInvoiceEmailSchema>;

function sanitizeDownloadFilename(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${cleaned || "invoice"}.pdf`;
}

export async function listInvoiceDispatches(ctx: TenantContext, invoiceId: string) {
  authorize(ctx, "sales:read");

  return withTenantTx(ctx.organizationId, async (tx) => {
    const [invoice] = await tx
      .select({ id: salesInvoices.id })
      .from(salesInvoices)
      .where(
        and(eq(salesInvoices.organizationId, ctx.organizationId), eq(salesInvoices.id, invoiceId)),
      )
      .limit(1);

    if (!invoice) {
      throw new NotFoundError("Sales invoice not found");
    }

    return tx
      .select()
      .from(documentDispatches)
      .where(
        and(
          eq(documentDispatches.organizationId, ctx.organizationId),
          eq(documentDispatches.documentType, "SALES_INVOICE"),
          eq(documentDispatches.documentId, invoiceId),
        ),
      )
      .orderBy(desc(documentDispatches.createdAt));
  });
}

export interface QueueInvoiceEmailDeps {
  enqueue?: (
    queue: string,
    payload: SendInvoiceEmailPayload,
    opts: { retryLimit: number; retryBackoff: boolean },
  ) => Promise<string | null>;
}

export async function queueInvoiceEmailDispatch(
  ctx: TenantContext,
  invoiceId: string,
  rawInput: QueueInvoiceEmailInput,
  idempotencyKey: string,
  requestId?: string,
  deps?: QueueInvoiceEmailDeps,
) {
  authorize(ctx, "sales:write");
  const input = queueInvoiceEmailSchema.parse(rawInput);

  const txOutcome = await withTenantTx(ctx.organizationId, async (tx) =>
    withIdempotency(tx, {
      organizationId: ctx.organizationId,
      operation: "sales_invoice.queue_email",
      idempotencyKey,
      payload: { invoiceId, ...input },
      responseStatus: 202,
      execute: async () => {
        const [invoice] = await tx
          .select()
          .from(salesInvoices)
          .where(
            and(
              eq(salesInvoices.organizationId, ctx.organizationId),
              eq(salesInvoices.id, invoiceId),
            ),
          )
          .limit(1);

        if (!invoice) {
          throw new NotFoundError("Sales invoice not found");
        }
        if (invoice.status !== "POSTED") {
          throw new ConflictError("Only POSTED sales invoices can be emailed");
        }

        const [company] = await tx
          .select({ name: companies.name })
          .from(companies)
          .where(
            and(
              eq(companies.organizationId, ctx.organizationId),
              eq(companies.id, invoice.companyId),
            ),
          )
          .limit(1);

        const defaultSubject = `Tax Invoice ${invoice.invoiceNumber ?? invoice.id.slice(0, 8)} from ${company?.name ?? "QuadOS"}`;
        const [dispatch] = await tx
          .insert(documentDispatches)
          .values({
            organizationId: ctx.organizationId,
            companyId: invoice.companyId,
            documentType: "SALES_INVOICE",
            documentId: invoice.id,
            channel: "EMAIL",
            recipientEmail: input.recipientEmail,
            subject: input.subject || defaultSubject,
            messageBody: input.messageBody ?? null,
            status: "QUEUED",
            requestedByUserId: ctx.user.id,
          })
          .returning();

        await recordAuditLog(tx, {
          organizationId: ctx.organizationId,
          actorUserId: ctx.user.id,
          requestId: requestId ?? null,
          action: "sales_invoice.email_queued",
          entityType: "document_dispatch",
          entityId: dispatch!.id,
          metadata: {
            invoiceId: invoice.id,
            invoiceNumber: invoice.invoiceNumber,
            recipientEmail: input.recipientEmail,
          },
        });

        return { result: dispatch!, resourceId: dispatch!.id };
      },
    }),
  );

  // Only enqueue a pg-boss job when this is NOT an idempotent replay
  if (!txOutcome.replayed) {
    const jobPayload: SendInvoiceEmailPayload = {
      organizationId: ctx.organizationId,
      dispatchId: txOutcome.result.id,
      requestedByUserId: ctx.user.id,
    };
    const enqueueOpts = { retryLimit: 3, retryBackoff: true };
    let jobId: string | null = null;
    try {
      const enqueueFn =
        deps?.enqueue ??
        (async (queue, payload, opts) => {
          const boss = await getJobQueue();
          return boss.send(queue, payload, opts);
        });
      jobId = await enqueueFn(JOB_QUEUES.SEND_INVOICE_EMAIL, jobPayload, enqueueOpts);
      if (!jobId) {
        throw new Error("Background job queue returned empty jobId");
      }
    } catch (err) {
      const safeError = "Failed to enqueue background email job";
      logger.error(
        {
          err,
          event: "job.send_invoice_email.enqueue_failed",
          organizationId: ctx.organizationId,
          dispatchId: txOutcome.result.id,
        },
        safeError,
      );
      await withTenantTx(ctx.organizationId, async (tx) => {
        await tx
          .update(documentDispatches)
          .set({
            status: "FAILED",
            errorMessage: safeError,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(documentDispatches.organizationId, ctx.organizationId),
              eq(documentDispatches.id, txOutcome.result.id),
            ),
          );
      }).catch(() => {
        // Preserve original enqueue error
      });
      throw err;
    }

    await withTenantTx(ctx.organizationId, async (tx) => {
      await tx
        .update(documentDispatches)
        .set({ jobId, updatedAt: new Date() })
        .where(
          and(
            eq(documentDispatches.organizationId, ctx.organizationId),
            eq(documentDispatches.id, txOutcome.result.id),
          ),
        );
    });
    return {
      replayed: false as const,
      result: { ...txOutcome.result, jobId },
    };
  }

  return txOutcome;
}

export async function downloadArchivedDispatchPdf(
  ctx: TenantContext,
  dispatchId: string,
  storageOverride?: StorageProvider,
): Promise<{ buffer: Buffer; filename: string }> {
  authorize(ctx, "sales:read");

  const dispatch = await withTenantTx(ctx.organizationId, async (tx) => {
    const [row] = await tx
      .select()
      .from(documentDispatches)
      .where(
        and(
          eq(documentDispatches.organizationId, ctx.organizationId),
          eq(documentDispatches.id, dispatchId),
        ),
      )
      .limit(1);
    if (!row) {
      throw new NotFoundError("Dispatch record not found");
    }
    if (!row.storageKey) {
      throw new NotFoundError("Archived PDF not yet available for this dispatch");
    }
    return row;
  });

  const prefix = `orgs/${ctx.organizationId}/`;
  if (!dispatch.storageKey!.startsWith(prefix)) {
    throw new NotFoundError("Archived PDF not found");
  }
  const relativeKey = dispatch.storageKey!.slice(prefix.length);

  const storage = storageOverride ?? getStorageProvider();
  const buffer = await storage.getObject({
    organizationId: ctx.organizationId,
    relativeKey,
  });

  return {
    buffer,
    filename: sanitizeDownloadFilename(`archived-invoice-${dispatch.documentId.slice(0, 8)}`),
  };
}
