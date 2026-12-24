# QuadOS — Delivery Roadmap

- **Status:** Complete (Phases 0–6 Implemented)
- **Last Updated:** 2026-12-24
- **Related Docs:** [PRD](../PRD.md), [ADR Index](../decisions/README.md), [Production Readiness Review](../PRODUCTION_READINESS_REVIEW.md)

## Module Dependency Graph

Higher layers depend strictly on lower layers; circular module dependencies are disallowed.

| Layer | Module | Depends On | Key Responsibilities |
| :--- | :--- | :--- | :--- |
| **L0** | **Shared Kernel / Platform Primitives** | — | Exact decimal helpers (`Decimal.js`), error types, env validation, storage/email adapters, `pg-boss` client, audit helper, idempotency helper. |
| **L1** | **Auth, Tenancy & Org Hierarchy** | L0 | Better Auth integration, `Organization -> Company -> Branch -> Warehouse`, RBAC permissions, RLS transaction wrapper (`SET LOCAL`). |
| **L2** | **Configuration & Masters** | L0, L1 | Indian FY config, branch document numbering series, Customers, Vendors, unified `GOODS`/`SERVICE` Catalog, UoMs, effective-dated GST Tax Rules. |
| **L3** | **Accounting Backbone** | L0, L1, L2 | Company Chart of Accounts, balanced Journal Entry posting engine, reversal helpers, Party Ledger queries. |
| **L3** | **Inventory Ledger** *(optional per company)* | L0, L1, L2 | Append-only Stock Ledger, moving weighted-average valuation, multi-warehouse stock balance views. |
| **L4** | **Order-to-Cash (O2C)** | L1, L2, L3 (Accounting, optional Inventory) | Quotations, Sales Orders, immutable GST Tax Invoices, PDF generation, Payment Receipts, Credit Notes. |
| **L4** | **Procure-to-Pay (P2P)** | L1, L2, L3 (Accounting, optional Inventory) | Purchase Orders, Goods Receipts / Purchase Bills, Payment Made, Debit Notes. |
| **L5** | **Reports & Exports** | L1, L2, L3, L4 | Party Ledger & Aging, GST Sales/Purchase Registers (GSTR-1/3B CSV exports), Stock Summary & Ledger. |

## Phase 0 – Phase 6 Milestones & Exit Criteria

| Phase | Milestone | Scope Summary | Testable Exit Criteria |
| :--- | :--- | :--- | :--- |
| **Phase 0** | **Workspace & Hygiene** *(0.1 & 0.2 completed)* | Toolchain audit, Git init (`main`), `.gitignore`, `.gitattributes`, `AGENTS.md`, `.agents/` rule & skill, `docs/` skeleton. | 1. Clean Git repo on `main` with `origin` set.<br>2. Local toolchain gaps identified.<br>3. `AGENTS.md` under 6 KB and Phase 0.2 reviewed & committed. |
| **Phase 1** | **Product & Architecture Blueprint** *(1.1 active; 1.2 next)* | `PRD.md`, `roadmap/README.md`, ADRs `001–004` (Task 1.1); `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md`, `DEPLOYMENT.md`, `DEVELOPMENT_WORKFLOW.md` (Task 1.2). | 1. All Phase 1 docs cross-checked with zero contradictions.<br>2. Schema, RLS, accounting, and GST models approved by PO & Architect.<br>3. Zero premature app code committed. |
| **Phase 2** | **Foundation & Portable Core** | Next.js App Router scaffold, strict TypeScript, Tailwind + shadcn/ui, Docker Compose (`app` + `postgres:16+`), Drizzle schema/migrations, Better Auth + Org plugin, RLS wrapper, `pg-boss`, storage/email adapters, CI checks (lint, typecheck, Vitest). | 1. Fresh clone boots cleanly via Docker Compose on clean Postgres 16+.<br>2. Automated integration test verifies Tenant A cannot read/write Tenant B rows under RLS.<br>3. `Decimal.js` & idempotency utilities pass unit tests.<br>4. Auth, Org/Company/Branch/Warehouse setup & RBAC smoke tests pass in Playwright. |
| **Phase 3** | **Masters, Numbering & Accounting Backbone** | Indian FY config, atomic branch-scoped sequence generator, Customers, Vendors, unified `GOODS`/`SERVICE` catalog, effective-dated GST rules, Company CoA seed, balanced Journal Entry posting engine, Audit Log. | 1. Concurrent sequence allocation tests produce zero gaps/duplicates under transaction contention.<br>2. Journal posting rejects unbalanced entries (debits != credits) atomically.<br>3. Effective-dated tax lookup returns the right GST rate for past vs. current invoice dates.<br>4. Audit log captures master mutations with actor and timestamp. |
| **Phase 4** | **Order-to-Cash (O2C) & Inventory Ledger** | Quotation -> Sales Order -> GST Tax Invoice -> PDF -> Payment Receipt -> Credit Note; append-only Stock Ledger with moving weighted-average valuation (toggleable per company). | 1. Intra-state invoice splits CGST+SGST; inter-state applies IGST automatically.<br>2. Posted invoices reject direct update/delete at both service and DB constraint levels.<br>3. Credit Note reverses revenue, tax, and (if applicable) stock cleanly via linked entries.<br>4. Duplicate posting with same idempotency key returns original result without double-posting.<br>5. Services company completes full O2C flow with zero stock ledger rows created. |
| **Phase 5** | **Procure-to-Pay (P2P) & MVP Reports** | Purchase Order -> Goods Receipt / Purchase Bill -> Payment Made -> Debit Note; Party Ledger, Receivables/Payables Aging, GST Sales/Purchase Registers (CSV exports), Stock Summary & Ledger. | 1. Inbound Goods Receipt updates weighted-average valuation accurately across multiple receipts.<br>2. Debit Note reverses payable, input tax, and stock where applicable.<br>3. Aging totals reconcile exactly to Party Ledger balances and GL Receivables/Payables control accounts.<br>4. GSTR-1/3B export CSVs match posted invoice/note totals to the exact paisa. |
| **Phase 6** | **Hardening, CA Review & Dual-Deployment Launch** | Security audit, performance checks, backup/restore drill, Docker self-hosted smoke test, cloud SaaS staging deploy (R2 + managed Postgres + email adapter), CA/legal sign-off checklist on GST/PDF/DPDP. | 1. End-to-end Playwright suite passes against both cloud-like and self-hosted Docker configs.<br>2. Backup + restore drill verified on clean database with zero data loss.<br>3. CA & legal review sign-off items logged and resolved prior to production compliance claims.<br>4. Production release runbook verified. |
