# QuadOS

**QuadOS** is an India-first, production-grade modular ERP web application built as a single modular monolith codebase supporting both **cloud-hosted multi-tenant SaaS** and **lightweight self-hosted Docker** deployments.

**MVP Target Segments:**
- Indian B2B Trading & Wholesale / Distribution
- Indian B2B Services & Agencies

## Project Status

**Phases 0–6 implemented** (Production Hardening, Self-Hosted Docker Packaging, Encrypted PG16 Backup & Restore Drill, and Operator/User Documentation complete). See [Production Readiness Review](docs/PRODUCTION_READINESS_REVIEW.md) for verified test evidence and pre-launch CA/legal sign-off items.

## Implemented Feature Matrix

| Domain | Capabilities |
| :--- | :--- |
| **Platform & Security** | Better Auth sessions (`auth_*`), `Organization -> Company [PAN] -> Branch [GSTIN] -> Warehouse`, RBAC, PostgreSQL `FORCE ROW LEVEL SECURITY` (`quados_app` `NOBYPASSRLS`), immutable `audit_logs`, CSP & security headers, `x-request-id` correlation, server-side rate limiting. |
| **Masters & GST** | Indian State/UT codes, GSTIN mod-36 check-digit validator, Parties (Customers/Vendors with TDS metadata), unified `GOODS` (HSN + inventory toggle) & `SERVICE` (SAC) Catalog, effective-dated GST Tax Rates (`system_tax_templates`), Indian SMB Chart of Accounts (`gl_accounts`). |
| **Sales (O2C)** | Quotations -> Sales Orders -> Immutable GST Tax Invoices (intra-state CGST+SGST vs inter-state IGST, Cess, round-off) -> Credit Notes (`restock_items`) -> Payment Receipts with manual TDS deduction. |
| **Purchases (P2P)** | Purchase Orders -> Purchase Bills/GRN (AS-2 moving weighted-average stock-in + Input GST) -> Debit Notes (`return_stock_items`) -> Payments Made with TDS double-deduction guard. |
| **Accounting & Reports** | Balanced double-entry journal engine, Manual Opening Balances (`OB` sequence), Trial Balance, GL Ledger, Party Ledger & AR/AP Aging, GST Sales & Purchase Registers (CSV with formula-injection neutralization), Stock Summary & Ledger, Profit & Loss, FY-aware Balance Sheet. |
| **PDFs & Async Dispatch** | Server-side `pdfmake` PDFs (Tax Invoice, Credit Note, Quotation, Purchase Order) with company branding & UPI QR; `pg-boss` background worker archiving PDFs to `StorageProvider` (`local` or S3/R2) and dispatching via `EmailProvider` (`console`, `smtp`, or `resend`). |
| **India Compliance Readiness** | NIC Schema v1.1 E-Invoice JSON export, idempotent IRN/Ack/Signed-QR recording & PDF QR rendering, E-Way Bill ₹50k advisory & JSON export, fail-closed `GspComplianceProvider` boundary. |

## Local Development Quickstart (Windows PowerShell / Linux)

1. Install Node.js `24+` and PostgreSQL `16+` (create `quados_migrator` and `quados_app` `NOBYPASSRLS` roles, plus `quados_dev` and `quados_test` databases).
2. Copy `.env.example` to `.env.local` and `.env.test.local` and fill in local credentials and a 32+ char `BETTER_AUTH_SECRET`.
3. Install dependencies and run migrations (which also bootstrap the `pgboss` schema):
   ```bash
   npm ci
   npm run db:migrate
   npm run db:migrate:test
   ```
4. Start the app:
   ```bash
   npm run dev
   ```

## Self-Hosted Docker Quickstart

```bash
cp .env.docker.example .env
# Generate strong random secrets for POSTGRES_PASSWORD, QUADOS_MIGRATOR_PASSWORD,
# QUADOS_APP_PASSWORD, and BETTER_AUTH_SECRET, then:
docker compose up --build -d
```

See [Deployment Guide](docs/DEPLOYMENT.md) and [Operations Runbook](docs/OPERATIONS_RUNBOOK.md) for reverse-proxy HTTPS, backups, and restore drills.

## Key npm Scripts

| Script | Purpose |
| :--- | :--- |
| `npm run dev` / `build` / `start` | Next.js dev server, standalone build, server start |
| `npm run lint` / `typecheck` / `format:check` | ESLint, strict TypeScript (`tsc --noEmit`), Prettier |
| `npm run test` | Vitest unit tests |
| `npm run test:integration` | Live PostgreSQL 16 RLS, financial & `pg-boss` integration tests |
| `npm run test:e2e` | Playwright browser E2E suite against `.next/standalone/server.js` |
| `npm run db:generate` | Generate forward-only Drizzle SQL migration |
| `npm run db:migrate` / `db:migrate:test` | Apply Drizzle migrations + `pgboss` schema bootstrap |
| `npm run db:backup` | Run `pg_dump` (with `--enable-row-security`), optional AES-256-GCM encryption & SHA-256 |
| `npm run db:restore-drill` | Verify SHA-256, decrypt, check `pg_restore --list` RLS/TOC, and optionally restore to `_drill`/`_restore` DB |

## Documentation Index

- Guardrails: [AGENTS.md](AGENTS.md)
- Product & Roadmap: [PRD](docs/PRD.md) · [Roadmap](docs/roadmap/README.md) · [ADRs](docs/decisions/README.md)
- Architecture & Data: [Architecture](docs/ARCHITECTURE.md) · [Database](docs/DATABASE.md) · [Security](docs/SECURITY.md)
- Operations & Launch: [Deployment](docs/DEPLOYMENT.md) · [Operations Runbook](docs/OPERATIONS_RUNBOOK.md) · [India Compliance Checklist](docs/INDIA_COMPLIANCE_CHECKLIST.md) · [Production Readiness Review](docs/PRODUCTION_READINESS_REVIEW.md)
- End-User Guide: [User Guide](docs/USER_GUIDE.md) · [Development Workflow](docs/DEVELOPMENT_WORKFLOW.md)
