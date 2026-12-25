import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { z } from "zod";

import type * as schema from "@/server/db/schema";

const uuidSchema = z.string().uuid();
const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/, "Invalid token hash format");

export type AppDatabase = NodePgDatabase<typeof schema>;
export type TenantTransaction = Parameters<Parameters<AppDatabase["transaction"]>[0]>[0];

export interface TenantTxOptions {
  userId?: string;
}

export function createTenantTxRunner(dbInstance: AppDatabase) {
  return async function withTenantTx<T>(
    organizationId: string,
    fn: (tx: TenantTransaction) => Promise<T>,
    options?: TenantTxOptions,
  ): Promise<T> {
    const parsedOrg = uuidSchema.safeParse(organizationId);
    if (!parsedOrg.success) {
      throw new Error("Invalid organizationId: must be a valid UUID");
    }

    let validatedUserId: string | undefined;
    if (options?.userId !== undefined) {
      const parsedUser = uuidSchema.safeParse(options.userId);
      if (!parsedUser.success) {
        throw new Error("Invalid userId: must be a valid UUID");
      }
      validatedUserId = parsedUser.data;
    }

    return dbInstance.transaction(async (tx) => {
      // Transaction-scoped (SET LOCAL equivalent) so context never leaks across pooled connections
      await tx.execute(
        sql`SELECT set_config('app.current_organization_id', ${parsedOrg.data}, true)`,
      );
      if (validatedUserId) {
        await tx.execute(sql`SELECT set_config('app.current_user_id', ${validatedUserId}, true)`);
      }
      return fn(tx);
    });
  };
}

export function createUserContextTxRunner(dbInstance: AppDatabase) {
  return async function withUserContextTx<T>(
    userId: string,
    fn: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    const parsedUser = uuidSchema.safeParse(userId);
    if (!parsedUser.success) {
      throw new Error("Invalid userId: must be a valid UUID");
    }

    return dbInstance.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.current_user_id', ${parsedUser.data}, true)`);
      return fn(tx);
    });
  };
}

export function createInvitationTokenTxRunner(dbInstance: AppDatabase) {
  return async function withInvitationTokenTx<T>(
    tokenHash: string,
    fn: (tx: TenantTransaction) => Promise<T>,
  ): Promise<T> {
    const parsedHash = sha256HexSchema.safeParse(tokenHash);
    if (!parsedHash.success) {
      throw new Error("Invalid invitation token hash: must be a 64-char hex SHA-256 digest");
    }

    return dbInstance.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT set_config('app.current_invitation_token_hash', ${parsedHash.data}, true)`,
      );
      return fn(tx);
    });
  };
}
