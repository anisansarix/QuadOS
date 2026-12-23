---
name: tdd-and-verification
description: >-
  Guides the QuadOS testing pyramid, red-green-refactor workflow, and
  evidence-based verification across Vitest unit tests, PostgreSQL 16
  integration/RLS tests, and Playwright E2E smoke tests. Use when implementing
  features, fixing bugs, or verifying readiness before completion.
---

# QuadOS TDD & Verification Skill

Never claim a test, lint check, typecheck, migration, or build passed without fresh command output evidence from the current session.

## Testing Pyramid

| Layer | Command | Scope |
| :--- | :--- | :--- |
| **1. Unit** | `npm run test` | Pure domain rules (`Decimal.js`, rounding, GST Place of Supply, `Asia/Kolkata` FY boundaries, weighted-average stock math). Runs `*.test.ts`, excludes `*.integration.test.ts`. |
| **2. DB Integration** | `npm run test:integration` | Real PostgreSQL 16 (`quados_test`) using `quados_app` (`NOBYPASSRLS`): atomic postings, double-entry balance, idempotency, gap-free FY sequences, and negative cross-tenant RLS + pool non-leakage tests. |
| **3. E2E Smoke / Flows** | `npm run build` then `npm run test:e2e` | Built standalone server (`node scripts/e2e/run-standalone.mjs`) connected to `quados_test` on `127.0.0.1:3100`. |

## Red-Green-Refactor Loop

1. **Red:** Write the narrowest failing test defining the expected invariant or reproducing the bug.
2. **Green:** Write the minimal production change required to pass the test without speculative abstractions.
3. **Refactor:** Clean up duplication/clarity while keeping all tests green.

## Pre-Completion Verification Sequence

On Windows PowerShell 5.1, run commands individually or separated by `;` (never `&&` or `||`):

1. `npm run format:check`
2. `npm run typecheck`
3. `npm run lint`
4. `npm run test`
5. `npm run db:migrate:test` (when migrations changed; re-run to confirm idempotency)
6. `npm run test:integration` (when DB/auth/tenancy/ledger code changed)
7. `npm run build`
8. `npm run test:e2e` (when UI/routes/health/security headers changed)

## Failure Reporting

- If a tool, database, or test is blocked or fails, report the exact error plainly and do not mark the step complete.
- Never relax RLS policies, skip failing tests, or weaken TypeScript strictness to force a green result.
