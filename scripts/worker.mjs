import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local", override: false, quiet: true });

if (!process.env.DATABASE_URL) {
  console.error("Missing DATABASE_URL (runtime quados_app connection) for QuadOS worker.");
  process.exit(1);
}

// Keep runtime worker strictly on TypeScript execution via tsx if available, or compiled JS.
// For production standalone deployments, set JOBS_IN_PROCESS=true or invoke compiled worker.
console.error(
  "Run standalone worker with `npx tsx scripts/worker.ts` or enable JOBS_IN_PROCESS=true on Next.js server.",
);
process.exit(1);
