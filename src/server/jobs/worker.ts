import { logger } from "@/lib/logger";
import { getJobQueue, JOB_QUEUES, stopJobQueue } from "@/server/jobs/boss";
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

  registered = true;
  logger.info(
    { event: "worker.started", queues: [JOB_QUEUES.SEND_INVOICE_EMAIL] },
    "QuadOS pg-boss workers registered",
  );
}

export async function stopJobWorkers(): Promise<void> {
  registered = false;
  await stopJobQueue();
}
