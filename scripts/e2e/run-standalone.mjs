import { spawn } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import path from "node:path";
import { config as loadEnv } from "dotenv";

// Load test environment strictly (never use quados_dev for E2E smoke tests)
loadEnv({ path: ".env.test.local", override: false, quiet: true });

const rootDir = process.cwd();
const standaloneDir = path.join(rootDir, ".next", "standalone");
const serverEntry = path.join(standaloneDir, "server.js");

if (!existsSync(serverEntry)) {
  console.error(
    "Missing .next/standalone/server.js. Run `npm run build` before `npm run test:e2e`.",
  );
  process.exit(1);
}

const staticSrc = path.join(rootDir, ".next", "static");
const staticDest = path.join(standaloneDir, ".next", "static");
if (existsSync(staticSrc)) {
  cpSync(staticSrc, staticDest, { recursive: true, force: true });
}

const publicSrc = path.join(rootDir, "public");
const publicDest = path.join(standaloneDir, "public");
if (existsSync(publicSrc)) {
  cpSync(publicSrc, publicDest, { recursive: true, force: true });
}

const testDbUrl = process.env.TEST_DATABASE_URL;
if (!testDbUrl) {
  console.error("Missing TEST_DATABASE_URL (set via .env.test.local or CI environment).");
  process.exit(1);
}

try {
  const parsed = new URL(testDbUrl);
  const dbName = parsed.pathname.replace(/^\//, "");
  if (!dbName.endsWith("_test")) {
    console.error(`Refusing to start E2E server against non-test database: "${dbName}"`);
    process.exit(1);
  }
} catch {
  console.error("TEST_DATABASE_URL is not a valid URL.");
  process.exit(1);
}

const host = process.env.E2E_HOST ?? "127.0.0.1";
const port = process.env.E2E_PORT ?? "3100";
const baseUrl = `http://${host}:${port}`;
const authSecret = process.env.BETTER_AUTH_SECRET;
if (!authSecret || authSecret.length < 32) {
  console.error("Missing BETTER_AUTH_SECRET (min 32 chars) in .env.test.local or CI environment.");
  process.exit(1);
}

const e2eStorageDir = path.join(rootDir, ".quados-storage", "e2e");

const child = spawn(process.execPath, [serverEntry], {
  cwd: standaloneDir,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "production",
    HOSTNAME: host,
    PORT: port,
    DATABASE_URL: testDbUrl,
    APP_URL: baseUrl,
    BETTER_AUTH_URL: baseUrl,
    BETTER_AUTH_SECRET: authSecret,
    TRUSTED_ORIGINS: baseUrl,
    JOBS_IN_PROCESS: "true",
    EMAIL_PROVIDER: "console",
    ALLOW_CONSOLE_EMAIL_IN_PROD: "true",
    STORAGE_PROVIDER: "local",
    STORAGE_LOCAL_DIR: e2eStorageDir,
  },
});

const shutdown = (signal) => {
  if (!child.killed) {
    child.kill(signal);
  }
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
