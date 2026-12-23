# QuadOS — System Architecture

- **Status:** Accepted (Phase 1.2 Technical Blueprint)
- **Last Updated:** 2026-12-23
- **Related Docs:** [PRD](./PRD.md), [Database](./DATABASE.md), [Security](./SECURITY.md), [Deployment](./DEPLOYMENT.md), [ADR-001](./decisions/001-modular-monolith-and-tech-stack.md), [ADR-002](./decisions/002-postgres-portable-core.md)

## 1. Architectural Style

QuadOS is a **single modular monolith** running on **Next.js (App Router)** with strict TypeScript, PostgreSQL 16+ (Drizzle ORM), Better Auth (MIT, organization plugin), and `pg-boss` (MIT) background jobs. Both cloud-hosted multi-tenant SaaS and lightweight self-hosted Docker deployments run the identical codebase, migrations, and domain logic.

## 2. Target Directory Blueprint

*Planned for Phase 2 scaffolding (no application code exists yet).*

| Path | Responsibility |
| :--- | :--- |
| `src/app/` | Next.js App Router pages, layouts, API Route Handlers (`/api/*`), and `/api/health`. Thin transport wrappers only. |
| `src/components/` | Shared UI primitives (Tailwind CSS + shadcn/ui), layout shells, tables, form controls. |
| `src/modules/auth-tenancy/` | Better Auth bindings, org/company/branch/warehouse management, RBAC checks, membership invites. |
| `src/modules/masters/` | FY configuration, document sequences, parties (customers/vendors), unified `GOODS`/`SERVICE` items, UoMs, effective-dated tax rules. |
| `src/modules/accounting/` | Chart of Accounts seeding, balanced Journal Entry posting engine, reversals, Party Ledger queries, TDS GL lines. |
| `src/modules/inventory/` | Append-only Stock Ledger, moving weighted-average valuation, warehouse balances (gated by company `inventory_enabled`). |
| `src/modules/o2c/` | Quotations, Sales Orders, immutable GST Tax Invoices, PDF trigger, Payment Receipts, Credit Notes (`restock_items`). |
| `src/modules/p2p/` | Purchase Orders, Goods Receipts / Purchase Bills, Payment Made, Debit Notes. |
| `src/modules/reports/` | Read-only Party Ledger, AR/AP Aging, GST Sales/Purchase Registers (GSTR-1/3B CSV exports), Stock Summary & Ledger. |
| `src/server/db/` | Drizzle client, schema registry, `withTenantTx` RLS wrapper, migration runner helpers. |
| `src/server/auth/` | Session resolution, `AuthContext` builder, `authorize(ctx, permission, scope)` guard. |
| `src/server/money/` | `Decimal.js` configuration, INR rounding helpers (`en-IN` formatting, `nearest_rupee` vs. `exact_paise`). |
| `src/server/tax/` | Pure GST Place of Supply calculation helpers (`CGST+SGST` vs. `IGST`). |
| `src/server/adapters/` | Portable interfaces + implementations for `StorageProvider`, `EmailProvider`, `PdfRenderer`, and `JobQueue`. |
| `src/server/observability/` | Structured Pino logger, request correlation IDs, redaction rules, `AppError` taxonomy. |
| `src/server/audit/` | Append-only audit log writer called inside the active DB transaction. |
| `src/server/idempotency/` | Idempotency key validation, payload hashing, and replay helper. |

## 3. Strict Layer Boundaries

Every request flows strictly top-down across five layers:

| Layer | Allowed Responsibility | Disallowed |
| :--- | :--- | :--- |
| **1. Presentation** (RSC / Client Components) | Render UI, collect form input, invoke Server Actions or API routes, format display strings. | Direct DB queries, business calculations, auth bypass. |
| **2. Transport** (Route Handlers / Server Actions) | Parse & validate input with Zod, build `AuthContext`, handle idempotency header/key, map `AppError` to HTTP status/UI error. | Multi-step business rules, raw SQL, transaction orchestration. |
| **3. Application Services** (`modules/<name>/service.ts`) | Call `authorize()`, open `withTenantTx()`, coordinate cross-module public service calls, enforce state transitions, write audit logs. | React/Next.js UI imports, raw HTTP `Request`/`Response` coupling. |
| **4. Domain Logic** (`modules/<name>/domain.ts`, `src/server/money`, `src/server/tax`) | Pure deterministic functions for tax splits, rounding, line totals, weighted-average valuation, journal balancing. | Database I/O, network calls, `Date.now()` without explicit parameter injection. |
| **5. Repositories** (`modules/<name>/repo.ts`) | Tenant-scoped Drizzle queries executed strictly inside the provided transaction handle (`tx`). | Cross-module table access, authorization decisions, silent error swallowing. |

## 4. Cross-Module Communication Rules

- Each module exposes an explicit public surface (`src/modules/<name>/index.ts`).
- **No cross-module table peeking:** `o2c` must call `accounting.postJournalEntry(tx, ...)` and `inventory.recordStockMovement(tx, ...)` rather than importing `journal_entries` or `stock_ledger_entries` Drizzle tables directly.
- Shared DB transaction handles (`tx`) are passed explicitly so multi-module operations (e.g., posting a GST Tax Invoice with sequence allocation + stock deduction + journal entry + audit log) succeed or roll back atomically.
- Dependency direction strictly follows the L0 → L5 graph in [docs/roadmap/README.md](./roadmap/README.md); circular imports are disallowed.

## 5. Portable Adapter Interfaces

To preserve cloud SaaS and self-hosted Docker parity (see [ADR-002](./decisions/002-postgres-portable-core.md)), external infrastructure is accessed only through typed adapter interfaces:

| Interface | Cloud SaaS Implementation | Self-Hosted Implementation | Notes |
| :--- | :--- | :--- | :--- |
| **`StorageProvider`** | S3-compatible (Cloudflare R2 default) | Local filesystem volume (or optional S3/MinIO) | Keys are always tenant-prefixed (`org/<org_id>/...`). Methods: `putObject`, `getObjectStream`, `getSignedDownloadUrl`, `deleteObject`. |
| **`EmailProvider`** | Resend or AWS SES (`ap-south-1`) | Standard SMTP (`nodemailer`) | Template rendering stays app-side; adapter only delivers MIME payload. |
| **`PdfRenderer`** | Server-side HTML/React → PDF generator (MIT/Apache library selected in Phase 2) | Identical renderer | Single unified GST Tax Invoice template adapting dynamically for Goods, Services, or mixed lines. |
| **`JobQueue` (`pg-boss`)** | `pg-boss` worker backed by managed PostgreSQL 16+ | `pg-boss` worker inside `quados-web` or sibling worker process sharing `postgres:16-alpine` | Zero Redis at MVP. Every job payload **must** include `organization_id` and `actor_id`; workers re-establish `SET LOCAL app.current_organization_id` inside `withTenantTx`. |

## 6. Error Taxonomy & Structured Logging

### Standard `AppError` Taxonomy

| Code | HTTP Status | Usage |
| :--- | :--- | :--- |
| `VALIDATION_ERROR` | `400` | Zod schema or domain validation failure (includes field-level details). |
| `UNAUTHENTICATED` | `401` | Missing, expired, or invalid session. |
| `FORBIDDEN` | `403` | Authenticated user lacks required role/permission or branch/company scope. |
| `NOT_FOUND` | `404` | Entity does not exist within the caller's tenant scope (never leak cross-tenant existence). |
| `CONFLICT` | `409` | Invalid state transition (e.g., editing a posted invoice) or unique constraint collision. |
| `IDEMPOTENCY_MISMATCH` | `409` / `422` | Same idempotency key reused with a different request payload hash. |
| `INVARIANT_VIOLATION` | `500` | Unbalanced journal entry, negative stock invariant breach, or unexpected internal state (alerts immediately). |

### Structured Logging (Pino)
- Output structured JSON logs to `stdout` (cloud log aggregators and Docker logs consume uniformly).
- Attach `request_id`, `organization_id`, `user_id`, `module`, and `duration_ms` to every request/job log entry.
- Strictly redact `password`, `token`, `cookie`, `authorization`, `apiKey`, `secret`, and raw payment/PAN/bank secrets.
- Never log full request bodies for auth or sensitive financial endpoints.
