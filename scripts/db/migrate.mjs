import { config as loadEnv } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

const target = process.argv[2] === "test" ? "test" : "dev";
const envFile = target === "test" ? ".env.test.local" : ".env.local";
const urlVar = target === "test" ? "TEST_DATABASE_MIGRATION_URL" : "DATABASE_MIGRATION_URL";

loadEnv({ path: envFile, override: false, quiet: true });

const connectionString = process.env[urlVar];
if (!connectionString) {
  console.error(`Missing ${urlVar} (checked ${envFile} and process environment).`);
  process.exit(1);
}

const pool = new Pool({ connectionString, max: 1 });

try {
  const dbNameResult = await pool.query(
    "SELECT current_database() AS db_name, current_user AS role_name",
  );
  const row = dbNameResult.rows[0];
  const dbName = String(row?.db_name ?? "");
  const roleName = String(row?.role_name ?? "");

  if (target === "test" && !dbName.endsWith("_test")) {
    throw new Error(`Refusing to run test migrations against non-test database: ${dbName}`);
  }

  console.log(`Applying migrations to database="${dbName}" as role="${roleName}"...`);
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log(`Migrations applied cleanly to "${dbName}".`);
} finally {
  await pool.end();
}
