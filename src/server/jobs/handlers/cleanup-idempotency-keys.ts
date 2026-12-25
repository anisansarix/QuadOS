import { sql } from "drizzle-orm";

import { logger } from "@/lib/logger";
import { getDb } from "@/server/db";

/**
 * Executes the locked-down `SECURITY DEFINER` function owned by `quados_migrator`
 * to prune expired rows from `public.idempotency_keys` without granting `quados_app`
 * cross-tenant RLS bypass on any table.
 */
export async function runIdempotencyKeysCleanup(): Promise<{ deletedCount: number }> {
  const result = await getDb().execute(
    sql`SELECT public.prune_expired_idempotency_keys() AS deleted_count`,
  );
  const raw = (result.rows[0] as { deleted_count?: number | string } | undefined)?.deleted_count;
  const deletedCount = Number(raw ?? 0);
  logger.info(
    { event: "job.cleanup_idempotency_keys.completed", deletedCount },
    "Pruned expired idempotency keys",
  );
  return { deletedCount };
}
