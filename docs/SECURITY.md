# QuadOS — Security & Compliance

- **Status:** Accepted (Phase 1.2 Technical Blueprint)
- **Last Updated:** 2026-12-23
- **Related Docs:** [PRD](./PRD.md), [Architecture](./ARCHITECTURE.md), [Database](./DATABASE.md), [ADR-002](./decisions/002-postgres-portable-core.md), [ADR-003](./decisions/003-multi-tenancy-and-org-hierarchy.md)

## 1. Threat Model (Multi-Tenant Indian SMB ERP)

| Threat | Impact | Primary Mitigation |
| :--- | :--- | :--- |
| **Cross-tenant data leakage (IDOR / missing `WHERE`)** | Critical — exposes confidential GST/invoice/financial data to another business. | Defense-in-depth: server-side `authorize()` + PostgreSQL `FORCE ROW LEVEL SECURITY` (`quados_app` `NOBYPASSRLS`) + mandatory negative RLS tests in CI. |
| **Unauthorized privilege escalation / role bypass** | High — junior user posts invoices, issues Credit Notes, or alters tax rules. | Fail-closed RBAC checks inside every Application Service (`modules/<name>/service.ts`) verified against active membership and company/branch scope. |
| **Financial tampering or silent invoice edits** | High — audit failure, GST mismatch, fraud. | Immutable posted documents, append-only `stock_ledger_entries`/`journal_lines`/`audit_logs`, revoked `UPDATE`/`DELETE` grants, Credit/Debit Note reversal model. |
| **Duplicate financial posting via replay/retry** | High — double-counted revenue, stock deduction, or payment. | Mandatory idempotency keys (`organization_id`, `key`, `endpoint`, `request_hash`) enforced inside the posting transaction. |
| **Account takeover / session hijacking** | High — unauthorized access to business org. | Better Auth secure HttpOnly cookies, strong password hashing, rate limiting on auth endpoints, CSRF protections, planned 2FA (TOTP) post-MVP. |
| **Injection, XSS, or malicious file upload** | Medium–High — RCE, script execution, storage abuse. | Parameterized Drizzle queries, Zod validation, strict CSP/security headers, MIME/size checks + tenant-prefixed non-public storage keys. |

## 2. Authentication Hardening (Better Auth)

- **Cookies:** `HttpOnly`, `Secure` (in production HTTPS), `SameSite=Lax` (or stricter where compatible), signed/verified session tokens stored server-side in PostgreSQL.
- **Password Security:** Modern memory-hard hashing provided by Better Auth defaults (never plaintext or fast hashes like MD5/SHA-256).
- **CSRF & Origin Verification:** Enforce trusted origins configuration matching deployment URL; reject state-changing cross-origin requests.
- **Session Lifecycle:** Short-lived sliding sessions with explicit revocation on logout, password reset, or membership removal.
- **2FA Roadmap:** Optional TOTP two-factor authentication scheduled post-MVP (higher priority for cloud SaaS admins and accountants).

## 3. Defense-in-Depth Authorization

Every mutation and sensitive read follows this fail-closed sequence:
1. **Authenticate:** Verify valid Better Auth session; fail with `401 UNAUTHENTICATED` if absent/expired.
2. **Resolve Context:** Resolve active `organization_id` and user membership role/scope from PostgreSQL (never trust a client-supplied `organization_id` without checking membership).
3. **Authorize:** Execute `authorize(ctx, permission, { companyId, branchId })`; fail with `403 FORBIDDEN` on missing permission or out-of-scope entity.
4. **Isolate in DB:** Execute inside `withTenantTx(ctx.organizationId, ...)` using `quados_app` (`NOBYPASSRLS`) with `SET LOCAL app.current_organization_id`.
5. **Cross-Tenant Concealment:** Return `404 NOT_FOUND` (not `403`) when a referenced record ID does not exist inside the caller's tenant.

## 4. Input Validation, Headers & Rate Limiting

- **Boundary Validation:** Every API Route Handler and Server Action parses inputs with **Zod** using strict schemas (unknown fields rejected or stripped to prevent mass assignment).
- **Output Safety:** Parameterized Drizzle queries exclusively (no string-interpolated SQL); React JSX escaping by default (avoid `dangerouslySetInnerHTML`).
- **Security Headers:** Configure `Content-Security-Policy` (strict script/frame sources), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Strict-Transport-Security` (HTTPS environments).
- **Rate Limiting (Zero Redis at MVP):** Protect auth endpoints (`/api/auth/*`), password resets, and high-impact posting/export endpoints with lightweight rate limiting backed by PostgreSQL or bounded in-memory sliding window (note: multi-instance cloud scaling should migrate shared limits to Postgres/edge WAF).

## 5. File Upload & PDF Security

- Store generated invoice PDFs and attachments behind `StorageProvider` with **private buckets/directories** and tenant-prefixed keys (`org/<organization_id>/<doc_type>/<id>.pdf`).
- Enforce explicit MIME allowlists (`application/pdf`, `image/png`, `image/jpeg`) and maximum file size caps on uploads.
- Serve downloads strictly via short-lived signed URLs (S3/R2) or authenticated proxy streams that verify tenant & permission ownership before streaming.
- Never serve user-uploaded files with inline HTML/SVG execution headers (`Content-Disposition: attachment` for untrusted uploads).

## 6. Secrets, Supply Chain & Audit Logging

- **Secrets:** Zero secrets committed to Git. All credentials injected via runtime environment variables (cloud secret manager or `.env` on self-hosted host with strict file permissions).
- **Supply Chain:** Committed lockfile, automated `npm audit` / `pnpm audit` and Dependabot alerts in GitHub Actions, MIT/Apache 2.0 license policy (avoid AGPL in app code).
- **Audit Logging:** Record sensitive actions (role changes, tax rule edits, FY config changes, invoice/bill posting, Credit/Debit Note creation, payment recording, manual stock adjustments, logins/failed auth) into append-only `audit_logs` with `actor_user_id`, `request_id`, and sanitized before/after diffs (never log passwords, tokens, or secrets).

## 7. Compliance Boundary (DPDP Act, GST & TDS)

- **Engineering Controls Implemented:** Tenant isolation, least-privilege RBAC, immutable financial records, complete audit trails, encrypted transport (TLS), data minimization, and configurable retention/export hooks aligned with Indian **DPDP Act** and **GST** auditability principles.
- **Not Legal or Statutory Certification:** Engineering controls alone do **not** certify compliance with the Digital Personal Data Protection (DPDP) Act, CGST/SGST/IGST Acts, or Income Tax/TDS rules. Formal review and sign-off by **legal counsel** (privacy notice, consent/grievance workflow, retention, breach notification) and a **Chartered Accountant** (tax rules, invoice format, TDS treatment) are required prior to production compliance claims.
