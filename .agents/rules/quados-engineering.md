---
description: Code quality, TypeScript strictness, financial correctness, and verification standards for QuadOS engineering tasks.
trigger: model_decision
---

# QuadOS Engineering Standards

Apply this rule when designing, writing, reviewing, or refactoring application code, database schemas, tests, or configuration.

## Code Quality & Structure

- Prefer small, cohesive modules with explicit public boundaries.
- Keep domain logic separate from UI components, route handlers, and transport serialization.
- Avoid speculative abstractions; build only what the approved task requires.
- Keep files and functions focused, readable, and consistent with surrounding conventions.

## TypeScript Strictness

- Maintain strict TypeScript settings (no implicit `any`, handle `null`/`undefined` explicitly).
- Avoid unsafe type assertions (`as unknown as ...`) and `// @ts-ignore`; fix root type issues instead.
- Validate external inputs (HTTP payloads, form data, query params, environment variables) at system boundaries.
- Prefer discriminated unions and explicit domain types over loose strings or untyped bags.

## Financial, Tax & Audit Correctness

- Use exact decimal representations/arithmetic for money, tax rates, discounts, FX, and inventory quantities—never binary floating point.
- Treat posted ledger, invoice, payment, and stock-movement records as immutable. Use reversal/adjustment entries with audit metadata rather than destructive updates or deletes.
- Ensure state transitions (draft -> posted -> reversed/cancelled) are explicit, validated, and atomic.

## Database & Security Discipline

- Every tenant-owned query and mutation must enforce tenant isolation explicitly.
- Keep migrations reviewable, deterministic, and backward-safe where possible.
- Never interpolate untrusted input into SQL, shell commands, or HTML.
- Fail closed on missing auth/permission checks.

## Verification Standards

- Run the narrowest relevant checks (typecheck, lint, unit/integration tests, or build) after code changes.
- Report exact command outcomes and errors. Never claim verification passed without observing command output.
- On Windows PowerShell 5.1, use `;` (checking `$LASTEXITCODE`) instead of `&&` or `||`.
