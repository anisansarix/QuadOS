# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Equal weight to two Indian B2B SMB segments, anchored on the **Accountant / Finance Executive** and **Business Owner / Director** as primary daily users:

- **B2B Trading / Wholesale & Distribution:** Distributors, stockists, and wholesalers selling physical goods across one or more Indian states and warehouses who need connected billing, stock quantities, GST tax splits, valuation, and receivables aging.
- **B2B Services & Agencies:** IT consultancies, digital/creative agencies, and professional service firms billing retainers or milestone invoices who need SAC/GST/TDS tracking, linked quotes-to-receipts, and audit trails without inventory clutter.

Secondary personas:
- **Sales / Operations User:** Creates Quotations and Sales Orders, manages customers and catalog items, and checks available stock (trading companies).
- **Procurement / Store User:** Raises Purchase Orders, records Goods Receipts / Purchase Bills, and tracks warehouse stock movements (trading companies).
- **Organization Admin:** Manages users, roles, branch access, financial-year settings, and reviews audit logs.

## Product Purpose

QuadOS is an India-first, modular ERP web application that gives Indian B2B SMBs a reliable, audit-safe operational core for quoting, invoicing, purchasing, optional inventory control, and double-entry accounting reconciliation without forcing premature enterprise complexity. Success means financial and inventory data never drift, posted records remain immutable and auditable, and teams can prepare GST-ready registers and reconciliations cleanly across multi-GSTIN entities.

## Positioning

A **single modular monolith codebase** that runs identically as a **cloud-hosted multi-tenant SaaS** and a **lightweight self-hosted Docker** deployment (no vendor lock-in, no Redis required at MVP). Unlike tools that force either cloud lock-in, bloated inventory screens on service firms, or mutable spreadsheet-like ledgers, QuadOS pairs dual-deployment parity with:

- Postgres-portable multi-tenancy (`organization_id` + PostgreSQL `FORCE ROW LEVEL SECURITY`).
- Audit-safe immutability and exact decimal arithmetic (`NUMERIC(18,4)` / `Decimal.js`) from day one.
- A unified `GOODS` (HSN) and `SERVICE` (SAC) catalog with company-level Inventory toggles so agencies never wade through warehouse workflows.
- Data-driven, effective-dated India GST, April–March FY numbering, and multi-GSTIN branch rules rather than hardcoded tax rates.

## Operating Context

- **Organizational hierarchy:** `Organization` (tenant boundary) -> `Company` (legal entity identified by PAN, base currency INR, module flags) -> `Branch` (state-level GSTIN registration, State Code, invoice series) -> `Warehouse` (optional, when Inventory is enabled).
- **Locale & time:** Timestamps stored in UTC; Indian business dates, FY cutoffs (April–March), and due dates computed/displayed in `Asia/Kolkata` (IST). INR amounts formatted using Indian numbering (`en-IN`, e.g., `12,34,567.00`).
- **Core workflows in use:**
  - **Order-to-Cash (O2C):** Quotation -> Sales Order (optional) -> Immutable GST Tax Invoice -> Credit Note (`restock_items`) -> Payment Receipt (with optional manual TDS deduction).
  - **Procure-to-Pay (P2P):** Purchase Order -> Goods Receipt / Purchase Bill (AS-2 moving weighted-average stock-in + Input GST) -> Debit Note (`return_stock_items`) -> Payment Made (with TDS double-deduction guard).
  - **Accounting & Reports:** Balanced double-entry journal backbone, Manual Opening Balances (`OB`), Trial Balance, GL Ledger, Party Ledger & AR/AP Aging, GST Sales & Purchase Registers (GSTR-1/3B CSV export), Stock Summary & Ledger, Profit & Loss, FY-aware Balance Sheet.
  - **Output & Compliance Readiness:** Unified server-side PDF templates (Tax Invoice, Credit Note, Quotation, Purchase Order) with UPI QR and async dispatch; NIC Schema v1.1 E-Invoice JSON export, idempotent IRN/Ack/Signed-QR recording, E-Way Bill ₹50k advisory & JSON export, and fail-closed `GspComplianceProvider` boundary.

## Capabilities and Constraints

- **Implemented MVP scope (Phases 0–6):** Platform/Auth/RBAC/RLS/Audit Logs, Masters & GST rules, O2C, P2P, toggleable Inventory (append-only stock ledger, moving weighted-average cost), double-entry accounting backbone & reports, PDF generation & async email/storage dispatch, and NIC E-Invoice/E-Way Bill JSON readiness.
- **Financial & inventory integrity:** Exact decimal arithmetic everywhere (never binary floating point). Posted financial documents, journal entries, and stock ledger rows are immutable; corrections occur strictly via Credit/Debit Notes or explicit reversal entries. Posting and payment operations enforce idempotency keys.
- **Grand-total rounding:** Configurable per Company, defaulting to Nearest Rupee (`round_off` posted to `Rounding Adjustment` GL account); line items and tax components remain exact at `NUMERIC(18,4)`.
- **TDS scope at MVP:** Metadata on `SERVICE` items/vendors plus optional manual TDS deduction lines on Purchase Bills, Payment Receipts, and Payments Made (`TDS Receivable` / `TDS Payable`). Statutory 26Q/24Q filing engines are out of scope.
- **Explicitly out of scope (post-MVP):** HR/Attendance/Payroll (PF/ESI/PT/TDS on salary), Manufacturing/BOM/Work Orders, Batch/Lot/Serial/Expiry tracking, Project Management/Timesheets, CRM pipelines, live government API submissions (NIC/GSTN/e-Way Bill/Account Aggregator), multi-currency consolidation, automated bank reconciliation, and native mobile apps.
- **Legal & statutory boundary (open decision / pre-launch gate):** Engineering outputs do not constitute statutory certification. Before claiming GST, Income Tax/TDS, or DPDP Act compliance in production, tax rules, invoice PDF formats, retention policies, and privacy/consent flows require sign-off by a qualified Chartered Accountant (CA) and legal counsel.
- **Undecided product details:** CSV import for opening balances (deferred to v1.1); regional/Hindi localization requirements; live customer-facing pricing or SaaS packaging.

## Brand Commitments

- **Product name:** QuadOS (India-First Modular ERP).
- **Existing copy & terminology:** Uses Indian statutory and accounting terms consistently (`GSTIN`, `PAN`, `HSN`/`SAC`, `CGST`/`SGST`/`IGST`/`Cess`, `Place of Supply`, `Financial Year (FY)`, `TDS`, `IRN`, `E-Way Bill`, `GSTR-1`/`GSTR-3B`, `Opening Balance`, `Credit Note`, `Debit Note`, `Trial Balance`, `P&L`, `Balance Sheet`).
- **Official wordmark & mark:** Reference image archived at `public/brand/quados-wordmark-reference.jpg` (`Quad` geometric lettering + continuous infinity-`OS` ribbon loop). Vector implementations live in `src/components/brand/QuadOSLogo.tsx`, `src/components/brand/QuadOSMark.tsx`, and `src/app/icon.svg`.

## Evidence on Hand

- **Pre-launch status:** No live customers, testimonials, case studies, pricing sheets, or production benchmarks exist yet. Treat QuadOS as pre-launch with synthetic demos/test data only — never fabricate customer names, quotes, logos, savings claims, or compliance certifications.
- **Repository documentation:**
  - `docs/PRD.md` — Accepted MVP blueprint and resolved product decisions.
  - `docs/ARCHITECTURE.md`, `docs/DATABASE.md`, `docs/SECURITY.md` — System, database, and RLS security architecture.
  - `docs/INDIA_COMPLIANCE_CHECKLIST.md` & `docs/PRODUCTION_READINESS_REVIEW.md` — Compliance boundaries and pre-launch CA/legal sign-off checklist.
  - `docs/USER_GUIDE.md`, `docs/DEPLOYMENT.md`, `docs/OPERATIONS_RUNBOOK.md` — Operational and end-user documentation.

## Product Principles

1. **Dual-deployment parity without lock-in:** Cloud SaaS and self-hosted Docker share the exact same codebase, migrations, and provider interfaces.
2. **Financial integrity before convenience:** Exact decimal math, balanced double-entry postings, and append-only immutability govern every money and stock workflow.
3. **India-first by configuration, not hardcoding:** Multi-GSTIN branches, April–March FY series, HSN/SAC, Place of Supply, and effective-dated tax rules are modeled as data.
4. **Adaptive simplicity across segments:** Trading firms get full warehouse and stock ledger rigor; service firms hide inventory cleanly inside the same app.
5. **Honest compliance boundaries:** Prepare audit-safe, export-ready artifacts while clearly distinguishing software readiness from CA/legal statutory certification.

## Accessibility & Inclusion

No formal accessibility certification target or regional-language requirement has been established yet. Standard web accessibility practices (semantic HTML, labeled form controls, keyboard navigation, readable contrast) apply as baseline engineering hygiene.
