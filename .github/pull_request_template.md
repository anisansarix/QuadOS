## Summary
<!-- Briefly describe what changed and why. -->

## Scope & Related Docs
- Phase / Task:
- Related PRD / ADR (if applicable):

## Checklist
- [ ] Changes are scoped strictly to the task (no unapproved architecture or dependency additions).
- [ ] Significant architectural decisions are captured via `.agents/skills/adr-writer/SKILL.md`.
- [ ] **Database / RLS:** Any new tenant-scoped table includes `organization_id`, composite `UNIQUE (organization_id, id)`, `ENABLE` + `FORCE ROW LEVEL SECURITY`, fail-closed `quados_app` policy, AND explicit `FOR ALL TO "quados_migrator"` owner policy (forward-only migration).
- [ ] **Financial / Audit:** Exact decimal arithmetic (`Decimal.js` / `NUMERIC(18,4)`) used; posted records remain immutable.
- [ ] **Security:** Server-side auth/authorization, Zod validation, and secret redaction respected; zero secrets committed.
- [ ] **Verification:** Fresh outputs captured for `format:check`, `typecheck`, `lint`, `test`, `test:integration`, `build`, and `test:e2e` (as applicable).
