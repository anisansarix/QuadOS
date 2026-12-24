#!/bin/sh
set -eu

: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${QUADOS_MIGRATOR_PASSWORD:?QUADOS_MIGRATOR_PASSWORD is required}"
: "${QUADOS_APP_PASSWORD:?QUADOS_APP_PASSWORD is required}"

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
  -v migrator_pw="$QUADOS_MIGRATOR_PASSWORD" \
  -v app_pw="$QUADOS_APP_PASSWORD" \
  -v target_db="$POSTGRES_DB" <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'quados_migrator') THEN
    EXECUTE format('CREATE ROLE quados_migrator LOGIN PASSWORD %L', :'migrator_pw');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'quados_app') THEN
    EXECUTE format(
      'CREATE ROLE quados_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L',
      :'app_pw'
    );
  END IF;
END
$$;

SELECT format('ALTER DATABASE %I OWNER TO quados_migrator', :'target_db') \gexec

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE, CREATE ON SCHEMA public TO quados_migrator;
GRANT USAGE ON SCHEMA public TO quados_app;

ALTER DEFAULT PRIVILEGES FOR ROLE quados_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO quados_app;
ALTER DEFAULT PRIVILEGES FOR ROLE quados_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO quados_app;
SQL
