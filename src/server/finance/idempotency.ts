import crypto from "node:crypto";
import { and, eq } from "drizzle-orm";

import { idempotencyKeys } from "@/server/db/schema";
import type { TenantTransaction } from "@/server/db/tenant";
import { ConflictError } from "@/server/http/errors";

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = canonicalize((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function hashIdempotencyPayload(payload: unknown): string {
  return crypto
    .createHash("sha256")
    .update(JSON.stringify(canonicalize(payload)))
    .digest("hex");
}

export interface IdempotencyParams<T> {
  organizationId: string;
  operation: string;
  idempotencyKey: string;
  payload: unknown;
  responseStatus?: number;
  ttlHours?: number;
  execute: () => Promise<{ result: T; resourceId?: string }>;
}

/**
 * Execute a financial/mutation operation once per `(organizationId, operation, idempotencyKey)`.
 * Replays return the stored result with `replayed: true`. Reusing a key with a different
 * payload throws `ConflictError("IDEMPOTENCY_KEY_PAYLOAD_MISMATCH")`.
 */
export async function withIdempotency<T>(
  tx: TenantTransaction,
  params: IdempotencyParams<T>,
): Promise<{ replayed: boolean; result: T }> {
  const key = params.idempotencyKey.trim();
  if (!key) {
    throw new Error("Idempotency key must be non-empty");
  }

  const requestHash = hashIdempotencyPayload(params.payload);
  const expiresAt = new Date(Date.now() + (params.ttlHours ?? 24) * 60 * 60 * 1000);

  const inserted = await tx
    .insert(idempotencyKeys)
    .values({
      organizationId: params.organizationId,
      operation: params.operation,
      idempotencyKey: key,
      requestHash,
      status: "IN_PROGRESS",
      expiresAt,
    })
    .onConflictDoNothing()
    .returning({ id: idempotencyKeys.id });

  let recordId: string;
  if (inserted.length === 0) {
    const [existing] = await tx
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.organizationId, params.organizationId),
          eq(idempotencyKeys.operation, params.operation),
          eq(idempotencyKeys.idempotencyKey, key),
        ),
      )
      .for("update")
      .limit(1);

    if (!existing) {
      throw new ConflictError("IDEMPOTENCY_KEY_CONFLICT");
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      await tx
        .delete(idempotencyKeys)
        .where(
          and(
            eq(idempotencyKeys.organizationId, params.organizationId),
            eq(idempotencyKeys.id, existing.id),
          ),
        );
      const [replaced] = await tx
        .insert(idempotencyKeys)
        .values({
          organizationId: params.organizationId,
          operation: params.operation,
          idempotencyKey: key,
          requestHash,
          status: "IN_PROGRESS",
          expiresAt,
        })
        .returning({ id: idempotencyKeys.id });
      recordId = replaced!.id;
    } else {
      if (existing.requestHash !== requestHash) {
        throw new ConflictError("IDEMPOTENCY_KEY_PAYLOAD_MISMATCH");
      }
      if (existing.status === "COMPLETED") {
        return { replayed: true, result: existing.responseBody as T };
      }
      throw new ConflictError("Request with this idempotency key is already in progress");
    }
  } else {
    recordId = inserted[0]!.id;
  }

  const { result, resourceId } = await params.execute();

  await tx
    .update(idempotencyKeys)
    .set({
      status: "COMPLETED",
      responseStatus: params.responseStatus ?? 200,
      responseBody: result as Record<string, unknown>,
      resourceId: resourceId ?? null,
    })
    .where(
      and(
        eq(idempotencyKeys.organizationId, params.organizationId),
        eq(idempotencyKeys.id, recordId),
      ),
    );

  return { replayed: false, result };
}
