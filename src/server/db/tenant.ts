import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { z } from "zod";

import type * as schema from "@/server/db/schema";

const organizationIdSchema = z.string().uuid();

export type AppDatabase = NodePgDatabase<typeof schema>;
export type TenantTransaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

export function createTenantTxRunner(dbInstance: AppDatabase) {
  return async function withTenantTx<T>(
    organizationId: string,
    fn: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    const parsed = organizationIdSchema.safeParse(organizationId);
    if (!parsed.success) {
      throw new Error("Invalid organizationId: must be a valid UUID");
    }

    return dbInstance.transaction(async (tx) => {
      // Transaction-scoped (SET LOCAL equivalent) so context never leaks across pooled connections
      await tx.execute(sql`SELECT set_config('app.current_organization_id', ${parsed.data}, true)`);
      return fn(tx);
    });
  };
}
