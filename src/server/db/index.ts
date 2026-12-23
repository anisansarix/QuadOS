import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { env } from "@/lib/env";
import * as schema from "@/server/db/schema";
import { createTenantTxRunner, type AppDatabase } from "@/server/db/tenant";

let poolInstance: Pool | null = null;
let dbInstance: AppDatabase | null = null;

function requireDatabaseUrl(): string {
  const url = process.env.DATABASE_URL ?? env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not configured for runtime database access");
  }
  return url;
}

export function getDbPool(): Pool {
  if (!poolInstance) {
    poolInstance = new Pool({
      connectionString: requireDatabaseUrl(),
      max: env.DB_POOL_MAX,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }
  return poolInstance;
}

export function getDb(): AppDatabase {
  if (!dbInstance) {
    dbInstance = drizzle(getDbPool(), { schema });
  }
  return dbInstance;
}

/** Convenience runner bound to the runtime `quados_app` database pool. */
export const withTenantTx = createTenantTxRunner(
  new Proxy({} as AppDatabase, {
    get(_target, prop) {
      const db = getDb();
      const value = db[prop as keyof AppDatabase];
      return typeof value === "function" ? value.bind(db) : value;
    },
  }),
);

export async function closeDbPool(): Promise<void> {
  if (poolInstance) {
    const activePool = poolInstance;
    poolInstance = null;
    dbInstance = null;
    await activePool.end();
  }
}
