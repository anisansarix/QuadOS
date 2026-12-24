import { describe, expect, it } from "vitest";

import { createIdempotencyKeyTracker } from "@/lib/idempotency-client";

describe("createIdempotencyKeyTracker", () => {
  it("reuses identical key on repeated retries of the same fingerprint", () => {
    let seq = 0;
    const tracker = createIdempotencyKeyTracker(() => `key-${++seq}`);

    const first = tracker.getKey('{"action":"post","id":"inv-1"}');
    const retry = tracker.getKey('{"action":"post","id":"inv-1"}');
    expect(first).toBe("key-1");
    expect(retry).toBe("key-1");
  });

  it("rotates key when fingerprint changes or after reset()", () => {
    let seq = 0;
    const tracker = createIdempotencyKeyTracker(() => `key-${++seq}`);

    const k1 = tracker.getKey('{"action":"receipt","amount":"100"}');
    const k2 = tracker.getKey('{"action":"receipt","amount":"200"}');
    expect(k1).toBe("key-1");
    expect(k2).toBe("key-2");

    tracker.reset();
    const k3 = tracker.getKey('{"action":"receipt","amount":"200"}');
    expect(k3).toBe("key-3");
  });
});
