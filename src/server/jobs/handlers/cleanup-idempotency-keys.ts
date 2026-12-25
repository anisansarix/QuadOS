import { sql } from "drizzle-orm";

import { logger } from "@/lib/logger";
import { getDb } from "@/server/db";
import { sendOperationalAlert } from "@/server/monitoring/alerts";

/**
 * Executes the locked-down `SECURITY DEFINER` function owned by `quados_migrator`
 * to prune expired rows from `public.idempotency_keys` without granting `quados_app`
 * cross-tenant RLS bypass on any table.
 */
export async function runIdempotencyKeysCleanup(): Promise<{ deletedCount: number }> {
  try {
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
  } catch (err) {
    logger.error(
      { err, event: "job.cleanup_idempotency_keys.failed" },
      "Failed to prune expired idempotency keys",
    );
    void sendOperationalAlert({
      severity: "error",
      category: "job_failed",
      title: "cleanup-idempotency-keys",
      message: err instanceof Error ? err.message.slice(0, 300) : "Unknown cleanup error",
    });
    throw err;
  }
}
