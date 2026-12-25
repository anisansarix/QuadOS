# QuadOS — Self-Hosted Production Deployment Runbook

## 1. Prerequisites
- Linux host with Docker Engine 24+ and Docker Compose v2.20+.
- DNS `A`/`AAAA` record pointing `QUADOS_DOMAIN` (e.g. `erp.yourcompany.in`) to the host.
- Ports `80` and `443` reachable for Let's Encrypt automatic TLS via Caddy.
- SMTP credentials (`EMAIL_PROVIDER=smtp`) or Resend API key (`EMAIL_PROVIDER=resend`). Production startup **fails closed** if `EMAIL_PROVIDER=console` unless `ALLOW_CONSOLE_EMAIL_IN_PROD=true` (reserved strictly for non-production smoke tests).

## 2. Environment Configuration
1. Copy `.env.docker.example` to `.env` (never commit `.env` to Git).
2. Generate strong secrets for every password and key:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
3. Set mandatory production values:
   - `QUADOS_DOMAIN=erp.yourcompany.in`
   - `APP_URL=https://erp.yourcompany.in`
   - `BETTER_AUTH_URL=https://erp.yourcompany.in`
   - `EMAIL_PROVIDER=smtp` (or `resend`) and provider credentials
   - `BACKUP_ENCRYPTION_KEY=<64-hex-or-32-byte-base64>` (store an offline copy in a password manager!)
   - `AUTH_ALLOW_PUBLIC_SIGNUP=false` (recommended for invite-only workspaces)
   - `AUTH_REQUIRE_EMAIL_VERIFICATION=true`
   - `ALERT_WEBHOOK_URL` and/or `ALERT_EMAIL_TO` for 500/job/backup alerts

## 3. Launch with Caddy HTTPS + Scheduled Encrypted Backups
```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml --profile backup up -d --build
```

Verify readiness:
```bash
curl -fsS https://erp.yourcompany.in/api/health
curl -fsS https://erp.yourcompany.in/api/health/ready
```

## 4. Off-Site Encrypted S3 Backups
Enable S3 upload inside `.env` (works with AWS S3, Cloudflare R2, Backblaze B2, MinIO):
```dotenv
BACKUP_S3_UPLOAD=true
BACKUP_S3_BUCKET=your-quados-backups
BACKUP_S3_PREFIX=backups
S3_REGION=auto
S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
BACKUP_RETENTION_DAYS=30
```

Run an immediate manual encrypted backup:
```bash
docker compose exec quados-web node scripts/db/backup.mjs --require-encryption --upload-s3 --out-dir /app/.quados-backups
```

## 5. Restore Drill Verification
Never trust a backup you have not tested. Run a live restore drill against a disposable database ending in `_drill` or `_restore`:
```bash
RESTORE_DRILL_DATABASE_URL="postgresql://quados_migrator:<pw>@postgres:5432/quados_restore_drill" \
BACKUP_ENCRYPTION_KEY="<key>" \
node scripts/db/restore-drill.mjs --dir /app/.quados-backups --expect-min-rows "organizations=1,companies=1,journal_entries=1"
```

## 6. Operational Security Checklist
- `TRUST_PROXY_HOPS=1` is automatically set in `docker-compose.prod.yml` so Caddy's `X-Forwarded-For` header is trusted while client-spoofed IPs are ignored.
- Enable **TOTP 2FA** under `/app/settings/security` for every Organization Owner account.
- Lock closed fiscal months/years under `/app/settings/company` (**Accounting Period Lock**).
- Rotate `BETTER_AUTH_SECRET` and database passwords periodically; keep `BACKUP_ENCRYPTION_KEY` archived so older backups remain decryptable.
