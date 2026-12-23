# QuadOS — Database Design

- **Status:** Accepted (Phase 1.2 Technical Blueprint)
- **Last Updated:** 2026-12-23
- **Related Docs:** [PRD](./PRD.md), [Architecture](./ARCHITECTURE.md), [Security](./SECURITY.md), [ADR-003](./decisions/003-multi-tenancy-and-org-hierarchy.md), [ADR-004](./decisions/004-financial-integrity-and-indian-gst-modeling.md)

## 1. PostgreSQL 16+ Standards

| Standard | Rule |
| :--- | :--- |
| **Primary Keys** | `UUID` (generated server-side or via `gen_random_uuid()` / UUIDv7 helper). |
| **Monetary / Rate / Quantity Columns** | `NUMERIC(18,4)` strictly. Never `REAL`, `DOUBLE PRECISION`, or `FLOAT`. |
| **Timestamps** | `TIMESTAMPTZ` stored in UTC. Displayed and bucketed for Indian business dates/FY cutoffs in `Asia/Kolkata` (IST). |
| **Accounting / Document Dates** | `DATE` (no timezone shift) for invoice date, bill date, due date, posting date, and FY start/end. |
| **Referential Integrity** | Explicit foreign keys (`ON DELETE RESTRICT` for financial/master references) and `CHECK` constraints for non-negative prices, valid enums, and balanced states. |
| **Deletions** | Soft-archive (`archived_at`) on masters; **no hard deletes** on posted financial documents, journal entries, stock ledger entries, or audit logs. |

## 2. Dual Database Roles

| Role | Privileges | Purpose |
| :--- | :--- | :--- |
| **`quados_migrator`** | Table owner, DDL privileges (`CREATE`/`ALTER`). | Runs Drizzle SQL migrations in CI/CD or controlled startup steps. **Never** used to serve user traffic. |
| **`quados_app`** | `LOGIN`, `NOSUPERUSER`, **`NOBYPASSRLS`**, DML only (`SELECT`/`INSERT`/`UPDATE`/`DELETE` scoped by grants & RLS). | Runtime role used by Next.js server and `pg-boss` worker. Enforces RLS unconditionally on every tenant query. |

*Note:* For append-only tables (`stock_ledger_entries`, `journal_lines`, `audit_logs`), revoke `UPDATE` and `DELETE` grants from `quados_app` as a database-level defense-in-depth guardrail.

## 3. Tenant Isolation & RLS Blueprint

- Every tenant-owned table includes a non-null `organization_id UUID NOT NULL` column and a composite unique constraint **`UNIQUE (organization_id, id)`** so child/financial tables enforce composite foreign keys preventing cross-tenant references.
- Every tenant-owned table runs **both**:
  - `ALTER TABLE <table> ENABLE ROW LEVEL SECURITY;`
  - `ALTER TABLE <table> FORCE ROW LEVEL SECURITY;`
- Policy predicate: `organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid`
- Missing/empty setting evaluates to `NULL`, returning zero rows and rejecting writes (**fail-closed**).
- All tenant queries execute inside `withTenantTx(organizationId, async (tx) => { ... })`, which issues:
  `SELECT set_config('app.current_organization_id', $1, true);` (equivalent to `SET LOCAL`, transaction-scoped and safe with connection pooling).

## 4. Core MVP Entity-Relationship Blueprint

*High-level schema groups (exact Drizzle DDL authored in Phase 2–4).*

### 4.1 Auth, Tenancy & Org Hierarchy
| Table | Key Columns & Constraints |
| :--- | :--- |
| **Better Auth tables** | `auth_users`, `auth_sessions` (with nullable `active_organization_id`), `auth_accounts`, `auth_verifications` — identity & sessions only; kept outside tenant `FORCE RLS` so pre-tenant login/session lookups work cleanly. QuadOS owns `organizations`, `roles`, and `organization_memberships` directly for unified `FORCE RLS` and granular ERP RBAC. |
| **`companies`** | `id`, `organization_id`, `legal_name`, `pan` (unique per org), `base_currency` (`'INR'`), `fy_start_month` (`4`), `rounding_mode` (`'nearest_rupee'` \| `'exact_paise'`, default `'nearest_rupee'`), `inventory_enabled` (`bool`), `archived_at`. |
| **`branches`** | `id`, `organization_id`, `company_id`, `name`, `gstin` (nullable for unregistered; unique per org when set), `state_code` (2-digit Indian GST state code), `address_json`, `is_default`, `archived_at`. |
| **`warehouses`** | `id`, `organization_id`, `company_id`, `branch_id`, `code` (unique per company), `name`, `archived_at`. |
| **`roles` / `permissions` / `role_permissions`** | System & org-scoped RBAC definitions; `memberships` bind `user_id` + `organization_id` + `role_id` + optional company/branch scope. |

### 4.2 Masters & Tax Rules
| Table | Key Columns & Constraints |
| :--- | :--- |
| **`parties`** | `id`, `organization_id`, `company_id`, `party_type` (`'CUSTOMER'` \| `'VENDOR'` \| `'BOTH'`), `legal_name`, `gstin`, `pan`, `state_code`, `billing_address_json`, `shipping_address_json`, `payment_terms_days`, `default_tds_section`, `archived_at`. |
| **`uoms`** | `id`, `organization_id`, `code` (`PCS`, `KG`, `HRS`, etc.), `name`, `decimal_places`. |
| **`system_tax_templates` & `tax_rates`** | Global default GST rates live in read-only `system_tax_templates` and are copied into each org's tenant-scoped `tax_rates` (`organization_id NOT NULL`). Avoids nullable `organization_id` so every tenant table obeys one uniform `FORCE RLS` policy. Columns: `id`, `organization_id`, `code`, `cgst_rate`, `sgst_rate`, `igst_rate`, `cess_rate` (`NUMERIC(18,4)`). |
| **`tax_rules`** | `id`, `organization_id`, `tax_category`, `hsn_sac_prefix`, `tax_rate_id`, `effective_from DATE`, `effective_to DATE` (nullable). Unique non-overlapping effective range per category/prefix. |
| **`items`** | `id`, `organization_id`, `company_id`, `item_type` (`'GOODS'` \| `'SERVICE'`), `sku`, `name`, `hsn_sac_code`, `uom_id`, `track_inventory` (`CHECK (item_type = 'GOODS' OR track_inventory = false)`), `default_sale_price`, `default_purchase_price`, `tax_category`, `default_tds_section`, `archived_at`. |

### 4.3 Document Sequences & Idempotency
| Table | Key Columns & Constraints |
| :--- | :--- |
| **`document_sequences`** | `id`, `organization_id`, `company_id`, `branch_id`, `doc_type`, `financial_year` (e.g., `'2026-27'`), `prefix`, `next_number`, `padding`. Unique `(organization_id, branch_id, doc_type, financial_year)`. Opening Balance vouchers use a dedicated `OPENING_BALANCE` (`OB`) sequence so statutory GST invoice numbers are never consumed. Locked with `SELECT ... FOR UPDATE` inside posting transaction. |
| **`idempotency_keys`** | `id`, `organization_id`, `key`, `endpoint`, `request_hash`, `response_status`, `response_body_json`, `created_at`, `expires_at`. Unique `(organization_id, key, endpoint)`. |

### 4.4 Commercial Documents (Draft → Posted → Reversed/Voided)
All posted documents store **snapshotted** party details, GSTIN, Place of Supply state code, HSN/SAC, tax rates, and exact computed amounts so historical documents never shift if masters change.

| Table | Key Columns & Invariants |
| :--- | :--- |
| **`quotations` / `quotation_lines`** | Draft/sent/accepted/expired/converted; convertible to Sales Order or GST Tax Invoice. |
| **`sales_orders` / `sales_order_lines`** | Optional commitment tracking (`ordered_qty`, `invoiced_qty`). |
| **`sales_invoices` / `sales_invoice_lines`** | `document_number` (assigned on post), `invoice_date`, `due_date`, `branch_id`, `party_id`, `place_of_supply_state_code`, `status` (`'DRAFT'` \| `'POSTED'` \| `'VOIDED'`), `subtotal`, `cgst_total`, `sgst_total`, `igst_total`, `round_off`, `grand_total`, `pdf_storage_key`, `posted_at`, `posted_by`. Immutable once `POSTED`. |
| **`credit_notes` / `credit_note_lines`** | References `original_invoice_id`, includes **`restock_items BOOLEAN NOT NULL DEFAULT false`** and optional `warehouse_id` (required when `restock_items = true` for tracked `GOODS`). Reverses revenue, GST, and conditionally stock. |
| **`purchase_orders` / `purchase_order_lines`** | Optional procurement commitment tracking. |
| **`purchase_bills` / `purchase_bill_lines`** | `vendor_invoice_no`, `vendor_invoice_date`, `branch_id`, `party_id`, `warehouse_id`, `status`, GST input tax totals, optional manual **TDS deduction line** (`tds_section`, `tds_rate`, `tds_amount`), `round_off`, `grand_total`, `net_payable`. Immutable once `POSTED`. |
| **`debit_notes` / `debit_note_lines`** | References `original_bill_id`; reverses payable, input GST, and conditionally stock. |
| **`payments` / `payment_allocations`** | Direction (`'RECEIPT'` \| `'PAYMENT_MADE'`), `party_id`, `amount`, optional manual **TDS deduction line** (`tds_section`, `tds_amount`), `payment_mode`, `reference_no`, `payment_date`. Allocations map amounts against posted invoices/bills without exceeding document balance. |

### 4.5 Append-Only Stock Ledger
| Table | Key Columns & Invariants |
| :--- | :--- |
| **`stock_ledger_entries`** | `id`, `organization_id`, `company_id`, `warehouse_id`, `item_id`, `posting_date`, `qty_delta` (`NUMERIC(18,4)`, `+` inbound / `-` outbound), `unit_cost`, `running_qty`, `running_avg_cost`, `running_value`, `source_doc_type` (`OPENING`, `PURCHASE_BILL`, `SALES_INVOICE`, `CREDIT_NOTE`, `DEBIT_NOTE`, `ADJUSTMENT`), `source_doc_id`, `created_at`. **INSERT-only** (no `UPDATE`/`DELETE` grants to `quados_app`). |

### 4.6 Minimal Double-Entry Accounting Backbone
| Table | Key Columns & Invariants |
| :--- | :--- |
| **`gl_accounts`** | ERP Chart of Accounts (named `gl_accounts` to avoid collision with Better Auth `auth_accounts`). `id`, `organization_id`, `company_id`, `code`, `name`, `account_type` (`ASSET`, `LIABILITY`, `EQUITY`, `INCOME`, `EXPENSE`), `system_key` (nullable unique per company). Seeded Indian SMB accounts include: `AR`, `AP`, `SALES_REVENUE`, `SERVICE_REVENUE`, `PURCHASES_COGS`, `INVENTORY_ASSET`, `OUTPUT_CGST`, `OUTPUT_SGST`, `OUTPUT_IGST`, `INPUT_CGST`, `INPUT_SGST`, `INPUT_IGST`, `TDS_RECEIVABLE`, `TDS_PAYABLE`, `ROUNDING_ADJUSTMENT`, `CASH_BANK`, `OPENING_BALANCE_EQUITY`. |
| **`journal_entries`** | `id`, `organization_id`, `company_id`, `branch_id`, `entry_number`, `posting_date`, `source_doc_type`, `source_doc_id`, `reversal_of_entry_id` (nullable), `status` (`'POSTED'`), `created_by`, `created_at`. |
| **`journal_lines`** | `id`, `organization_id`, `journal_entry_id`, `account_id`, `party_id` (optional for AR/AP sub-ledger reconciliation), `debit` (`NUMERIC(18,4)` >= 0), `credit` (`NUMERIC(18,4)` >= 0), `CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))`. **Atomic invariant:** `SUM(debit) = SUM(credit)` verified before commit (plus optional deferred constraint trigger). **INSERT-only.** |

### 4.7 Audit Trail
| Table | Key Columns & Invariants |
| :--- | :--- |
| **`audit_logs`** | `id`, `organization_id`, `actor_user_id`, `action`, `entity_type`, `entity_id`, `before_json`, `after_json`, `request_id`, `ip_address`, `created_at`. **INSERT-only** for `quados_app`. |

## 5. Indexing Strategy

- Lead composite indexes on high-traffic tenant tables with `organization_id` (e.g., `(organization_id, company_id, invoice_date DESC)` on `sales_invoices`).
- Partial unique indexes for active document numbers (e.g., `(organization_id, branch_id, document_number) WHERE document_number IS NOT NULL`) and active master codes where not archived.
- Foreign-key support indexes on all join columns (`party_id`, `item_id`, `warehouse_id`, `journal_entry_id`, `original_invoice_id`).
- Composite index on `stock_ledger_entries (organization_id, warehouse_id, item_id, created_at DESC, id DESC)` for fast moving weighted-average lookups.

## 6. Safe Migration Rules

- All schema changes are committed as reviewed Drizzle SQL migrations in Git.
- Follow **expand-and-contract** for breaking column changes (add nullable -> backfill -> enforce -> drop later) so rolling deploys do not break running containers.
- Every tenant-owned table migration **must** include `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, **both** the fail-closed `quados_app` tenant policy (`USING` and `WITH CHECK`) **and** the explicit `FOR ALL TO "quados_migrator"` owner policy (since `FORCE ROW LEVEL SECURITY` also applies to table owners), plus explicit `quados_app` grants in the same migration PR.
- Never edit or squash an already-applied migration; create a new forward migration.
