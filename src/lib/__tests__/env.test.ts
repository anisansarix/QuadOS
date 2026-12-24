import { describe, expect, it } from "vitest";

import { parseEnv } from "@/lib/env";

describe("Environment parser (Docker Compose empty-string parity)", () => {
  it("normalizes empty-string optional env vars from Docker Compose `${VAR:-}` cleanly", () => {
    const parsed = parseEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://quados_app:pw@postgres:5432/quados",
      BETTER_AUTH_SECRET: "a".repeat(32),
      APP_URL: "http://127.0.0.1:3000",
      BETTER_AUTH_URL: "http://127.0.0.1:3000",
      STORAGE_PROVIDER: "local",
      STORAGE_LOCAL_DIR: "/app/.quados-storage",
      S3_BUCKET: "",
      S3_REGION: "",
      S3_ENDPOINT: "",
      S3_ACCESS_KEY_ID: "",
      S3_SECRET_ACCESS_KEY: "",
      S3_FORCE_PATH_STYLE: "",
      EMAIL_PROVIDER: "console",
      EMAIL_FROM: "",
      SMTP_HOST: "",
      SMTP_PORT: "",
      SMTP_SECURE: "",
      SMTP_USER: "",
      SMTP_PASS: "",
      RESEND_API_KEY: "",
      TRUSTED_ORIGINS: "",
      JOBS_IN_PROCESS: "true",
    });

    expect(parsed.STORAGE_PROVIDER).toBe("local");
    expect(parsed.S3_BUCKET).toBeUndefined();
    expect(parsed.S3_REGION).toBe("auto");
    expect(parsed.S3_ENDPOINT).toBeUndefined();
    expect(parsed.S3_ACCESS_KEY_ID).toBeUndefined();
    expect(parsed.S3_SECRET_ACCESS_KEY).toBeUndefined();
    expect(parsed.S3_FORCE_PATH_STYLE).toBe(false);
    expect(parsed.EMAIL_PROVIDER).toBe("console");
    expect(parsed.EMAIL_FROM).toBe("noreply@quados.local");
    expect(parsed.SMTP_HOST).toBeUndefined();
    expect(parsed.SMTP_PORT).toBeUndefined();
    expect(parsed.SMTP_SECURE).toBe(false);
    expect(parsed.SMTP_USER).toBeUndefined();
    expect(parsed.SMTP_PASS).toBeUndefined();
    expect(parsed.RESEND_API_KEY).toBeUndefined();
    expect(parsed.TRUSTED_ORIGINS).toBeUndefined();
    expect(parsed.JOBS_IN_PROCESS).toBe(true);
  });

  it("still rejects non-empty invalid URLs", () => {
    expect(() =>
      parseEnv({
        S3_ENDPOINT: "not-a-url",
      }),
    ).toThrow(/Invalid environment configuration:.*S3_ENDPOINT/);
  });

  it("still fails closed when DATABASE_URL or BETTER_AUTH_SECRET is explicitly empty", () => {
    expect(() => parseEnv({ DATABASE_URL: "" })).toThrow(
      /Invalid environment configuration:.*DATABASE_URL/,
    );
    expect(() => parseEnv({ BETTER_AUTH_SECRET: "" })).toThrow(
      /Invalid environment configuration:.*BETTER_AUTH_SECRET/,
    );
  });
});
