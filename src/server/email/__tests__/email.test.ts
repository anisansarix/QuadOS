import { describe, expect, it, vi } from "vitest";

import {
  assertProductionEmailConfig,
  ConsoleEmailProvider,
  ResendEmailProvider,
  SmtpEmailProvider,
} from "@/server/email";
import { ValidationError } from "@/server/http/errors";

describe("EmailProvider adapters", () => {
  it("ConsoleEmailProvider returns a console messageId and provider name", async () => {
    const provider = new ConsoleEmailProvider();
    const res = await provider.sendEmail({
      to: "billing@example.in",
      subject: "Tax Invoice INV/26-27/0001",
      text: "Please find attached your GST Tax Invoice.",
      attachments: [
        {
          filename: "INV-26-27-0001.pdf",
          content: Buffer.from("%PDF-1.7 sample"),
          contentType: "application/pdf",
        },
      ],
    });
    expect(res.provider).toBe("console");
    expect(res.messageId).toMatch(/^console-/);
  });

  it("ResendEmailProvider formats Authorization header and base64 attachments cleanly", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ id: "re_test_123" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const provider = new ResendEmailProvider({
      apiKey: "re_dummy_key",
      from: "noreply@quados.example",
      fetchImpl: mockFetch,
    });

    const res = await provider.sendEmail({
      to: "accounts@client.in",
      cc: ["cfo@client.in"],
      subject: "Invoice #1",
      text: "Attached PDF",
      attachments: [
        {
          filename: "inv.pdf",
          content: Buffer.from("%PDF-1.7"),
          contentType: "application/pdf",
        },
      ],
    });

    expect(res).toEqual({ messageId: "re_test_123", provider: "resend" });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    const parsedBody = JSON.parse(String(init?.body)) as {
      from: string;
      to: string[];
      cc: string[];
      attachments: Array<{ filename: string; content: string; content_type: string }>;
    };
    expect(parsedBody.from).toBe("noreply@quados.example");
    expect(parsedBody.to).toEqual(["accounts@client.in"]);
    expect(parsedBody.cc).toEqual(["cfo@client.in"]);
    expect(parsedBody.attachments[0]?.content).toBe(Buffer.from("%PDF-1.7").toString("base64"));
  });

  it("fails closed when required SMTP or Resend credentials are missing", () => {
    expect(
      () =>
        new SmtpEmailProvider({
          host: "",
          port: 587,
          secure: false,
          from: "noreply@quados.local",
        }),
    ).toThrow(ValidationError);

    expect(
      () =>
        new ResendEmailProvider({
          apiKey: "",
          from: "noreply@quados.local",
        }),
    ).toThrow(ValidationError);
  });

  it("blocks EMAIL_PROVIDER=console in production unless explicitly allowed", () => {
    expect(() =>
      assertProductionEmailConfig({
        NODE_ENV: "production",
        EMAIL_PROVIDER: "console",
      }),
    ).toThrow(/CONSOLE_EMAIL_DISALLOWED_IN_PRODUCTION/);

    expect(() =>
      assertProductionEmailConfig({
        NODE_ENV: "production",
        EMAIL_PROVIDER: "console",
        ALLOW_CONSOLE_EMAIL_IN_PROD: "true",
      }),
    ).not.toThrow();

    expect(() =>
      assertProductionEmailConfig({
        NODE_ENV: "production",
        EMAIL_PROVIDER: "smtp",
      }),
    ).not.toThrow();
  });
});
