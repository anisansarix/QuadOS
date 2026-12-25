# syntax=docker/dockerfile:1.7

FROM node:24-alpine3.24 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:24-alpine3.24 AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:24-alpine3.24 AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

RUN apk add --no-cache postgresql16-client \
  && addgroup --system --gid 1001 quados \
  && adduser --system --uid 1001 --ingroup quados quados

# Standalone Next.js server & static assets
COPY --from=builder --chown=quados:quados /app/.next/standalone ./
COPY --from=builder --chown=quados:quados /app/.next/static ./.next/static

# Migrations, backup/restore CLI scripts, and dependencies not traced by standalone
COPY --from=builder --chown=quados:quados /app/drizzle ./drizzle
COPY --from=builder --chown=quados:quados /app/scripts/db/migrate.mjs ./scripts/db/migrate.mjs
COPY --from=builder --chown=quados:quados /app/scripts/db/backup.mjs ./scripts/db/backup.mjs
COPY --from=builder --chown=quados:quados /app/scripts/db/restore-drill.mjs ./scripts/db/restore-drill.mjs
COPY --from=builder --chown=quados:quados /app/scripts/db/backup-crypto.mjs ./scripts/db/backup-crypto.mjs
COPY --from=builder --chown=quados:quados /app/scripts/db/pg-bin.mjs ./scripts/db/pg-bin.mjs
COPY --from=deps --chown=quados:quados /app/node_modules/drizzle-orm ./node_modules/drizzle-orm
COPY --from=deps --chown=quados:quados /app/node_modules/dotenv ./node_modules/dotenv
COPY --from=deps --chown=quados:quados /app/node_modules/@aws-sdk ./node_modules/@aws-sdk

# Writable local storage & backup directories
RUN mkdir -p /app/.quados-storage /app/.quados-backups \
  && chown -R quados:quados /app/.quados-storage /app/.quados-backups

USER quados
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
