import { describe, expect, it } from "vitest";

import { buildContentSecurityPolicy } from "@/server/http/csp";

describe("buildContentSecurityPolicy", () => {
  it("uses per-request nonce and strict-dynamic in production without unsafe-inline/eval in script-src", () => {
    const csp = buildContentSecurityPolicy({ nonce: "abc123NONCE==", isDev: false });
    const scriptSrc = csp
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("script-src "));
    expect(scriptSrc).toBe("script-src 'self' 'nonce-abc123NONCE==' 'strict-dynamic'");
    expect(scriptSrc).not.toContain("'unsafe-inline'");
    expect(scriptSrc).not.toContain("'unsafe-eval'");
  });

  it("allows unsafe-eval in development while keeping nonce", () => {
    const csp = buildContentSecurityPolicy({ nonce: "devNonce==", isDev: true });
    expect(csp).toContain("'nonce-devNonce=='");
    expect(csp).toContain("'unsafe-eval'");
  });
});
