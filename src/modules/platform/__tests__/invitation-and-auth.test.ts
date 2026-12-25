import { describe, expect, it } from "vitest";

import { extractTotpSecret, sanitizeNextPath } from "@/lib/auth-helpers";
import { createInvitationSchema } from "@/modules/platform/schemas";

describe("B4/B5 invitation & auth helpers", () => {
  it("normalizes invitation email and enforces expiry bounds", () => {
    const parsed = createInvitationSchema.parse({
      email: "  New.User@Example.IN ",
      roleId: "11111111-1111-4111-8111-111111111111",
    });
    expect(parsed.email).toBe("new.user@example.in");
    expect(parsed.expiresInDays).toBe(7);

    expect(
      createInvitationSchema.safeParse({
        email: "ok@example.in",
        roleId: "11111111-1111-4111-8111-111111111111",
        expiresInDays: 0,
      }).success,
    ).toBe(false);

    expect(
      createInvitationSchema.safeParse({
        email: "ok@example.in",
        roleId: "11111111-1111-4111-8111-111111111111",
        expiresInDays: 31,
      }).success,
    ).toBe(false);
  });

  it("extracts Base32 secret from otpauth URI", () => {
    const uri = "otpauth://totp/QuadOS:owner%40example.in?secret=JBSWY3DPEHPK3PXP&issuer=QuadOS";
    expect(extractTotpSecret(uri)).toBe("JBSWY3DPEHPK3PXP");
    expect(extractTotpSecret("not-a-uri")).toBeNull();
    expect(extractTotpSecret("otpauth://totp/QuadOS:owner%40example.in?issuer=QuadOS")).toBeNull();
  });

  it("sanitizes relative next redirects and blocks open redirects", () => {
    expect(sanitizeNextPath("/invite/abc123")).toBe("/invite/abc123");
    expect(sanitizeNextPath("/app/settings/security")).toBe("/app/settings/security");
    expect(sanitizeNextPath("//evil.example")).toBe("/app");
    expect(sanitizeNextPath("https://evil.example")).toBe("/app");
    expect(sanitizeNextPath("/\\evil")).toBe("/app");
    expect(sanitizeNextPath(null)).toBe("/app");
  });
});
