import { z } from "zod";

/**
 * Normalize blank/whitespace-only strings (e.g., from Docker Compose `${VAR:-}`)
 * to `undefined` for optional or defaulted environment variables while preserving
 * strict validation for non-empty values.
 */
function emptyToUndefined<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (val) => (typeof val === "string" && val.trim() === "" ? undefined : val),
    schema,
  );
}

const optionalNonEmpty = () => emptyToUndefined(z.string().min(1).optional());
const optionalUrl = () => emptyToUndefined(z.string().url().optional());
const defaultedBool = (fallback: "true" | "false" = "false") =>
  emptyToUndefined(
    z
      .enum(["true", "false"])
      .default(fallback)
      .transform((v) => v === "true"),
  );

const envSchema = z.object({
  NODE_ENV: emptyToUndefined(z.enum(["development", "test", "production"]).default("development")),
  APP_URL: emptyToUndefined(z.string().url().default("http://localhost:3000")),
  TZ: emptyToUndefined(z.string().min(1).default("UTC")),
  DISPLAY_TIMEZONE: emptyToUndefined(z.string().min(1).default("Asia/Kolkata")),
  LOG_LEVEL: emptyToUndefined(
    z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  ),
  DB_POOL_MAX: emptyToUndefined(z.coerce.number().int().positive().max(100).default(10)),
  // Required-when-provided secrets/URLs: do NOT coerce "" -> undefined so empty strings fail closed.
  DATABASE_URL: z.string().min(1).optional(),
  DATABASE_MIGRATION_URL: optionalNonEmpty(),
  TEST_DATABASE_URL: optionalNonEmpty(),
  TEST_DATABASE_MIGRATION_URL: optionalNonEmpty(),
  BETTER_AUTH_SECRET: z.string().min(32).optional(),
  BETTER_AUTH_URL: optionalUrl(),
  TRUSTED_ORIGINS: optionalNonEmpty(),
  AUTH_ALLOW_PUBLIC_SIGNUP: defaultedBool("true"),
  AUTH_REQUIRE_EMAIL_VERIFICATION: defaultedBool("false"),
  STORAGE_PROVIDER: emptyToUndefined(z.enum(["local", "s3"]).default("local")),
  STORAGE_LOCAL_DIR: emptyToUndefined(z.string().min(1).default(".quados-storage")),
  S3_BUCKET: optionalNonEmpty(),
  S3_REGION: emptyToUndefined(z.string().min(1).default("auto")),
  S3_ENDPOINT: optionalUrl(),
  S3_ACCESS_KEY_ID: optionalNonEmpty(),
  S3_SECRET_ACCESS_KEY: optionalNonEmpty(),
  S3_FORCE_PATH_STYLE: defaultedBool("false"),
  EMAIL_PROVIDER: emptyToUndefined(z.enum(["console", "smtp", "resend"]).default("console")),
  ALLOW_CONSOLE_EMAIL_IN_PROD: defaultedBool("false"),
  EMAIL_FROM: emptyToUndefined(z.string().min(1).default("noreply@quados.local")),
  SMTP_HOST: optionalNonEmpty(),
  SMTP_PORT: emptyToUndefined(z.coerce.number().int().positive().max(65535).optional()),
  SMTP_SECURE: defaultedBool("false"),
  SMTP_USER: optionalNonEmpty(),
  SMTP_PASS: optionalNonEmpty(),
  RESEND_API_KEY: optionalNonEmpty(),
  JOBS_IN_PROCESS: defaultedBool("false"),
  TRUST_PROXY_HOPS: emptyToUndefined(z.coerce.number().int().min(0).max(5).default(0)),
  ALERT_WEBHOOK_URL: optionalUrl(),
  ALERT_EMAIL_TO: optionalNonEmpty(),
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

export const env: AppEnv = parseEnv(process.env);
