import { z } from "zod";

import { ValidationError } from "@/server/http/errors";

const uuidSchema = z.string().uuid();

/**
 * Build a strict tenant-scoped object storage key:
 *   `orgs/<organizationId>/<relativeKey>`
 *
 * Rejects path traversal (`..`), leading slashes, backslashes, null bytes,
 * and empty segments so neither local disk nor S3 adapters can escape tenant isolation.
 */
export function buildTenantStorageKey(organizationId: string, relativeKey: string): string {
  const parsedOrg = uuidSchema.safeParse(organizationId);
  if (!parsedOrg.success) {
    throw new ValidationError("Invalid organizationId for storage key");
  }

  if (typeof relativeKey !== "string" || relativeKey.trim().length === 0) {
    throw new ValidationError("Storage relativeKey must be a non-empty string");
  }
  if (relativeKey.includes("\0")) {
    throw new ValidationError("Storage relativeKey must not contain null bytes");
  }
  if (relativeKey.includes("\\")) {
    throw new ValidationError("Storage relativeKey must not contain backslashes");
  }
  if (relativeKey.startsWith("/")) {
    throw new ValidationError("Storage relativeKey must not be an absolute path");
  }

  const segments = relativeKey.split("/").filter((s) => s.length > 0);
  if (segments.length === 0) {
    throw new ValidationError("Storage relativeKey must contain at least one path segment");
  }
  for (const seg of segments) {
    if (seg === "." || seg === "..") {
      throw new ValidationError("Storage relativeKey must not contain path traversal segments");
    }
    if (!/^[A-Za-z0-9._-]+$/.test(seg)) {
      throw new ValidationError(`Invalid character in storage key segment: ${seg}`);
    }
  }

  return `orgs/${parsedOrg.data}/${segments.join("/")}`;
}
