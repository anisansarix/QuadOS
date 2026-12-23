import type { EmailMessage, EmailProvider, EmailSendResult } from "@/server/email";
import { ValidationError } from "@/server/http/errors";

export interface ResendEmailConfig {
  apiKey: string;
  from: string;
  fetchImpl?: typeof fetch;
}

export class ResendEmailProvider implements EmailProvider {
  readonly providerName = "resend" as const;
  private readonly apiKey: string;
  private readonly from: string;
  private readonly fetchImpl: typeof fetch;

  constructor(config: ResendEmailConfig) {
    if (!config.apiKey || !config.from) {
      throw new ValidationError("Resend email provider requires RESEND_API_KEY and EMAIL_FROM");
    }
    this.apiKey = config.apiKey;
    this.from = config.from;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async sendEmail(message: EmailMessage): Promise<EmailSendResult> {
    const payload = {
      from: this.from,
      to: [message.to],
      ...(message.cc && message.cc.length > 0 ? { cc: message.cc } : {}),
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
      ...(message.attachments && message.attachments.length > 0
        ? {
            attachments: message.attachments.map((a) => ({
              filename: a.filename,
              content: a.content.toString("base64"),
              content_type: a.contentType,
            })),
          }
        : {}),
    };

    const response = await this.fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      throw new Error(
        `Resend API error (${response.status}): ${errText.slice(0, 200) || "request failed"}`,
      );
    }

    const data = (await response.json()) as { id?: string };
    return {
      messageId: data.id ?? `resend-${Date.now()}`,
      provider: this.providerName,
    };
  }
}
