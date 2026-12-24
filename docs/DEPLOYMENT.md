# QuadOS — Deployment Guide

- **Status:** Active (Synchronized with Phase 6.2 Packaging)
- **Last Updated:** 2026-12-24
- **Related Docs:** [Architecture](./ARCHITECTURE.md), [Database](./DATABASE.md), [Security](./SECURITY.md), [Operations Runbook](./OPERATIONS_RUNBOOK.md), [Production Readiness Review](./PRODUCTION_READINESS_REVIEW.md)

## 1. Build & Packaging Strategy (Single Codebase Parity)

- Both cloud SaaS and self-hosted deployments build from the same multi-stage non-root **`Dockerfile`** (`node:24-alpine`, `output: 'standalone'`, `USER quados` UID `1001`).
- `drizzle/`, `scripts/db/migrate.mjs`, `drizzle-orm`, and `dotenv` are included in the runner image so the one-shot `quados-migrate` service executes cleanly without needing a separate migration image.
- `public/` is intentionally omitted until static files are added to the repository.
- **Healthcheck:** Native Node `fetch('http://127.0.0.1:3000/api/health')` inside the container (no `curl`/`wget` required in Alpine). Use `/api/health/ready` for database readiness probes.

## 2. Self-Hosted Reference Architecture (`docker-compose.yml`)

Designed for affordable Indian SMB VPS hardware (**2–4 GB RAM, 2 vCPU, SSD**):

| Service | Role | Security & Storage |
| :--- | :--- | :--- |
| **`postgres`** | `postgres:16-alpine` | Named volume `quados_pgdata`. Runs `docker/postgres/init-roles.sh` on first boot to create `quados_migrator` and `quados_app` (`NOBYPASSRLS`). **No host port exposed.** |
| **`quados-migrate`** | One-shot init container (`node scripts/db/migrate.mjs`) | Receives **only** `DATABASE_MIGRATION_URL` (`quados_migrator`), runs Drizzle migrations `0000`–`0014`, bootstraps `pgboss` schema, and grants `quados_app` runtime privileges. |
| **`quados-web`** | Next.js standalone server + embedded `pg-boss` worker (`JOBS_IN_PROCESS=true`) | Receives **only** `DATABASE_URL` (`quados_app` — never `DATABASE_MIGRATION_URL`). Mounts `quados_storage:/app/.quados-storage` when `STORAGE_PROVIDER=local`. |
| **`quados-worker`** *(optional profile)* | `profiles: ["dedicated-worker"]` | Placeholder profile for scaling workers separately once a bundled JS worker entrypoint replaces `scripts/worker.mjs`. For MVP SMB deployments, keep `JOBS_IN_PROCESS=true` on `quados-web`. |

### First-Time Self-Hosted Boot

```bash
cp .env.docker.example .env
# Generate strong random secrets (32+ bytes each):
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
# Edit .env with real secrets, APP_URL, BETTER_AUTH_URL, and optional SMTP/S3 settings
docker compose up --build -d
```

- **Reverse Proxy (Mandatory for HTTPS):** Terminate TLS in front of `127.0.0.1:3000` using Caddy, Nginx, or Traefik. Setting `APP_URL`/`BETTER_AUTH_URL` to `https://...` automatically activates `Strict-Transport-Security`.

## 3. Cloud-Hosted Multi-Tenant SaaS Reference Architecture

| Component | Recommended Target | Rationale |
| :--- | :--- | :--- |
| **Compute** | India-region container host (Mumbai `ap-south-1`, Bangalore, or Singapore-peered) | Low latency for Indian SMB users; single Docker image parity. |
| **Database** | Managed PostgreSQL 16+ with **Point-in-Time Recovery (PITR)** and daily snapshots | Protects multi-tenant financial records against accidental loss. |
| **Object Storage** | **Cloudflare R2** (`STORAGE_PROVIDER=s3`) | Verified `2026-12-23`: 10 GB free tier, \$0 egress, \$0.0185/GB-mo standard storage from Jan 1, 2027. |
| **Email** | **Resend** (`EMAIL_PROVIDER=resend`) or **SMTP** (`EMAIL_PROVIDER=smtp`) | Reliable transactional delivery for tax invoice PDFs. |
| **Observability** | Structured Pino JSON logs with `x-request-id` correlation + uptime probe on `/api/health/ready` | Fast triage without secret or PII leakage. |

## 4. Environment Variable Contract

See [.env.docker.example](../.env.docker.example) for self-hosted and [.env.example](../.env.example) for local development. Key groups:
- **Database:** `DATABASE_URL` (`quados_app` runtime only), `DATABASE_MIGRATION_URL` (`quados_migrator` migrate/backup only), `DB_POOL_MAX`.
- **Auth & App:** `APP_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` (min 32 chars), `LOG_LEVEL`.
- **Storage:** `STORAGE_PROVIDER` (`local` | `s3`), `STORAGE_LOCAL_DIR`, `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_FORCE_PATH_STYLE`.
- **Email:** `EMAIL_PROVIDER` (`console` | `smtp` | `resend`), `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `RESEND_API_KEY`.
- **Jobs & Rate Limits:** `JOBS_IN_PROCESS` (`true` | `false`), `RATE_LIMIT_ENABLED` (`true` | `false`).
- **Backups:** `BACKUP_DATABASE_URL`, `BACKUP_ENCRYPTION_KEY` (32-byte hex or base64), `RESTORE_DRILL_DATABASE_URL` (must end with `_drill` or `_restore`).

## 5. Encrypted Backups & Restore Drills

- **Create encrypted backup:** `npm run db:backup` (uses `pg_dump --format=custom --no-owner --enable-row-security` so `FORCE ROW LEVEL SECURITY` tables dump cleanly as `quados_migrator` without superuser rights, encrypts with AES-256-GCM when `BACKUP_ENCRYPTION_KEY` is set, and writes a `.sha256` manifest). Set `PG_BIN_DIR` (e.g. `/usr/lib/postgresql/16/bin`) if multiple PostgreSQL client versions are installed so client matches PostgreSQL 16.
- **Verify backup / run live restore drill:** `npm run db:restore-drill -- --dir .quados-backups` (verifies SHA-256, decrypts, asserts core tables + `ROW SECURITY` + `POLICY` entries via `pg_restore --list`, and optionally restores into a scratch `_drill`/`_restore` DB).

## 6. TCO & Verification Note

- **Never run production accounting data on pausing or no-PITR free tiers.**
- **Verified Pricing (`2026-12-23`):** Only Cloudflare R2 pricing (10 GB free, \$0 egress, \$0.0185/GB-mo standard storage from Jan 1, 2027) is verified here. Re-verify Indian VPS, managed PostgreSQL, and email provider rates directly before provisioning.
- **CI Container Verification:** Because Docker Desktop is not installed on the local Windows dev workstation, live `docker compose up --build -d --wait` verification runs in GitHub Actions (`docker-selfhost-smoke` job in `.github/workflows/ci.yml`).
