# QuadOS — India GST & Accounting Compliance Checklist

Last updated: `2026-12-25` (Step 3 — GST 2.0 & Compliance Hardening)

This checklist documents statutory rules implemented in QuadOS v1.x and explicit boundaries that require Chartered Accountant review or future roadmap phases.

## 1. Supported Statutory Rules

### GST 2.0 Rate Slabs (`effective_from` / `effective_to`)
- Seeded in global read-only `system_tax_templates` and copied into tenant-scoped `tax_rates` on company creation (migration `0018_gst_2_0_slabs_and_itc_eligibility.sql`):
  - `GST_0` (0%) — `effective_from: 2017-07-01`
  - `GST_3` (3%) — `effective_from: 2017-07-01`
  - `GST_5` (5%) — `effective_from: 2017-07-01`
  - `GST_12` (12%) — `effective_from: 2017-07-01`, **`effective_to: 2025-09-21`** (expired for new documents on/after 22 Sept 2025)
  - `GST_18` (18%, default) — `effective_from: 2017-07-01`
  - `GST_28` (28%) — `effective_from: 2017-07-01`, **`effective_to: 2025-09-21`** (expired for new documents on/after 22 Sept 2025)
  - `GST_40` (40%) — **`effective_from: 2025-09-22`**
  - `EXEMPT`, `NIL_RATED`, `NON_GST` (0%) — `effective_from: 2017-07-01`
- `resolveAndCalculateSalesLines` and `resolveAndCalculatePurchaseLines` enforce `isActive`, `documentDate >= effectiveFrom`, and `effectiveTo IS NULL OR documentDate <= effectiveTo`.
- Historical **Credit Notes** and **Debit Notes** inherit tax percentages strictly from the snapshotted parent invoice/bill line so pre-`2025-09-22` invoices billed at 12%/28% can always be credited after `2025-09-22`.

### Multi-Branch Statutory Numbering (CGST Rule 46(b))
- Outward statutory documents (`SALES_INVOICE`, `CREDIT_NOTE`) use branch-scoped sequences formatted as `<BRANCH>-I/YYZZ/NNNN` and `<BRANCH>-C/YYZZ/NNNN` (strictly `<= 16` chars, `^[A-Z0-9][A-Z0-9/-]{0,15}$`).
- Branch codes are validated against `^[A-Z0-9]{2,4}$` and locked once any document sequence exists for that branch.
- Non-statutory / internal series (`QTN`, `SO`, `PO`, `PB`, `DN`, `RCPT`, `PAY`, `JE`, `OB`) are company-wide to prevent collisions across multi-branch companies.

### B2CL Threshold (Notification 12/2024–Central Tax)
- `getB2clThresholdForDate(invoiceDate)` in `src/lib/gst.ts`:
  - `invoiceDate < 2024-08-01`: **₹2,50,000**
  - `invoiceDate >= 2024-08-01`: **₹1,00,000**
- Applies to unregistered (`customerGstin IS NULL`) `INTER_STATE` tax invoices in GSTR-1 Sales Register classification (`B2CL` vs `B2CS`).

### Unregistered Vendor & Section 17(5) Ineligible ITC
- Purchase bills from vendors without a `gstin` reject any `GST` line charging non-zero tax (`UNREGISTERED_VENDOR_ITC_NOT_ALLOWED`). Only `EXEMPT`, `NIL_RATED`, or `NON_GST` rates are permitted.
- Registered-vendor purchase bill lines support `itcEligibility: "ELIGIBLE" | "INELIGIBLE"` (Section 17(5) blocked credit):
  - `ELIGIBLE`: tax debits `CGST_INPUT`, `SGST_INPUT`, `IGST_INPUT`, `CESS_INPUT`.
  - `INELIGIBLE`: tax is **not** debited to `*_INPUT` GL accounts; it is capitalized into inventory landed cost (tracked goods) or expensed to `PURCHASE_EXPENSE` (services / non-tracked goods).
- Debit notes inherit `itcEligibility` from the linked `purchase_bill_lines` row; reversing an `INELIGIBLE` line credits `PURCHASE_EXPENSE` rather than `*_INPUT`.
- `getGstPurchaseRegister` and CSV exports separate **Net Eligible ITC** (GSTR-3B Table 4(A)) from **Ineligible ITC (Sec 17(5))** (GSTR-3B Table 4(D)(1)).

### 30-Day E-Invoice IRP Reporting Window (Effective 1 April 2025)
- `evaluateEinvoiceReportingWindow(documentDate, hasGeneratedIrn, asOfDate?)` flags un-reported posted documents:
  - `>= 25` and `<= 30` days old: `warning`
  - `> 30` days old: `overdue` (30-day NIC IRP reporting limit applicable to businesses with AATO ≥ ₹10 crore)
- Displayed inline in `DocumentCompliancePanel`.

### Decimal Precision & Rounding Policy
- All monetary, tax, discount, quantity, and unit-cost columns use PostgreSQL `NUMERIC(18, 4)` and `decimal.js` (`ROUND_HALF_UP`).
- Document-level rounding supports `nearest_rupee` (default; variance posted to `ROUNDING_ADJUSTMENT`) and `exact_paise` (2-decimal paise).

## 2. Unsupported GST Regimes (v1.x)

The following regimes are **explicitly out of scope for QuadOS v1.x** and must be handled outside QuadOS or reconciled manually with a Chartered Accountant:
- **Reverse Charge Mechanism (RCM)** self-invoicing and liability/ITC offset entries.
- **Exports** (zero-rated supplies with or without payment of IGST, LUT tracking, shipping bill metadata).
- **SEZ supplies** (SEZWP / SEZWOP).
- **Composition Scheme** taxpayers (bill of supply / CMP-08).
- **ISD (Input Service Distributor)** and **TCS (E-Commerce Operator)** returns.
