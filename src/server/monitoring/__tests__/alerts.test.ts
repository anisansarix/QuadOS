import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetOperationalAlertDedupe, sendOperationalAlert } from "@/server/monitoring/alerts";

describe("sendOperationalAlert", () => {
  beforeEach(() => {
    resetOperationalAlertDedupe();
  });

  it("formats Slack-compatible webhook payload and deduplicates repeats within 60s", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("ok", { status: 200 }));

    const first = await sendOperationalAlert(
      {
        severity: "error",
        category: "api_500",
        title: "TypeError",
        message: "Unhandled error",
        requestId: "req-1",
      },
      { fetchImpl: mockFetch, webhookUrl: "https://hooks.example.test/abc", nowMs: 1_000_000 },
    );
    expect(first).toEqual({ sentWebhook: true, sentEmail: false, deduplicated: false });
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const payload = JSON.parse(String(mockFetch.mock.calls[0]![1]?.body)) as {
      text: string;
      quados: { category: string; requestId: string };
    };
    expect(payload.text).toContain("[QuadOS][ERROR] api_500");
    expect(payload.quados.requestId).toBe("req-1");

    const second = await sendOperationalAlert(
      {
        severity: "error",
        category: "api_500",
        title: "TypeError",
        message: "Unhandled error",
        requestId: "req-2",
      },
      { fetchImpl: mockFetch, webhookUrl: "https://hooks.example.test/abc", nowMs: 1_020_000 },
    );
    expect(second.deduplicated).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const third = await sendOperationalAlert(
      {
        severity: "error",
        category: "api_500",
        title: "TypeError",
        message: "Unhandled error",
        requestId: "req-3",
      },
      { fetchImpl: mockFetch, webhookUrl: "https://hooks.example.test/abc", nowMs: 1_061_000 },
    );
    expect(third.deduplicated).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("never throws when webhook delivery fails", async () => {
    const failingFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error("network down"));
    const result = await sendOperationalAlert(
      {
        severity: "error",
        category: "job_failed",
        title: "send-invoice-email",
        message: "SMTP timeout",
      },
      { fetchImpl: failingFetch, webhookUrl: "https://hooks.example.test/abc" },
    );
    expect(result.sentWebhook).toBe(false);
  });
});
