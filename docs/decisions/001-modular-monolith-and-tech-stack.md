# ADR-001: Modular Monolith Architecture & Core Tech Stack

- **Status:** Accepted
- **Date:** 2026-12-23
- **Decision Makers:** Product Owner, Architect

## Context
QuadOS is an India-first B2B ERP targeting Trading/Wholesale and Services/Agencies SMBs. It must run identically as both a cloud-hosted multi-tenant SaaS and a lightweight self-hosted Docker deployment. The team needs high development velocity, strong compile-time safety, atomic cross-module transactions (e.g., posting an invoice must update numbering, stock ledger, and double-entry journal in a single transaction), and minimal operational overhead at MVP.

## Decision
Build QuadOS as a **single modular monolith** using the following core stack:
- **Web Framework:** Next.js (App Router) with strict TypeScript.
- **UI Layer:** Tailwind CSS + shadcn/ui (MIT-licensed copy-in components).
- **Database & ORM:** PostgreSQL 16+ with Drizzle ORM.
- **Background Jobs:** `pg-boss` (MIT) backed directly by PostgreSQL—no Redis required at MVP.
- **Testing:** Vitest (unit/integration) and Playwright (end-to-end).
- **License Policy:** Prefer MIT and Apache 2.0 dependencies; avoid AGPL dependencies in application code.

Domain capabilities are separated into explicit internal modules (`platform`, `auth-tenancy`, `masters`, `accounting`, `inventory`, `o2c`, `p2p`, `reports`) with documented unidirectional dependency rules.

## Alternatives Considered
### Option A: Microservices (Separate Auth, Inventory, Billing, Accounting Services)
- **Pros:** Independent deployment and scaling per service; hard runtime boundaries.
- **Cons:** Breaks single-database ACID transactions needed for invoice + stock + journal posting; introduces distributed saga complexity, inter-service networking, and heavy self-hosted Docker deployments.
- **Reason not chosen:** Premature complexity with high risk to financial atomicity and self-hosted simplicity at MVP.

### Option B: Separate Backend (NestJS / FastAPI) + SPA Frontend + Redis Queue
- **Pros:** Clear client/server repository split; familiar patterns for larger multi-team orgs.
- **Cons:** Adds an extra runtime/container, duplicate type boundaries, and Redis operational overhead for both SaaS and self-hosted SMB users.
- **Reason not chosen:** Next.js App Router + `pg-boss` keeps the MVP to a single application runtime and a 2-container Docker footprint while preserving clean modular boundaries internally.

## Consequences
### Positive
- Atomic PostgreSQL transactions span document posting, sequence allocation, inventory movements, and journal entries without distributed consensus.
- End-to-end TypeScript strictness across DB schema, domain services, API handlers, and UI.
- Zero Redis dependency lowers hosting cost and simplifies self-hosted Docker installation.
- Straightforward refactoring path if a specific module ever requires extraction post-MVP.

### Negative / Trade-offs
- Module boundaries must be enforced via code structure, imports, and code review rather than network barriers.
- Heavy CPU-bound jobs (such as large batch PDF rendering) must be carefully isolated to background workers to avoid degrading interactive requests.
- `pg-boss` polling load should be monitored as high-throughput SaaS tenants scale (Redis/external queues remain a future option if ever needed).

## Related Documents
- [PRD](../PRD.md)
- [Roadmap & Module Dependency Graph](../roadmap/README.md)
- [ADR-002: Postgres-Portable Core](./002-postgres-portable-core.md)
- [ADR-004: Financial Integrity & Indian GST Modeling](./004-financial-integrity-and-indian-gst-modeling.md)
