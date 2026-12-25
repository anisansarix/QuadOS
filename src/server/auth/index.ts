import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";

import { getDb } from "@/server/db";
import * as schema from "@/server/db/schema";
import { getEmailProvider, type EmailProvider } from "@/server/email";
import { logger } from "@/lib/logger";

const authSchema = {
  auth_users: schema.authUsers,
  auth_sessions: schema.authSessions,
  auth_accounts: schema.authAccounts,
  auth_verifications: schema.authVerifications,
  auth_two_factors: schema.authTwoFactors,
};

function getAuthSecret(): string | undefined {
  return process.env.BETTER_AUTH_SECRET;
}

export function getAuthBaseUrl(): string {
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

export interface CreateAuthOptions {
  requireEmailVerification?: boolean;
  emailProvider?: EmailProvider;
}

export function createAuth(database = getDb(), options?: CreateAuthOptions) {
  const secret = getAuthSecret();
  if (!secret || secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be set to a string of at least 32 characters.");
  }

  const requireEmailVerification =
    options?.requireEmailVerification ?? process.env.AUTH_REQUIRE_EMAIL_VERIFICATION === "true";

  const resolveEmailProvider = () => options?.emailProvider ?? getEmailProvider();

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
      requireEmailVerification,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url, token }) => {
        const resetUrl =
          url && url.startsWith("http")
            ? url
            : `${getAuthBaseUrl().replace(/\/+$/, "")}/reset-password?token=${encodeURIComponent(token)}`;
        try {
          await resolveEmailProvider().sendEmail({
            to: user.email,
            subject: "Reset your QuadOS password",
            text: [
              `Hi ${user.name},`,
              "",
              "We received a request to reset your QuadOS password.",
              `Reset your password using the link below:`,
              resetUrl,
              "",
              "If you did not request this, you can safely ignore this email.",
            ].join("\n"),
          });
        } catch (err) {
          logger.error(
            { err, event: "auth.reset_password_email_failed" },
            "Failed to send password reset email",
          );
        }
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        try {
          await resolveEmailProvider().sendEmail({
            to: user.email,
            subject: "Verify your QuadOS email address",
            text: [
              `Hi ${user.name},`,
              "",
              "Please verify your email address for your QuadOS account:",
              url,
              "",
              "If you did not create this account, you can safely ignore this email.",
            ].join("\n"),
          });
        } catch (err) {
          logger.error(
            { err, event: "auth.verification_email_failed" },
            "Failed to send verification email",
          );
        }
      },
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
    plugins: [
      twoFactor({
        issuer: "QuadOS",
        schema: {
          twoFactor: {
            modelName: "auth_two_factors",
          },
        },
      }),
      nextCookies(),
    ],
  });
}

let authInstance: ReturnType<typeof createAuth> | null = null;

export function getAuth() {
  if (!authInstance) {
    authInstance = createAuth();
  }
  return authInstance;
}
