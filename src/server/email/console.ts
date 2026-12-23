import { randomUUID } from "node:crypto";

import { logger } from "@/lib/logger";
import type { EmailMessage, EmailProvider, EmailSendResult } from "@/server/email";

export class ConsoleEmailProvider implements EmailProvider {
  readonly providerName = "console" as const;

  async sendEmail(message: EmailMessage): Promise<EmailSendResult> {
    const messageId = `console-${randomUUID()}`;
    logger.info(
      {
        event: "email.console_dispatch",
        messageId,
        to: message.to,
        cc: message.cc,
        subject: message.subject,
        attachmentCount: message.attachments?.length ?? 0,
        attachments: (message.attachments ?? []).map((a) => ({
          filename: a.filename,
          contentType: a.contentType,
          bytes: a.content.byteLength,
        })),
      },
      "Dispatched email via ConsoleEmailProvider",
    );
    return { messageId, provider: this.providerName };
  }
}
