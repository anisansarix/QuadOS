# ADR-003: Shared-DB Multi-Tenancy, RLS & Indian Multi-GSTIN Org Hierarchy

- **Status:** Accepted
- **Date:** 2026-12-23
- **Decision Makers:** Product Owner, Architect

## Context
QuadOS runs as a multi-tenant cloud SaaS where strict tenant data isolation is non-negotiable, while keeping self-hosted Docker deployments simple (single database). Additionally, Indian SMBs frequently operate multiple legal entities (different PANs) or multiple state registrations (different GSTINs under the same PAN), and may run trading companies with warehouses alongside services companies without inventory.

## Decision
1. **Shared-Database Multi-Tenancy with Defense-in-Depth:**
   - Every tenant-owned table includes an explicit, non-null `organization_id` column (indexed appropriately).
   - **Database layer:** Enable PostgreSQL Row-Level Security (RLS) on tenant-owned tables. All tenant-scoped queries execute inside a database transaction that sets the active tenant context via `SET LOCAL` (never session-level `SET`, to prevent pool leakage across requests).
   - **Application layer:** Every service/repository entry point enforces explicit server-side authorization (authenticated user -> active organization membership -> RBAC permission check -> branch/company scope where applicable).
   - **Fail-closed default:** Missing or invalid tenant context causes RLS policies and authorization guards to deny access rather than returning unscoped rows.
2. **Indian Organizational Hierarchy:**
   - `Organization` (tenant boundary, billing/membership scope)
   - `Company` (legal entity identified by PAN; holds Indian FY configuration, INR currency, and module toggle flags such as `inventory_enabled`)
   - `Branch` (state-level registration holding GSTIN, State Code, address, and document numbering series)
   - `Warehouse` (optional physical stock location under a Branch/Company when `inventory_enabled = true`)

## Alternatives Considered
### Option A: Database-per-Tenant
- **Pros:** Strong physical isolation; straightforward single-tenant backup/restore.
- **Cons:** High operational overhead for migrations across hundreds/thousands of databases, connection pooling exhaustion, and poor fit for low-cost SaaS tiers.
- **Reason not chosen:** Overly complex for MVP SMB SaaS; shared DB with RLS provides strong logical isolation with simple migrations.

### Option B: Application-Level `WHERE organization_id = ?` Filtering Only (No RLS)
- **Pros:** Slightly simpler query wrapper; fewer Postgres policy objects to maintain.
- **Cons:** A single forgotten `WHERE` clause in a new query or report leaks cross-tenant data immediately.
- **Reason not chosen:** Unacceptable blast radius for financial/ERP data; PostgreSQL RLS provides a mandatory database-enforced safety net.

### Option C: Flat Single-Company Tenant Model (One GSTIN per Account)
- **Pros:** Fewer foreign keys and simpler onboarding form.
- **Cons:** Forces Indian businesses with two state GSTINs or separate PAN entities into disconnected accounts with broken reporting and user management.
- **Reason not chosen:** Retrofitting multi-GSTIN hierarchy later requires invasive schema and numbering migrations.

## Consequences
### Positive
- Cross-tenant leakage requires bypassing **both** explicit server-side authorization and PostgreSQL RLS.
- Transaction-scoped `SET LOCAL` is safe with connection pooling.
- Clean support for single-branch agencies, multi-state distributors, and multi-PAN business groups from the same schema.
- Same schema works smoothly for single-tenant self-hosted Docker (one `Organization` row) and multi-tenant SaaS.

### Negative / Trade-offs
- Database migrations and queries must consistently maintain RLS policies, non-superuser runtime roles, and integration tests covering tenant isolation.
- Background jobs (`pg-boss`) must explicitly re-establish tenant context (`SET LOCAL`) inside each job transaction before touching tenant tables.
- Extra hierarchy levels (`company_id`, `branch_id`) add small join/scoping discipline to masters and documents.

## Related Documents
- [PRD](../PRD.md)
- [ADR-002: Postgres-Portable Core](./002-postgres-portable-core.md)
- [Database Design](../DATABASE.md) *(to be populated in Phase 1.2)*
- [Security & Compliance](../SECURITY.md) *(to be populated in Phase 1.2)*
