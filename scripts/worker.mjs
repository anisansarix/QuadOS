import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local", override: false, quiet: true });

if (!process.env.DATABASE_URL) {
  console.error("Missing DATABASE_URL (runtime quados_app connection) for QuadOS worker.");
  process.exit(1);
}

// Standalone worker entrypoint is not bundled separately in v1.0.x.
// Run background jobs in-process by setting JOBS_IN_PROCESS=true on the standalone Next.js server.
console.error(
  "Separate standalone worker entrypoint is not bundled in this release. Enable JOBS_IN_PROCESS=true on the standalone Next.js server to run pg-boss workers.",
);
process.exit(1);
