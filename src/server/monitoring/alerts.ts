import { logger } from "@/lib/logger";
import { getEmailProvider, type EmailProvider } from "@/server/email";

export interface OperationalAlertEvent {
  severity: "error" | "warn";
  category: "api_500" | "job_failed" | "backup_failed";
  title: string;
  message: string;
  requestId?: string;
  metadata?: Record<string, unknown>;
}

const ALERT_DEDUPE_WINDOW_MS = 60_000;
const recentAlertTimestamps = new Map<string, number>();

export function resetOperationalAlertDedupe(): void {
  recentAlertTimestamps.clear();
}

export async function sendOperationalAlert(
  event: OperationalAlertEvent,
  deps?: {
    fetchImpl?: typeof fetch;
    emailProvider?: EmailProvider;
    webhookUrl?: string;
    alertEmailTo?: string;
    nowMs?: number;
  },
): Promise<{ sentWebhook: boolean; sentEmail: boolean; deduplicated: boolean }> {
  const nowMs = deps?.nowMs ?? Date.now();
  const dedupeKey = `${event.category}:${event.title}`;
  const lastSent = recentAlertTimestamps.get(dedupeKey);
  if (lastSent !== undefined && nowMs - lastSent < ALERT_DEDUPE_WINDOW_MS) {
    return { sentWebhook: false, sentEmail: false, deduplicated: true };
  }
  recentAlertTimestamps.set(dedupeKey, nowMs);

  // Keep map bounded in long-lived processes.
  if (recentAlertTimestamps.size > 500) {
    for (const [k, ts] of recentAlertTimestamps) {
      if (nowMs - ts >= ALERT_DEDUPE_WINDOW_MS) recentAlertTimestamps.delete(k);
    }
  }

  const webhookUrl = (deps?.webhookUrl ?? process.env.ALERT_WEBHOOK_URL ?? "").trim();
  const alertEmailTo = (deps?.alertEmailTo ?? process.env.ALERT_EMAIL_TO ?? "").trim();
  let sentWebhook = false;
  let sentEmail = false;

  const safeMeta = event.metadata ?? {};
  if (webhookUrl) {
    const fetchImpl = deps?.fetchImpl ?? fetch;
    try {
      await fetchImpl(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `[QuadOS][${event.severity.toUpperCase()}] ${event.category} — ${event.title}: ${event.message}`,
          quados: {
            severity: event.severity,
            category: event.category,
            title: event.title,
            message: event.message,
            requestId: event.requestId,
            metadata: safeMeta,
            timestamp: new Date(nowMs).toISOString(),
          },
        }),
      });
      sentWebhook = true;
    } catch (err) {
      logger.warn(
        { err, event: "alert.webhook_failed", category: event.category },
        "Failed to deliver operational alert webhook",
      );
    }
  }

  if (alertEmailTo) {
    try {
      const emailProvider = deps?.emailProvider ?? getEmailProvider();
      await emailProvider.sendEmail({
        to: alertEmailTo,
        subject: `[QuadOS][${event.severity.toUpperCase()}] ${event.title}`,
        text: [
          `Category: ${event.category}`,
          event.requestId ? `Request ID: ${event.requestId}` : null,
          "",
          event.message,
        ]
          .filter(Boolean)
          .join("\n"),
      });
      sentEmail = true;
    } catch (err) {
      logger.warn(
        { err, event: "alert.email_failed", category: event.category },
        "Failed to deliver operational alert email",
      );
    }
  }

  return { sentWebhook, sentEmail, deduplicated: false };
}
