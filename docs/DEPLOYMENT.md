# QuadOS — Deployment Guide

- **Status:** Accepted (Phase 1.2 Technical Blueprint)
- **Last Updated:** 2026-12-23
- **Related Docs:** [PRD](./PRD.md), [Architecture](./ARCHITECTURE.md), [Database](./DATABASE.md), [Security](./SECURITY.md), [ADR-002](./decisions/002-postgres-portable-core.md)

## 1. Build & Packaging Strategy (Single Codebase Parity)

- Both cloud SaaS and self-hosted deployments build from the same **Next.js `output: 'standalone'`** multi-stage Docker image.
- **Container Hardening:** Minimal runtime base image, runs as a **non-root user**, read-only filesystem where feasible (writable mount only for local storage volume if enabled), and exposes `/api/health` (verifies app liveness + lightweight Postgres connectivity) for Docker/orchestrator healthchecks.
- **Migrations:** Executed explicitly using `quados_migrator` before shifting traffic to a new container version; runtime containers connect strictly as `quados_app` (`NOBYPASSRLS`).

## 2. Self-Hosted Reference Architecture (Docker)

Designed to run reliably on affordable Indian SMB VPS hardware (**2–4 GB RAM, 2 vCPU, SSD**):

| Container | Image / Role | Storage & Notes |
| :--- | :--- | :--- |
| **`quados-web`** | QuadOS Next.js standalone image (serves web UI, API routes, and embedded `pg-boss` worker) | Connects to Postgres as `quados_app`. Mounts `/data/storage` volume when `STORAGE_PROVIDER=local`. |
| **`postgres`** | `postgres:16-alpine` | Named persistent volume (`pgdata`). **No public port exposure** (bound to internal Docker network only). |
| **`backup` *(optional sidecar / host cron)*** | Lightweight Postgres backup job | Runs nightly encrypted `pg_dump` with retention + optional off-site upload to S3-compatible/R2 bucket. |

- **Reverse Proxy:** Terminate TLS (HTTPS) in front of `quados-web` using Caddy, Nginx, or Traefik.
- **Optional External Storage:** Set `STORAGE_PROVIDER=s3` to point self-hosted deployments at MinIO, Cloudflare R2, or AWS S3 instead of local disk.
- **No Redis Required:** `pg-boss` uses the existing PostgreSQL 16+ container.

## 3. Cloud-Hosted Multi-Tenant SaaS Reference Architecture

| Component | Recommended Target | Rationale |
| :--- | :--- | :--- |
| **Compute (Web + Worker)** | India-region or low-latency container host (e.g., Mumbai `ap-south-1`, Bangalore, or Singapore-peered) | Keeps latency low for Indian SMB users; supports scaling web & `pg-boss` workers independently when needed. |
| **Database** | Managed PostgreSQL 16+ with **Point-in-Time Recovery (PITR)** and automated daily backups | Protects multi-tenant financial records against accidental loss or corruption. |
| **Object Storage** | **Cloudflare R2** (`STORAGE_PROVIDER=s3`) | Verified `2026-12-23`: 10 GB free tier, \$0 egress, \$0.0185/GB-mo standard storage from Jan 1, 2027. |
| **Email** | **Resend** or **AWS SES (`ap-south-1`)** | Reliable transactional delivery for invites, password resets, and invoice PDFs. |
| **Observability** | Structured Pino JSON logs + **GlitchTip** or **Sentry** error tracking + uptime checks on `/api/health` | Fast incident triage with secret/PII redaction. |

## 4. Environment Variable Contract

*Template only — never commit real values to Git.*

| Group | Variables | Notes |
| :--- | :--- | :--- |
| **Core** | `NODE_ENV`, `APP_URL`, `TZ` (`UTC`), `DISPLAY_TIMEZONE` (`Asia/Kolkata`), `LOG_LEVEL` | `APP_URL` drives trusted origins and links in emails/PDFs. |
| **Database** | `DATABASE_URL` (`quados_app`), `DATABASE_MIGRATION_URL` (`quados_migrator`), `DB_POOL_MAX` | Separate runtime (`NOBYPASSRLS`) and migration credentials. |
| **Auth** | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `TRUSTED_ORIGINS` | Generate cryptographically strong random secret (32+ bytes). |
| **Storage** | `STORAGE_PROVIDER` (`local` \| `s3`), `LOCAL_STORAGE_PATH`, `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | S3 vars required only when `STORAGE_PROVIDER=s3`. |
| **Email** | `EMAIL_PROVIDER` (`smtp` \| `resend` \| `ses`), `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `RESEND_API_KEY`, `AWS_REGION` | Configure only the active provider's credentials. |
| **Observability** | `SENTRY_DSN` / `GLITCHTIP_DSN`, `JOB_WORKER_ENABLED` (`true` \| `false`) | Allows splitting worker process later without code changes. |

## 5. Backup, Restore Drill & Migration Rollout Checklist

- **Backups:** Automated daily logical backup (`pg_dump -Fc`) encrypted at rest and replicated off-site (different host/bucket from the primary VPS), plus managed PITR on cloud SaaS. Retain minimum 30 daily + 12 monthly backups (confirm statutory retention period with CA — commonly 6–8 years for accounting records).
- **Restore Drill (Mandatory before launch & quarterly):** Restore the latest backup into a **clean temporary PostgreSQL 16+ instance**, run row-count and trial-balance (`SUM(debit) = SUM(credit)`) checks, and verify sample invoice PDF downloads succeed.
- **Safe Migration Rollout:**
  1. Take/confirm pre-deploy backup or PITR checkpoint.
  2. Run forward-only Drizzle migrations using `quados_migrator`.
  3. Verify RLS policies and `quados_app` grants exist on any new tenant table.
  4. Roll out new `quados-web` image and confirm `/api/health` returns `200 OK`.
  5. Keep migrations backward-compatible (expand-and-contract) so image rollback remains safe.

## 6. TCO & Free-Tier Reality Note

- **Never run production accounting data on pausing or no-PITR free tiers.** Free database tiers that auto-pause, lack PITR, or impose unpredictable connection limits create unacceptable downtime and data-loss risks for Indian SMB billing.
- **Verified Pricing Reference (`2026-12-23`):** Only Cloudflare R2 pricing (10 GB free, \$0 egress, \$0.0185/GB-mo standard storage from Jan 1, 2027) is verified in this blueprint (see [ADR-002](./decisions/002-postgres-portable-core.md)).
- **Unverified Regional Rates:** Specific Indian-region VPS, managed PostgreSQL (Mumbai/Bangalore), Resend/SES, and observability plan prices must be re-verified directly with vendors immediately prior to cloud provisioning.
