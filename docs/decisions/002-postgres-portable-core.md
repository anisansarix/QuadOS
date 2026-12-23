# ADR-002: Postgres-Portable Core (Option A) & Cloud/Self-Hosted Adapters

- **Status:** Accepted
- **Date:** 2026-12-23
- **Decision Makers:** Product Owner, Architect

## Context
QuadOS requires true parity between cloud-hosted SaaS and self-hosted Docker deployments using a single codebase and a single migration history. Vendor lock-in to cloud-proprietary auth, storage, or database extensions would complicate self-hosting, increase infrastructure footprint, and weaken portability.

External licensing and pricing facts verified as of **2026-12-23**:
- **Better Auth:** MIT license; provides an organization plugin natively backed by PostgreSQL tables via Drizzle.
- **`pg-boss`:** MIT license; PostgreSQL-backed job queue avoiding Redis.
- **Cloudflare R2:** 10 GB free tier, \$0 egress fees, and \$0.0185/GB-month standard storage starting Jan 1, 2027.
- **License hygiene:** Prefer MIT/Apache 2.0; avoid AGPL dependencies in application code.

## Decision
Adopt **Option A — Postgres-Portable Core**:
- **Database:** Standard PostgreSQL 16+ (no proprietary cloud-only extensions).
- **ORM & Migrations:** Drizzle ORM with standard SQL migrations runnable against any PostgreSQL 16+ instance.
- **Authentication:** Better Auth (MIT) with the organization plugin storing auth/session/org tables in the application database.
- **File Storage Adapter:** Abstracted `StorageProvider` interface:
  - Cloud SaaS: S3-compatible adapter targeting Cloudflare R2 (default).
  - Self-Hosted: Local filesystem volume adapter or optional S3-compatible endpoint (e.g., MinIO).
- **Email Adapter:** Abstracted `EmailProvider` interface:
  - Cloud SaaS: Resend or AWS SES.
  - Self-Hosted: Standard SMTP adapter.
- **Self-Hosted Minimum Footprint:** 2 Docker containers (`app` + `postgres:16+`), with optional external S3/SMTP configuration via environment variables.

## Alternatives Considered
### Option B: Full Supabase Stack Coupling (Supabase Auth, Storage, Edge Functions, PostgREST)
- **Pros:** Fast initial prototyping; managed dashboard and built-in auth/storage services out of the box.
- **Cons:** Self-hosting the full Supabase stack requires a heavy multi-container Docker deployment (Kong, GoTrue, PostgREST, Studio, Realtime, Storage, etc.); couples business logic and auth flows to Supabase-specific APIs and patterns.
- **Reason not chosen:** Conflicts with the requirement for a lightweight self-hosted Docker deployment and clean PostgreSQL portability. *(Note: Managed Supabase Postgres can still be used solely as a PostgreSQL 16+ database host in the cloud without adopting proprietary Supabase SDKs.)*

### Option C: Cloud-Specific PaaS Coupling (Vendor-locked Auth, Queues & Object Store)
- **Pros:** Tight integration with a single cloud vendor's ecosystem.
- **Cons:** Makes self-hosted Docker deployments require conditional forks or separate infrastructure rewrites.
- **Reason not chosen:** Violates the single-codebase dual-deployment requirement.

## Consequences
### Positive
- Self-hosted deployment needs only `app` + `postgres:16+` (no Redis, no multi-service auth stack).
- Cloud infrastructure can switch between any PostgreSQL 16+ provider (RDS, Neon, Supabase Postgres, self-managed) and any S3-compatible store with environment variable changes only.
- Predictable cloud storage economics with R2 (\$0 egress for invoice PDFs and attachments; verified 2026-12-23).
- Full ownership of auth/session schema and migration history inside Drizzle.

### Negative / Trade-offs
- Team owns auth configuration, password/session security settings, email verification flows, and CSRF/cookie hardening directly via Better Auth rather than delegating to a hosted auth UI.
- Storage and email adapters add a thin abstraction layer that must be tested against both local/SMTP and cloud/S3-compatible implementations.

## Related Documents
- [PRD](../PRD.md)
- [ADR-001: Modular Monolith & Tech Stack](./001-modular-monolith-and-tech-stack.md)
- [ADR-003: Multi-Tenancy & Org Hierarchy](./003-multi-tenancy-and-org-hierarchy.md)
- [Deployment Guide](../DEPLOYMENT.md)

## Addendum (2026-12-23 — Phase 3.1 Implementation Refinement)
Better Auth (MIT) is used strictly for **identity and sessions** (`auth_users`, `auth_sessions` with `active_organization_id`, `auth_accounts`, `auth_verifications`), while QuadOS owns `organizations`, `roles`, and `organization_memberships` directly. This avoids conflicts with Better Auth's organization plugin internals and keeps all tenant business and RBAC tables under uniform PostgreSQL `FORCE ROW LEVEL SECURITY`.
