import { logger } from "@/lib/logger";
import { getJobQueue, JOB_QUEUES, stopJobQueue } from "@/server/jobs/boss";
import { runIdempotencyKeysCleanup } from "@/server/jobs/handlers/cleanup-idempotency-keys";
import {
  processSendInvoiceEmailJob,
  type SendInvoiceEmailPayload,
} from "@/server/jobs/handlers/send-invoice-email";

let registered = false;

export async function startJobWorkers(): Promise<void> {
  if (registered) return;
  const boss = await getJobQueue();

  await boss.work<SendInvoiceEmailPayload>(
    JOB_QUEUES.SEND_INVOICE_EMAIL,
    { pollingIntervalSeconds: 1 },
    async (jobs) => {
      for (const job of jobs) {
        logger.info(
          { event: "job.started", queue: JOB_QUEUES.SEND_INVOICE_EMAIL, jobId: job.id },
          "Processing pg-boss job",
        );
        await processSendInvoiceEmailJob(job.data);
      }
    },
  );

  await boss.work(JOB_QUEUES.CLEANUP_IDEMPOTENCY_KEYS, { pollingIntervalSeconds: 30 }, async () => {
    await runIdempotencyKeysCleanup();
  });

  try {
    await boss.schedule(JOB_QUEUES.CLEANUP_IDEMPOTENCY_KEYS, "0 2 * * *");
  } catch (err) {
    logger.warn(
      { err, event: "worker.schedule_failed", queue: JOB_QUEUES.CLEANUP_IDEMPOTENCY_KEYS },
      "Could not register daily idempotency cleanup schedule",
    );
  }

  registered = true;
  logger.info(
    {
      event: "worker.started",
      queues: [JOB_QUEUES.SEND_INVOICE_EMAIL, JOB_QUEUES.CLEANUP_IDEMPOTENCY_KEYS],
    },
    "QuadOS pg-boss workers registered",
  );
}

export async function stopJobWorkers(): Promise<void> {
  registered = false;
  await stopJobQueue();
}
