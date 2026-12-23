---
name: security-review
description: >-
  Guides security review of QuadOS code, routes, database queries, storage,
  logging, and compliance boundaries. Use when writing or reviewing API routes,
  Server Actions, auth/RBAC, DB queries, file uploads, PDFs, or environment
  configuration.
---

# QuadOS Security Review Skill

Apply defense-in-depth across every read, write, upload, and background job path.

## Review Checklist

1. **Fail-Closed Auth & RBAC:**
   - Every protected Route Handler / Server Action authenticates the session and resolves active membership from PostgreSQL (never trust a client-supplied `organization_id` without verification).
   - Call `authorize(ctx, permission, scope)` before mutating or reading tenant data.
   - Return `404 NOT_FOUND` (not `403`) for out-of-tenant entity IDs to avoid leaking existence.
2. **Tenant Isolation & DB Roles:**
   - Execute all tenant queries inside `withTenantTx(organizationId, async (tx) => ...)`, which validates `organizationId` as a UUID and sets `set_config('app.current_organization_id', $1, true)` (transaction-local).
   - Never import or expose `DATABASE_MIGRATION_URL` in runtime app routes or client bundles.
   - Never interpolate untrusted values into SQL; use parameterized Drizzle queries only.
3. **Input Validation & Headers:**
   - Parse all external payloads with strict Zod schemas at the transport boundary (prevent mass assignment).
   - Preserve baseline security headers in `next.config.ts` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, CSP when expanded).
   - Avoid `dangerouslySetInnerHTML` and untrusted HTML/SVG rendering.
4. **Secrets & Logging:**
   - Never commit `.env.local`, `.env.test.local`, private keys, or credentials.
   - Never log raw passwords, tokens, cookies, authorization headers, API keys, or connection strings; rely on Pino redaction in `src/lib/logger.ts`.
5. **Storage & Downloads:**
   - Prefix all object keys by tenant (`org/<organization_id>/...`).
   - Validate MIME allowlist and size limits; serve private PDFs/attachments via short-lived signed URLs or authenticated tenant-verified streams.
6. **Financial & Compliance Boundary:**
   - Verify posted financial documents, `stock_ledger_entries`, `journal_lines`, and `audit_logs` remain immutable (append-only / reversal-only).
   - Flag clearly that engineering controls do not substitute for **Chartered Accountant (CA)** or **legal counsel** certification for GST, TDS, or DPDP Act compliance.
