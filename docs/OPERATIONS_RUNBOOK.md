# QuadOS — Operations Runbook

## 1. Daily Encrypted Backup Procedure

Run from a secure host/cron with access to `quados_migrator` (never store `BACKUP_ENCRYPTION_KEY` in the same bucket as the backups):

```bash
export BACKUP_DATABASE_URL="postgresql://quados_migrator:<pw>@<host>:5432/quados"
export BACKUP_ENCRYPTION_KEY="<64-hex-or-32-byte-base64-key>"
npm run db:backup -- --out-dir /var/backups/quados
```

- Output produces `<file>.dump.enc` (AES-256-GCM, magic header `QDB1`) and `<file>.dump.enc.sha256`.
- Note: `scripts/db/backup.mjs` passes `--enable-row-security` to `pg_dump` so `FORCE ROW LEVEL SECURITY` tables (e.g. `audit_logs`) dump cleanly using `quados_migrator`'s `USING (true)` owner policy without requiring PostgreSQL superuser privileges.
- Replicate `.dump.enc` and `.sha256` off-site (e.g., separate Cloudflare R2 / AWS S3 bucket with object lock/versioning).
- Recommended retention: minimum 30 daily + 12 monthly backups (confirm statutory retention period with your CA — commonly 6–8 years under GST/Companies Act).

## 2. Periodic Restore Drill (Pre-Launch & Quarterly)

```bash
export BACKUP_ENCRYPTION_KEY="<key>"
export RESTORE_DRILL_DATABASE_URL="postgresql://quados_migrator:<pw>@<scratch-host>:5432/quados_restore_drill"
npm run db:restore-drill -- --file /var/backups/quados/<latest>.dump.enc
```

The script fails closed if:
- `.sha256` checksum mismatches.
- AES-256-GCM auth tag verification fails.
- Core tables, `ROW SECURITY`, or `POLICY` entries are missing from `pg_restore --list`.
- Live restore DB name does not end with `_drill` or `_restore`.
- Restored DB has `< 38` public tables, missing `FORCE RLS` flags, or missing `pgboss` schema.

## 3. Forward-Only Upgrade & Migration Rollout

1. Take an encrypted backup (`npm run db:backup`) and confirm checksum.
2. Pull the new release image/code.
3. Run `docker compose run --rm quados-migrate` (or `npm run db:migrate`). Never edit already-applied migrations.
4. Restart `quados-web` (`docker compose up -d quados-web`).
5. Verify `/api/health` and `/api/health/ready` both return HTTP `200`.

## 4. Secret Rotation

- **`QUADOS_APP_PASSWORD` / `QUADOS_MIGRATOR_PASSWORD`:** Update password in PostgreSQL (`ALTER ROLE ... PASSWORD`), update `.env` / secret manager, and restart `quados-web` (brief reconnect).
- **`BETTER_AUTH_SECRET`:** Generate a new 32+ byte secret and restart `quados-web`. Existing signed cookies will be invalidated (users sign in again cleanly).
- **`BACKUP_ENCRYPTION_KEY`:** Keep old keys archived offline in a password manager/KMS so historical backups remain decryptable throughout statutory retention.

## 5. `pg-boss` Background Job Monitoring & Triage

QuadOS uses PostgreSQL schema `pgboss` (no Redis). Queue name: `quados.send-invoice-email` (`retryLimit: 3`, `retryBackoff: true`).

```sql
SELECT name, state, COUNT(*) FROM pgboss.job GROUP BY name, state ORDER BY name, state;
SELECT id, name, state, retry_count, output, created_on
FROM pgboss.job
WHERE state = 'failed'
ORDER BY created_on DESC
LIMIT 20;
```

- Check `document_dispatches` (`status = 'FAILED'`, `error_message`) for sanitized per-dispatch error details (e.g., invalid SMTP credentials or unreachable S3 endpoint).

## 6. Incident Debugging with `x-request-id`

Every `/api/*` and `/app/*` response returns an `x-request-id` header (echoed if provided by client/proxy, otherwise generated UUID). Filter structured Pino JSON logs by `"requestId": "<id>"` to trace unexpected `500` errors without exposing SQL or stack traces to end users.
