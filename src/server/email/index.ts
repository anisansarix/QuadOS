import { parseEnv } from "@/lib/env";
import { ConsoleEmailProvider } from "@/server/email/console";
import { ResendEmailProvider } from "@/server/email/resend";
import { SmtpEmailProvider } from "@/server/email/smtp";
import { ValidationError } from "@/server/http/errors";

export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface EmailMessage {
  to: string;
  cc?: string[];
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
}

export interface EmailSendResult {
  messageId: string;
  provider: string;
}

export interface EmailProvider {
  readonly providerName: string;
  sendEmail(message: EmailMessage): Promise<EmailSendResult>;
}

export function getEmailProvider(): EmailProvider {
  const env = parseEnv(process.env);
  if (env.EMAIL_PROVIDER === "smtp") {
    if (!env.SMTP_HOST || !env.SMTP_PORT) {
      throw new ValidationError("EMAIL_PROVIDER=smtp requires SMTP_HOST and SMTP_PORT");
    }
    return new SmtpEmailProvider({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      from: env.EMAIL_FROM,
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
    });
  }

  if (env.EMAIL_PROVIDER === "resend") {
    if (!env.RESEND_API_KEY) {
      throw new ValidationError("EMAIL_PROVIDER=resend requires RESEND_API_KEY");
    }
    return new ResendEmailProvider({
      apiKey: env.RESEND_API_KEY,
      from: env.EMAIL_FROM,
    });
  }

  return new ConsoleEmailProvider();
}

export { ConsoleEmailProvider } from "@/server/email/console";
export { ResendEmailProvider } from "@/server/email/resend";
export { SmtpEmailProvider } from "@/server/email/smtp";
