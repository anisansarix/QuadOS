import nodemailer from "nodemailer";

import type { EmailMessage, EmailProvider, EmailSendResult } from "@/server/email";
import { ValidationError } from "@/server/http/errors";

export interface SmtpEmailConfig {
  host: string;
  port: number;
  secure: boolean;
  from: string;
  user?: string;
  pass?: string;
}

export class SmtpEmailProvider implements EmailProvider {
  readonly providerName = "smtp" as const;
  private readonly config: SmtpEmailConfig;

  constructor(config: SmtpEmailConfig) {
    if (!config.host || !config.port || !config.from) {
      throw new ValidationError(
        "SMTP email provider requires SMTP_HOST, SMTP_PORT, and EMAIL_FROM",
      );
    }
    this.config = config;
  }

  async sendEmail(message: EmailMessage): Promise<EmailSendResult> {
    const transporter = nodemailer.createTransport({
      host: this.config.host,
      port: this.config.port,
      secure: this.config.secure,
      auth:
        this.config.user && this.config.pass
          ? { user: this.config.user, pass: this.config.pass }
          : undefined,
    });

    const info = await transporter.sendMail({
      from: this.config.from,
      to: message.to,
      cc: message.cc,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: message.attachments?.map((a) => ({
        filename: a.filename,
        content: a.content,
        contentType: a.contentType,
      })),
    });

    return {
      messageId: info.messageId || `smtp-${Date.now()}`,
      provider: this.providerName,
    };
  }
}
