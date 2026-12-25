/**
 * Extracts the Base32 `secret` query parameter from an `otpauth://totp/...` URI.
 */
export function extractTotpSecret(totpUri: string): string | null {
  try {
    const parsed = new URL(totpUri);
    const secret = parsed.searchParams.get("secret")?.trim();
    return secret && secret.length > 0 ? secret : null;
  } catch {
    return null;
  }
}

/**
 * Validates that a redirect `next` target is a safe relative in-app path.
 */
export function sanitizeNextPath(raw: string | null | undefined, fallback = "/app"): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  return trimmed;
}
