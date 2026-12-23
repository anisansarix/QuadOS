# QuadOS — Product Requirements Document (PRD)

- **Status:** Accepted (MVP Blueprint)
- **Last Updated:** 2026-12-23
- **Target Architecture:** Single modular monolith (Option A — Postgres-Portable Core)

## 1. Vision & Goals

QuadOS is an India-first, production-grade modular ERP web application built as a single codebase supporting both **cloud-hosted multi-tenant SaaS** and **lightweight self-hosted Docker** deployments.

**Primary MVP Goals:**
1. Give Indian B2B SMBs a reliable, audit-safe operational core for quoting, invoicing, purchasing, optional inventory control, and basic accounting reconciliation without forcing premature enterprise complexity.
2. Enforce exact decimal arithmetic, immutable posted records, and tenant isolation from day one so financial data never drifts or requires a rewrite when scaling to full statutory accounting.
3. Deliver genuine India-first GST readiness (multi-GSTIN branches, April–March FY numbering, HSN/SAC, Place of Supply CGST+SGST vs. IGST) through data-driven, effective-dated rules rather than hardcoded tax rates.

## 2. Target Segments & Personas

QuadOS MVP serves two Indian B2B SMB segments through a single unified item catalog and company-level module flags:

| Segment | Typical Business Profile | Core Pain Points Solved |
| :--- | :--- | :--- |
| **B2B Trading / Wholesale & Distribution** | Distributors, stockists, and wholesalers selling physical goods across one or more Indian states/warehouses. | Disconnected billing vs. stock quantities; manual GST tax split errors; missed receivables aging; ad-hoc spreadsheet valuation; multi-branch GSTIN numbering confusion. |
| **B2B Services / Agencies** | IT consultancies, digital/creative agencies, professional service firms billing retainers or milestone invoices. | Clunky inventory-heavy ERPs that get in the way; SAC/GST/TDS tracking in spreadsheets; unlinked quotes/invoices/receipts; weak audit trail for invoice adjustments. |

### Key MVP Personas
- **Business Owner / Director:** Configures companies/branches, monitors receivables/payables aging, cash position, and GST registers.
- **Accountant / Finance Executive:** Issues/verifies GST Tax Invoices, records receipts/payments, issues Credit/Debit Notes, exports GST registers for CA filing.
- **Sales / Operations User:** Creates Quotations and Sales Orders, manages customers and catalog items, checks available stock (trading companies).
- **Procurement / Store User:** Raises Purchase Orders, records Goods Receipts / Purchase Bills, tracks warehouse stock movements (trading companies).
- **Organization Admin:** Manages users, roles, branch access, financial-year settings, and reviews audit logs.

## 3. Organizational Hierarchy & Module Toggles

QuadOS models Indian multi-entity and multi-GSTIN businesses natively:

```text
Organization (Tenant boundary — isolated by organization_id + PostgreSQL RLS)
└── Company (Legal entity identified by PAN; owns FY config, currency INR, module flags)
    └── Branch (State-level registration holding GSTIN, State Code, address, invoice series)
        └── Warehouse (Optional; used when inventory tracking is enabled for the company)
```

- **Company-level module flags** allow a Services/Agency company to disable Inventory/Warehouses cleanly while keeping the same codebase and schema as a Trading company.
- A single Organization may manage multiple Companies (different PANs) and multiple Branches per Company (different state GSTINs).

## 4. Unified Goods & Services Catalog

Every sellable or purchasable item lives in a unified catalog with an explicit `item_type`:

| Attribute | `GOODS` | `SERVICE` |
| :--- | :--- | :--- |
| **Tax Classification** | HSN code | SAC code |
| **Inventory Tracking** | Optional boolean (enabled by default for trading companies when Inventory module is on) | Always `false` (never creates stock ledger entries) |
| **Unit of Measure (UoM)** | Physical unit (e.g., PCS, KG, BOX, LTR) | Service unit (e.g., HRS, DAYS, MONTH, NOS, PROJECT) |
| **Tax Category / Rule** | Mapped to effective-dated GST rule | Mapped to effective-dated GST rule |
| **TDS Metadata** | Not applicable by default | Optional TDS section code & default rate reference (schema/metadata readiness only at MVP) |

## 5. MVP Scope (In-Scope Workflows)

### 5.1 Platform & Masters
- Authentication and organization membership/invitations (Better Auth with organization plugin).
- Setup wizard/forms for `Organization`, `Company` (PAN, base currency INR, module flags), `Branch` (GSTIN, State Code, default tax registration), and optional `Warehouse`.
- April–March Indian Financial Year (FY) configuration and branch-scoped document numbering series.
- Role-Based Access Control (RBAC) enforcing permissions server-side on every read/write path.
- Append-only Audit Log capturing actor, timestamp, entity, action, and before/after context for sensitive master and document state changes.
- Master CRUD (with soft-archive, never hard-delete once referenced): Customers, Vendors, Items/Services, UoMs, Tax Rates/Rules (effective-dated).

### 5.2 Order-to-Cash (O2C)
- **Quotation:** Draft, revise, approve/send, convert to Sales Order or directly to GST Tax Invoice.
- **Sales Order (optional):** Track customer commitment and quantities ordered vs. invoiced.
- **GST Tax Invoice:**
  - Tax split automatically determined from supplier Branch State Code vs. Place of Supply State Code (`CGST + SGST` for intra-state; `IGST` for inter-state).
  - Immutable once **posted** (draft -> posted transition runs atomically with numbering sequence, stock ledger entry if applicable, and double-entry journal entry).
  - Printable/downloadable PDF output with GSTINs, HSN/SAC summary, tax breakup, and INR formatting.
- **Payment Receipt:** Full/partial receipt against one or more posted invoices; unallocated advance balance supported cleanly.
- **Credit Note:** Mandatory correction mechanism for posted invoices (returns, rate revisions, cancellations); references original invoice and reverses tax/revenue/stock as applicable.

### 5.3 Procure-to-Pay (P2P)
- **Purchase Order:** Draft, approve/send, convert to Goods Receipt / Purchase Bill.
- **Goods Receipt / Purchase Bill:**
  - Records vendor invoice number/date, HSN/SAC, Place of Supply, and GST input tax breakup.
  - Supports receiving physical goods into a Warehouse (creating inbound stock ledger entries when Inventory is enabled) or booking services directly.
  - Immutable once posted; posts balanced double-entry journal entry atomically.
- **Payment Made:** Full/partial settlement against posted Purchase Bills.
- **Debit Note:** Mandatory correction mechanism for posted Purchase Bills (purchase returns, rate adjustments); references original bill.

### 5.4 Inventory (Toggleable per Company)
- **Append-only Stock Ledger:** Every stock movement (receipt, issue, credit/debit return, opening balance, manual adjustment with reason) inserts an immutable ledger row.
- **No direct balance mutation:** Current on-hand quantities and valuations are derived from / atomically maintained strictly through ledger entries inside the same DB transaction.
- **Valuation Method:** Basic moving weighted-average cost per item/warehouse.
- **Multi-warehouse support:** Stock movements and balances scoped to `warehouse_id`.

### 5.5 Minimal Double-Entry Ledger Backbone
- System-managed Chart of Accounts seeded per Company (Receivables, Payables, Sales/Service Revenue, Purchases/COGS, Inventory Asset, Output CGST/SGST/IGST, Input CGST/SGST/IGST, Cash/Bank, Rounding Adjustment).
- Every posted Invoice, Purchase Bill, Credit Note, Debit Note, Payment Receipt, and Payment Made automatically writes a **balanced journal entry** (sum of debits = sum of credits in exact decimal precision).
- Reversals/adjustments post offsetting journal entries—posted journals are never overwritten or deleted.
- Ensures future full financial statements (Trial Balance, P&L, Balance Sheet) build directly on this backbone without a data rewrite.

### 5.6 MVP Reports & Exports
- **Party Ledger:** Chronological debit/credit statement per Customer or Vendor with running balance.
- **Receivables & Payables Aging:** Standard aging buckets (e.g., Current, 1–30, 31–60, 61–90, 90+ days) as of selected date.
- **GST Sales & Purchase Registers:** Structured tabular views and CSV exports organized for GSTR-1 and GSTR-3B preparation (HSN/SAC summary, B2B invoices, Credit/Debit Notes, tax breakup).
- **Stock Summary & Stock Ledger:** Quantity on hand, weighted-average unit cost, valuation, and full movement history per item/warehouse (visible when Inventory is enabled).

## 6. Explicitly Out-of-Scope (Post-MVP)

The following are deliberately excluded from MVP to protect delivery focus and code simplicity:
- HR, Attendance, Leave Management, and Indian Payroll (PF/ESI/PT/TDS on salary).
- Manufacturing, Bills of Material (BOM), Work Orders, and Shop-floor routing.
- Batch/Lot, Serial Number, and Expiry Date tracking.
- Project Management, Tasks, Timesheets, and Utilization billing.
- Full CRM pipelines, lead scoring, and marketing automation.
- Live government API integrations (NIC/GSTN e-Invoicing IRN generation, e-Way Bill APIs, direct GST portal filing, Account Aggregator/bank feeds). *Note: Schemas keep extension fields/hooks ready for future integration.*
- Full statutory multi-currency consolidation, automated bank reconciliation, and full TDS return (26Q/24Q) filing engines.
- Native mobile apps (responsive web app only at MVP).

## 7. Non-Functional Requirements

| Category | Requirement |
| :--- | :--- |
| **Financial Precision** | INR amounts, tax calculations, rates, discounts, and quantities must use exact decimal arithmetic (`NUMERIC(18,4)` in PostgreSQL, `Decimal.js` in TypeScript)—never binary floating point. |
| **Timezone & Locale** | Store timestamps in UTC; display/compute Indian business dates, FY cutoffs, and due dates in `Asia/Kolkata` (IST). Format displayed INR values using Indian numbering (`en-IN`, e.g., `12,34,567.00`). |
| **Immutability & Auditability** | Posted financial documents, journal entries, and stock ledger rows are immutable. Corrections happen exclusively via Credit/Debit Notes or explicit reversal entries with actor/timestamp audit metadata. |
| **Idempotency** | Posting financial documents and recording payments must accept and enforce idempotency keys to prevent duplicate postings on retries. |
| **Dual-Deployment Parity** | Cloud-hosted SaaS and self-hosted Docker run the identical codebase and migrations; storage and email are abstracted behind provider interfaces. |
| **Security & Isolation** | Shared-database multi-tenancy protected by both server-side authorization checks and PostgreSQL Row-Level Security (`organization_id`). |
| **Performance Baseline** | Standard CRUD screens and single-document posting should respond promptly under normal SMB concurrency; heavy exports/PDF/emails run asynchronously via `pg-boss` when appropriate. |

## 8. India-First Compliance & Legal Boundaries

- **Engineering Capability vs. Statutory Certification:** QuadOS provides data-driven tax rules, effective-dated HSN/SAC/GST mappings, April–March FY numbering, immutable audit trails, and GSTR-1/3B export-ready registers.
- **Professional Review Required:** Engineering outputs do **not** constitute legal, tax, or statutory certification. Prior to production launch claiming compliance with GST law, Income Tax/TDS rules, or India's Digital Personal Data Protection (DPDP) Act, all tax computation rules, invoice PDF formats, retention policies, and privacy/consent flows must be reviewed and signed off by a qualified **Chartered Accountant (CA)** and **legal counsel**.

## 9. Deployment & Packaging Requirements

- **Cloud SaaS:** Multi-tenant Next.js app + managed PostgreSQL 16+ + Cloudflare R2 object storage + Resend/AWS SES email provider + `pg-boss` worker.
- **Self-Hosted Docker:** Lightweight 2-container minimum footprint (`app` + `postgres:16+`) using local filesystem volume (or optional S3-compatible endpoint like MinIO) and SMTP email adapter. No Redis required at MVP.

## 10. Resolved Product Decisions (MVP Defaults)

All five MVP open questions were resolved by the Product Owner on **2026-12-23**:

1. **Grand-total rounding policy (Resolved):** Configurable per Company, defaulting to **Nearest Rupee** (`round_off` posted to a dedicated `Rounding Adjustment` GL account). Line items and individual GST tax components remain exact at `NUMERIC(18,4)`.
2. **Invoice PDF layout (Resolved):** **1 unified GST Tax Invoice template** that adapts columns dynamically for `GOODS` (HSN, Qty, Unit), `SERVICE` (SAC), or mixed invoices.
3. **Opening balances cutover (Resolved):** **Manual Opening Balance entry vouchers** (Opening GL/AR/AP + Opening Stock) at MVP. CSV import is deferred to v1.1.
4. **TDS scope at MVP (Resolved):** Store TDS section metadata on `SERVICE` items/vendors **plus** support an optional **manual TDS deduction line** on Purchase Bills and Payment Receipts/Payments Made (posting to `TDS Receivable` / `TDS Payable` GL accounts so Indian B2B agency/service AR & AP ledgers reconcile cleanly). Statutory TDS filing and 26Q generation remain out of scope and require CA review.
5. **Credit Note stock return (Resolved):** Explicit `restock_items` boolean on Credit Notes (default `false`). When `true` for tracked `GOODS`, posting the Credit Note atomically creates the stock-in reversal in the target warehouse. When `false` (price adjustment, discount, or service), no stock ledger movement occurs.
