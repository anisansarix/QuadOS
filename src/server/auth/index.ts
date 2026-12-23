import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";

import { getDb } from "@/server/db";
import * as schema from "@/server/db/schema";

const authSchema = {
  auth_users: schema.authUsers,
  auth_sessions: schema.authSessions,
  auth_accounts: schema.authAccounts,
  auth_verifications: schema.authVerifications,
};

function getAuthSecret(): string | undefined {
  return process.env.BETTER_AUTH_SECRET;
}

function getAuthBaseUrl(): string {
  return process.env.BETTER_AUTH_URL ?? process.env.APP_URL ?? "http://127.0.0.1:3000";
}

function getTrustedOrigins(): string[] {
  const baseUrl = getAuthBaseUrl();
  const configured = (process.env.TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  return Array.from(new Set([baseUrl, ...configured]));
}

export function createAuth(database = getDb()) {
  const secret = getAuthSecret();
  if (!secret || secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be set to a string of at least 32 characters.");
  }

  return betterAuth({
    secret,
    baseURL: getAuthBaseUrl(),
    trustedOrigins: getTrustedOrigins(),
    database: drizzleAdapter(database, {
      provider: "pg",
      schema: authSchema,
    }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
    },
    user: {
      modelName: "auth_users",
    },
    session: {
      modelName: "auth_sessions",
      additionalFields: {
        activeOrganizationId: {
          type: "string",
          required: false,
        },
      },
    },
    account: {
      modelName: "auth_accounts",
    },
    verification: {
      modelName: "auth_verifications",
    },
    advanced: {
      database: {
        generateId: "uuid",
      },
    },
    // `nextCookies()` must be the last plugin in the plugins array.
    plugins: [nextCookies()],
  });
}

let authInstance: ReturnType<typeof createAuth> | null = null;

export function getAuth() {
  if (!authInstance) {
    authInstance = createAuth();
  }
  return authInstance;
}
