# ADR-004: Financial Integrity, Immutability & Data-Driven Indian GST Modeling

- **Status:** Accepted
- **Date:** 2026-12-23
- **Decision Makers:** Product Owner, Architect

## Context
ERP systems fail silently when they use binary floating-point math, allow destructive edits to posted invoices/ledgers, or hardcode statutory tax rates in application code. Indian GST compliance also depends on April–March financial-year document numbering, branch-level GSTINs, HSN/SAC codes, and Place of Supply rules determining intra-state (`CGST + SGST`) versus inter-state (`IGST`) tax splits.

## Decision
1. **Exact Decimal Arithmetic Everywhere:**
   - Persist monetary values, tax rates, discounts, unit costs, and quantities in PostgreSQL using `NUMERIC(18,4)` (exact fixed-point decimal; never `FLOAT`/`DOUBLE PRECISION`/`REAL`).
   - Perform all runtime financial and quantity calculations in TypeScript using `Decimal.js` (never raw JS `number` arithmetic). Rounding occurs explicitly at defined boundary steps using documented rounding rules.
2. **Immutable Posted Records & Reversal-Only Corrections:**
   - Draft documents may be edited freely. Once a financial document (GST Tax Invoice, Purchase Bill, Credit Note, Debit Note, Payment Receipt, Payment Made) is **posted**, it becomes immutable.
   - Corrections must occur via linked **Credit Notes**, **Debit Notes**, or explicit **reversal/adjustment entries**. Hard deletes and destructive overwrites of posted documents, journal entries, or stock ledger rows are disallowed.
3. **Atomic Posting & Idempotency:**
   - Posting executes inside a single PostgreSQL transaction that atomically allocates the document number, locks/validates state, writes immutable document snapshots, inserts stock ledger entries (if applicable), and writes balanced double-entry journal lines (`sum(debits) = sum(credits)`).
   - Posting and payment endpoints enforce **idempotency keys** so retries never produce duplicate documents, numbers, or journal entries.
4. **Effective-Dated, Data-Driven Indian GST & FY Rules:**
   - GST rates, HSN/SAC mappings, and Place of Supply tax split rules live in effective-dated database tables rather than hardcoded constants.
   - Posted invoice line items snapshot the applied HSN/SAC, tax rate, Place of Supply, and computed CGST/SGST/IGST amounts so historical documents never change when tax rates are revised later.
   - Document numbering sequences are scoped by `branch_id` (GSTIN), document type, and **Indian Financial Year (April 1 – March 31)**.
5. **Engineering Readiness vs. Legal/CA Certification Boundary:**
   - QuadOS implements accurate, auditable calculation and export primitives (GSTR-1/3B export-ready registers). However, **engineering implementation does not constitute legal or tax certification**. Formal review and sign-off by a qualified Chartered Accountant (CA) and legal counsel are required before production claims of statutory GST, TDS, or DPDP Act compliance.

## Alternatives Considered
### Option A: Raw JS `number` / Integer Paise Only
- **Pros:** Native language ergonomics; integer paise avoids float drift for final totals.
- **Cons:** Integer paise breaks down for fractional unit prices, tax percentages, discounts, and weighted-average inventory costs (e.g., `₹12.3456/unit`); raw `number` causes binary rounding bugs.
- **Reason not chosen:** `NUMERIC(18,4)` + `Decimal.js` handles unit rates, quantities, taxes, and totals uniformly without precision loss.

### Option B: Mutable Invoices ("Edit Invoice in Place")
- **Pros:** Familiar to casual spreadsheet users fixing typos quickly.
- **Cons:** Breaks audit trail, invalidates issued PDFs, drifts GSTR-1/3B exports after filing, and corrupts double-entry ledger reconciliation.
- **Reason not chosen:** Violates fundamental accounting/ERP integrity and Indian GST audit expectations.

### Option C: Hardcoded GST Slabs (5%, 12%, 18%, 28%) in Application Code
- **Pros:** Fast to implement initially.
- **Cons:** Requires code deploys for tax rate changes, exemptions, or effective-date transitions; risks corrupting historical invoices on re-render.
- **Reason not chosen:** Tax rules must be data-driven, effective-dated, and snapshotted onto posted documents.

## Consequences
### Positive
- Zero binary floating-point rounding drift across invoices, weighted-average stock valuation, and ledger journals.
- Complete, tamper-evident audit trail compatible with future statutory accounting expansion.
- Safe retry semantics for unstable SMB internet connections via idempotency keys.
- Future tax slab or regulatory updates require data configuration rather than code rewrites.

### Negative / Trade-offs
- `Decimal.js` serialization and explicit conversion at DB/JSON boundaries add minor boilerplate compared to raw JS numbers.
- Users accustomed to editing issued invoices must follow a Draft -> Post -> Credit/Debit Note workflow (clear UX guidance is required).
- Gap-free FY numbering requires row-level locking inside the posting transaction, which must be kept short and tested under concurrency.

## Related Documents
- [PRD](../PRD.md)
- [Roadmap](../roadmap/README.md)
- [ADR-001: Modular Monolith & Tech Stack](./001-modular-monolith-and-tech-stack.md)
- [ADR-003: Multi-Tenancy & Org Hierarchy](./003-multi-tenancy-and-org-hierarchy.md)
- [Database Design](../DATABASE.md) *(to be populated in Phase 1.2)*
