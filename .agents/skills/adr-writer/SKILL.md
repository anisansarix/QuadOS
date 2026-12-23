---
name: adr-writer
description: >-
  Guides creation and formatting of Architecture Decision Records (ADRs) in
  docs/decisions/. Use when recording a significant technical, architectural,
  security, database, or deployment decision for QuadOS.
---

# ADR Writer Skill

Use this skill whenever an approved architectural, database, security, or deployment decision should be captured persistently in `docs/decisions/`.

## Workflow

1. **Confirm decision scope:** Verify the decision is approved or clearly marked as `Proposed`. Do not record unapproved architectural commitments as `Accepted`.
2. **Determine the next sequence number:** List `docs/decisions/` and pick the next zero-padded 3-digit number (for example, `001-...`, `002-...`). Leave `000-template.md` intact.
3. **Copy the template structure:** Read [docs/decisions/000-template.md](../../../docs/decisions/000-template.md) and preserve its sections.
4. **Name the file:** Use lowercase kebab-case: `docs/decisions/NNN-short-decision-title.md`.
5. **Write concise, factual content:**
   - Capture the context and constraints objectively.
   - State the decision clearly.
   - Document at least two realistic alternatives considered and why they were not chosen.
   - List both positive and negative consequences (trade-offs, migration cost, operational impact).
   - Link related ADRs or docs (`docs/ARCHITECTURE.md`, `docs/DATABASE.md`, etc.).
6. **Superseding an existing ADR:** Never rewrite history silently. Create a new ADR that supersedes the old one, and update the old ADR's `Status` to `Superseded by ADR-NNN`.
7. **Verify:** Check that the filename follows `NNN-short-decision-title.md`, `000-template.md` was not overwritten, and all relative links resolve.
