# QuadOS — Agent Instructions (`AGENTS.md`)

**Project:** QuadOS — India-first modular ERP web application (single modular monolith codebase for cloud-hosted multi-tenant SaaS and lightweight self-hosted Docker deployments).
**MVP Segments:** Indian B2B Trading & Wholesale/Distribution; Indian B2B Services & Agencies.
**Current Status:** Phase 0.2 (Repository & docs skeleton). Application code starts only after Phase 1 blueprint approval.

## Mandatory Safety & Approval Guardrails

1. **No unapproved destructive or architectural changes:** Never run destructive commands, delete data, add major dependencies, or alter core architecture without explicit approval.
2. **Zero secrets in Git:** Never commit secrets, `.env` files, API keys, certificates, or credentials. Never print secret values or tokens in terminal output.
3. **PowerShell 5.1 compatibility on Windows:** On this Windows host, terminal commands run in **Windows PowerShell 5.1**. Do not use `&&` or `||` command chaining; separate statements with `;` (checking `$LASTEXITCODE`/`$?`) or run individual calls. Do not assume bash utilities (`grep`, `head`, `tail`, `rm -rf`).
4. **Evidence-based verification:** Never claim a task, test, lint check, or build succeeded without fresh command output evidence from the current session. If a tool or check was not run or failed, state that plainly.
5. **Financial & inventory integrity:** All financial, tax, and quantity calculations must use exact decimal arithmetic (never binary floating point such as raw JS `number` arithmetic). Posted financial and inventory records must be immutable and auditable—corrections occur via explicit reversal/adjustment entries, never destructive overwrites or hard deletes.

## Core Architecture Principles

- **Single modular monolith:** Organize domain capabilities behind clear module boundaries so cloud SaaS and self-hosted Docker run the same codebase.
- **Multi-tenant safety by default:** Tenant scoping and authorization must be enforced explicitly on every read/write path (details pending `docs/SECURITY.md` and `docs/DATABASE.md`).
- **India-first compliance readiness:** Keep GST, HSN/SAC, invoice numbering, and financial-year rules explicit and configurable rather than hardcoded.
- **Read before edit:** Inspect existing files, conventions, and related docs before modifying anything. Keep changes minimal and scoped to the active task.
- **Keep docs synchronized:** Significant architectural choices belong in `docs/decisions/` (use the `adr-writer` skill in `.agents/skills/adr-writer/SKILL.md`).

## Workspace Conventions

- **Line endings:** `.gitattributes` enforces LF for code, config, SQL, Markdown, and Docker files.
- **Engineering standards:** See `.agents/rules/quados-engineering.md` (loaded on relevant engineering tasks).
- **ADR creation:** Use `.agents/skills/adr-writer/SKILL.md`.
- **Operational skills:** Use `.agents/skills/db-migration/SKILL.md`, `.agents/skills/tdd-and-verification/SKILL.md`, and `.agents/skills/security-review/SKILL.md`.

## Key Documentation References

- Product requirements: `docs/PRD.md`
- System architecture: `docs/ARCHITECTURE.md`
- Database design: `docs/DATABASE.md`
- Security & compliance: `docs/SECURITY.md`
- Development workflow: `docs/DEVELOPMENT_WORKFLOW.md`
- Deployment model: `docs/DEPLOYMENT.md`
- Architecture decisions: `docs/decisions/`
- Roadmap: `docs/roadmap/README.md`

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
