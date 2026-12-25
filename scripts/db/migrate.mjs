import { config as loadEnv } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { PgBoss } from "pg-boss";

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

  // Bootstrap pg-boss schema as quados_migrator (idempotent) and grant runtime privileges to quados_app
  console.log(`Bootstrapping pg-boss schema ("pgboss") in "${dbName}"...`);
  const boss = new PgBoss({
    connectionString,
    schema: "pgboss",
    migrate: true,
    createSchema: true,
    max: 2,
  });
  try {
    await boss.start();
    // Ensure default QuadOS queues exist so quados_app never needs DDL
    await boss.createQueue("quados.send-invoice-email", {
      retryLimit: 3,
      retryBackoff: true,
    });
    await boss.createQueue("quados.cleanup-idempotency-keys", {
      retryLimit: 2,
      retryBackoff: true,
    });
  } finally {
    await boss.stop({ graceful: false });
  }

  await pool.query(`
    GRANT USAGE ON SCHEMA "pgboss" TO "quados_app";
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "pgboss" TO "quados_app";
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA "pgboss" TO "quados_app";
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA "pgboss" TO "quados_app";
    ALTER DEFAULT PRIVILEGES FOR ROLE "quados_migrator" IN SCHEMA "pgboss"
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "quados_app";
    ALTER DEFAULT PRIVILEGES FOR ROLE "quados_migrator" IN SCHEMA "pgboss"
      GRANT USAGE, SELECT ON SEQUENCES TO "quados_app";
    ALTER DEFAULT PRIVILEGES FOR ROLE "quados_migrator" IN SCHEMA "pgboss"
      GRANT EXECUTE ON FUNCTIONS TO "quados_app";
  `);
  console.log(`pg-boss schema bootstrapped and granted to "quados_app" in "${dbName}".`);
} finally {
  await pool.end();
}
