import { PgBoss } from "pg-boss";

import { logger } from "@/lib/logger";

export const JOB_QUEUES = {
  SEND_INVOICE_EMAIL: "quados.send-invoice-email",
  CLEANUP_IDEMPOTENCY_KEYS: "quados.cleanup-idempotency-keys",
} as const;

let singletonBoss: PgBoss | null = null;
let startPromise: Promise<PgBoss> | null = null;

function resolveRuntimeDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is required to start the pg-boss runtime queue (quados_app).");
  }
  return url;
}

/**
 * Returns a started singleton `PgBoss` instance strictly connected as `quados_app`
 * (`migrate: false`, `createSchema: false`). Schema DDL is owned by `scripts/db/migrate.mjs`.
 */
export async function getJobQueue(): Promise<PgBoss> {
  if (singletonBoss) {
    return singletonBoss;
  }
  if (startPromise) {
    return startPromise;
  }

  startPromise = (async () => {
    const boss = new PgBoss({
      connectionString: resolveRuntimeDatabaseUrl(),
      schema: "pgboss",
      migrate: false,
      createSchema: false,
      max: 4,
    });

    boss.on("error", (err) => {
      logger.error({ err, event: "pgboss.error" }, "pg-boss background queue error");
    });

    await boss.start();
    singletonBoss = boss;
    return boss;
  })();

  try {
    return await startPromise;
  } finally {
    startPromise = null;
  }
}

export async function stopJobQueue(): Promise<void> {
  if (startPromise) {
    try {
      await startPromise;
    } catch {
      // Ignore start failure during shutdown
    }
  }
  if (!singletonBoss) return;
  const boss = singletonBoss;
  singletonBoss = null;
  await boss.stop({ graceful: true, timeout: 10_000 });
}
