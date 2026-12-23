-- QuadOS — Local PostgreSQL 16+ Dual-Role Bootstrap Template (NON-SECRET)
-- Run as a PostgreSQL superuser (e.g., `postgres`) before running Drizzle migrations.
-- Replace CHANGE_ME placeholders with strong local passwords stored ONLY in gitignored .env.local / .env.test.local.

CREATE ROLE quados_migrator LOGIN PASSWORD 'CHANGE_ME_MIGRATOR';
CREATE ROLE quados_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'CHANGE_ME_APP';

CREATE DATABASE quados_dev OWNER quados_migrator;
CREATE DATABASE quados_test OWNER quados_migrator;

\connect quados_dev
GRANT USAGE ON SCHEMA public TO quados_app;
ALTER DEFAULT PRIVILEGES FOR ROLE quados_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO quados_app;
ALTER DEFAULT PRIVILEGES FOR ROLE quados_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO quados_app;

\connect quados_test
GRANT USAGE ON SCHEMA public TO quados_app;
ALTER DEFAULT PRIVILEGES FOR ROLE quados_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO quados_app;
ALTER DEFAULT PRIVILEGES FOR ROLE quados_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO quados_app;
