import { config as loadEnv } from "dotenv";
import { defineConfig } from "drizzle-kit";

// Load local overrides without clobbering explicit environment variables
loadEnv({ path: ".env.local", override: false, quiet: true });

const migrationUrl =
  process.env.DATABASE_MIGRATION_URL ?? process.env.TEST_DATABASE_MIGRATION_URL ?? "";

export default defineConfig({
  schema: "./src/server/db/schema/index.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: migrationUrl,
  },
  strict: true,
  verbose: true,
});
