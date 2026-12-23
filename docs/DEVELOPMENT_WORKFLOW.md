# QuadOS — Development Workflow

- **Status:** Accepted (Phase 1.2 Technical Blueprint)
- **Last Updated:** 2026-12-23
- **Related Docs:** [AGENTS.md](../AGENTS.md), [Architecture](./ARCHITECTURE.md), [Database](./DATABASE.md), [Roadmap](./roadmap/README.md)

## 1. Git Branching, Commits & PR Checklist

- **Branching:** Short-lived branches off `main` (e.g., `feat/o2c-tax-invoice`, `fix/rls-policy-payments`, `docs/phase-1-blueprints`). Keep PRs focused and small.
- **Commits:** Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
- **PR Review Checklist:**
  - Strict TypeScript passes with zero `any` bypasses or `@ts-ignore`.
  - Financial math uses `Decimal.js` / `NUMERIC(18,4)` (no binary floats).
  - New tenant-owned tables include `organization_id`, `ENABLE` + `FORCE ROW LEVEL SECURITY`, policies, and `quados_app` grants.
  - Authorization (`authorize()`) and Zod validation present on every new mutation/route.
  - Tests added/updated and exact command outputs captured before claiming completion.
  - Architectural changes documented via the [adr-writer skill](../.agents/skills/adr-writer/SKILL.md).

## 2. Local Development Setup (Planned for Phase 2)

- **Prerequisites:**
  - **Node.js 24 LTS** (installed: `v24.22.3`) + **`npm` (`11.19.1`, `package-lock.json`)** — active package manager (Corepack `enable` requires elevated permissions on Windows).
  - **PostgreSQL 16+** (native local `postgresql-16.16` or Docker Compose v2).
  - **PostgreSQL client (`psql`)** (installed at `C:\Program Files\PostgreSQL\16\bin\psql.exe` on local Windows dev host).
- **Database & Test Scripts:**
  - `npm run db:generate` — generate Drizzle SQL migrations from `src/server/db/schema/`.
  - `npm run db:migrate` — apply migrations to `quados_dev` via `DATABASE_MIGRATION_URL` (`quados_migrator`).
  - `npm run db:migrate:test` — apply migrations to `quados_test` via `TEST_DATABASE_MIGRATION_URL` (`quados_migrator`).
  - `npm run test` — run fast Vitest unit tests (`*.test.ts`, excluding `*.integration.test.ts`).
  - `npm run test:integration` — run Vitest PostgreSQL 16 RLS integration tests (`*.integration.test.ts`) against `TEST_DATABASE_URL` (`quados_app`).
- **Windows PowerShell 5.1 Rules:**
  - Use `;` (and check `$LASTEXITCODE`) instead of `&&` or `||`.
  - Do not assume bash utilities (`grep`, `head`, `tail`, `rm -rf`).
  - Line endings are enforced automatically via `.gitattributes` (LF for code/SQL/Docker/Markdown; CRLF for `.ps1`/`.bat`/`.cmd`).
- **Standard Local Loop (Phase 2+):**
  1. Start local PostgreSQL 16+ container via Docker Compose.
  2. Copy `.env.example` to `.env.local` (never committed).
  3. Apply Drizzle migrations via `quados_migrator` and run seed script.
  4. Run dev server and test suite locally.

## 3. Testing Pyramid & Coverage Gates

| Layer | Tool | Focus & Mandatory Assertions |
| :--- | :--- | :--- |
| **Unit Tests** | Vitest | `Decimal.js` arithmetic, INR rounding (`nearest_rupee` vs. `exact_paise`), GST Place of Supply splits (`CGST+SGST` vs. `IGST`), effective-dated tax lookups, moving weighted-average stock cost, FY sequence string formatting. |
| **DB Integration Tests** | Vitest + real PostgreSQL 16+ | Atomic multi-module posting transactions, double-entry balance (`SUM(debit) = SUM(credit)`), gap-free concurrent FY numbering, idempotency replay/mismatch, append-only immutability rejections, and **mandatory cross-tenant RLS negative tests** (connecting as `quados_app` `NOBYPASSRLS`, asserting Tenant A cannot read/modify/delete Tenant B rows). |
| **End-to-End (E2E) Tests** | Playwright | Auth & Org/Company/Branch/Warehouse onboarding, Trading O2C + Inventory flow (including Credit Note `restock_items=true/false`), Services O2C flow (zero stock ledger rows), P2P + manual TDS deduction line, GST register export reconciliation. |

## 4. GitHub Actions CI Blueprint (Planned for Phase 2)

Every PR targeting `main` runs:
1. Lockfile-frozen install (`--frozen-lockfile`).
2. Lint & formatting check.
3. Strict TypeScript typecheck (`tsc --noEmit`).
4. Vitest unit tests.
5. Ephemeral `postgres:16-alpine` service container: apply migrations as `quados_migrator`, run integration & **negative RLS tests** as `quados_app`.
6. Production build check (`next build` with `output: 'standalone'`).
7. Dependency audit (`audit` check + license check against AGPL in app deps).

## 5. Antigravity AI Orchestration & Tooling Policy

- **Task Scoping:** Execute small, verifiable phases with explicit Included / Excluded scope and acceptance criteria.
- **Evidence-Backed Completion:** Agents must verify via real command outputs (`git status`, tests, build logs) and never claim success without fresh output evidence.
- **Rule & Skill Hygiene:** Keep `AGENTS.md` lean (target < 6 KB; hard limit 24 KB per file, 20k aggregate always-on token budget). Store specialized procedures as progressive-disclosure skills under `.agents/skills/<name>/SKILL.md`.
- **External Agent-Tooling Adoption Policy (Verified & Phased):**
  - **Phase 2 (Selective Cherry-Pick):** Evaluate and cherry-pick focused engineering patterns from `addyosmani/agent-skills` and `ciembor/agent-rules-books` only where they directly solve QuadOS needs (converted into concise `.agents/` rules/skills).
  - **Explicitly Avoid:** Do **not** blindly install the full `affaan-m/ECC` bundle (high context/maintenance overhead for an MVP modular monolith).
  - **Phase 3 / Phase 4 Evaluation:** Re-evaluate `Graphify-Labs/graphify` once the QuadOS codebase exceeds ~50+ code/SQL files to assess whether dependency-graph indexing adds meaningful value over native search.
