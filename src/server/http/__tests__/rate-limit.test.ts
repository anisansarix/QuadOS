import { describe, expect, it } from "vitest";

import { handleApiError } from "@/server/http/api";
import { RateLimitError } from "@/server/http/errors";
import { extractClientIp, InMemoryRateLimitStore, RateLimiter } from "@/server/http/rate-limit";

describe("Server-side rate limiter & safe API error mapping", () => {
  it("allows requests within limit and decrements remaining quota", () => {
    const now = 1_000_000;
    const limiter = new RateLimiter(new InMemoryRateLimitStore(100), () => now);

    const first = limiter.check("pdf:org1:user1", 3, 60_000);
    const second = limiter.check("pdf:org1:user1", 3, 60_000);
    const third = limiter.check("pdf:org1:user1", 3, 60_000);

    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(2);
    expect(second.remaining).toBe(1);
    expect(third.remaining).toBe(0);
  });

  it("throws RateLimitError (429) with positive retryAfterSeconds when exceeding limit", () => {
    const now = 1_000_000;
    const limiter = new RateLimiter(new InMemoryRateLimitStore(100), () => now);

    limiter.check("export:org1:user1", 1, 30_000);
    let caught: unknown;
    try {
      limiter.check("export:org1:user1", 1, 30_000);
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(RateLimitError);
    const rle = caught as RateLimitError;
    expect(rle.statusCode).toBe(429);
    expect(rle.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(rle.retryAfterSeconds).toBe(30);
  });

  it("resets quota cleanly after window expiration", () => {
    let now = 1_000_000;
    const limiter = new RateLimiter(new InMemoryRateLimitStore(100), () => now);

    limiter.check("post:org1:user1", 1, 10_000);
    expect(() => limiter.check("post:org1:user1", 1, 10_000)).toThrow(RateLimitError);

    now += 10_001;
    const afterReset = limiter.check("post:org1:user1", 1, 10_000);
    expect(afterReset.allowed).toBe(true);
    expect(afterReset.remaining).toBe(0);
  });

  it("isolates distinct tenant/user keys", () => {
    const limiter = new RateLimiter(new InMemoryRateLimitStore(100), () => 1_000_000);

    limiter.check("pdf:orgA:u1", 1, 60_000);
    expect(() => limiter.check("pdf:orgA:u1", 1, 60_000)).toThrow(RateLimitError);

    const orgB = limiter.check("pdf:orgB:u1", 1, 60_000);
    expect(orgB.allowed).toBe(true);
  });

  it("evicts stale/oldest buckets to bound memory usage", () => {
    let now = 1_000_000;
    const store = new InMemoryRateLimitStore(100);
    const limiter = new RateLimiter(store, () => now);

    for (let i = 0; i < 150; i += 1) {
      limiter.check(`bucket:key-${i}`, 5, 1_000);
    }
    expect(limiter.size).toBeLessThanOrEqual(100);

    now += 2_000;
    limiter.check("bucket:fresh", 5, 60_000);
    expect(limiter.size).toBe(1);
  });

  it("serializes RateLimitError to HTTP 429 with Retry-After and masks unexpected 500 errors", async () => {
    const rleRes = handleApiError(
      new RateLimitError({
        limit: 10,
        remaining: 0,
        resetAtMs: 1_030_000,
        retryAfterSeconds: 15,
      }),
      "req-429-test",
    );
    expect(rleRes.status).toBe(429);
    expect(rleRes.headers.get("Retry-After")).toBe("15");
    expect(rleRes.headers.get("X-RateLimit-Limit")).toBe("10");
    expect(rleRes.headers.get("x-request-id")).toBe("req-429-test");

    const rleBody = (await rleRes.json()) as { error: { code: string }; requestId: string };
    expect(rleBody.error.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(rleBody.requestId).toBe("req-429-test");

    const errRes = handleApiError(
      new Error("SELECT password FROM auth_users WHERE secret = 'xyz'"),
      "req-500-test",
    );
    expect(errRes.status).toBe(500);
    expect(errRes.headers.get("x-request-id")).toBe("req-500-test");
    const rawText = await errRes.text();
    expect(rawText).toContain("Internal server error");
    expect(rawText).not.toContain("SELECT password");
    expect(rawText).not.toContain("auth_users");
  });

  it("ignores spoofed X-Forwarded-For unless trustProxyHops is explicitly enabled", () => {
    const req = new Request("http://127.0.0.1:3000/api/v1/health", {
      headers: { "x-forwarded-for": "1.2.3.4, 198.51.100.7" },
    });
    expect(extractClientIp(req, 0)).toBe("direct");
    expect(extractClientIp(req, 1)).toBe("198.51.100.7");
    expect(extractClientIp(req, 2)).toBe("1.2.3.4");
  });
});
