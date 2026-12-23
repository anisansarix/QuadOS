# India Statutory Compliance Checklist

> **Disclaimer:** QuadOS provides software engineering readiness for Indian GST, double-entry accounting, and document workflows. It does **not** constitute legal, tax, or Chartered Accountant (CA) advice. Statutory applicability, turnover thresholds, return filings, and portal acknowledgements must be reviewed and verified by a qualified CA before production reliance.

## 1. Engineering Capabilities Implemented in QuadOS

| Area | Implemented Capability | Evidence / Module |
| --- | --- | --- |
| **Indian GST Masters** | PAN format, State/UT codes (`01`–`38`, `97`), GSTIN mod-36 check-digit validation, 6-digit Indian pincode validation | `src/lib/india.ts` |
| **GST Tax Engine** | Exact `Decimal.js` (`NUMERIC(18,4)`) Intra-State (`CGST + SGST`) vs Inter-State (`IGST`) determination, Cess, Exempt/Nil/Non-GST, HSN/SAC summary, configurable rounding | `src/lib/gst.ts` |
| **Financial Year & Numbering** | April 1 – March 31 Indian FY boundaries (`Asia/Kolkata`), gap-free FY document sequences with row-level locking (`SELECT ... FOR UPDATE`), separate `OPENING_BALANCE` (`OB`) sequence | `src/lib/time.ts`, `src/server/finance/sequences.ts` |
| **Double-Entry Ledger** | Immutable `journal_entries` & `journal_lines`, Trial Balance, GL Ledger, Profit & Loss, Balance Sheet (splitting Prior Periods Earnings vs Current FY Net Profit) | `src/server/finance/ledger.ts`, `src/modules/reports/` |
| **E-Invoice Readiness (NIC v1.1)** | Pure B2B readiness evaluator, NIC Schema v1.1 JSON builder (`INV` & `CRN`), tenant-scoped `gst_einvoice_records` (`FORCE RLS`), idempotent manual IRP acknowledgement recording, cancellation workflow, audit logs | `src/lib/gst-compliance.ts`, `src/modules/compliance/` |
| **E-Invoice PDF QR** | Automatic `IRN`, `Ack No.`, `Ack Date (IST)`, and native `pdfmake` signed QR code rendering on posted GST Tax Invoices & posted Credit Notes | `src/server/pdf/gst-invoice.template.ts`, `src/server/pdf/commercial-documents.template.ts` |
| **E-Way Bill Readiness** | ₹50,000 consignment advisory, transport detail validation (Road/Rail/Air/Ship, vehicle number, distance `0`–`4000`), NIC EWB JSON export, tenant-scoped `gst_eway_bills` (`FORCE RLS`), PDF metadata overlay | `src/lib/gst-compliance.ts`, `src/modules/compliance/` |
| **GSP/ASP Adapter Boundary** | Fail-closed `GspComplianceProvider` interface defaulting to `UnconfiguredGspAdapter` (zero faked/mocked government IRP responses) | `src/server/compliance/gsp-adapter.ts` |
| **TDS Tracking** | Metadata on `SERVICE` items/vendors, optional manual TDS line on Purchase Bills & Payments Made/Receipts (with double-deduction guard) | `src/modules/sales/`, `src/modules/purchases/` |
| **GST/TDS Export** | GSTR-1/3B data-export-ready CSV registers with RFC-4180 quoting and spreadsheet formula-injection neutralization | `src/lib/csv.ts`, `src/modules/reports/` |

## 2. Out-of-Scope / Requires Authorized Integration & CA Sign-Off

| Item | Required Action Before Production Filing |
| --- | --- |
| **Live NIC IRP / E-Invoice API** | Contract an authorized **GSP / ASP**, complete IRP sandbox & production onboarding, securely inject credentials via deployment secrets (never commit to Git), and implement a concrete `GspComplianceProvider`. |
| **Live E-Way Bill Portal API** | Enable authorized GSP/ASP credentials for automated EWB generation, Part-B vehicle updates, validity extensions, and cancellations. |
| **Turnover & Applicability Rules** | Verify e-Invoicing turnover threshold applicability, Reverse Charge Mechanism (RCM) cases, SEZ/Export/Deemed Export flags, and composition scheme rules with your CA. |
| **GSTR-1 / GSTR-3B / GSTR-2B Reconciliation** | QuadOS exports tabular GST registers; statutory portal filing, GSTR-2B ITC matching, and blocked credit (Sec 17(5)) determinations must be performed/verified by your CA. |
| **TDS Statutory Compliance (24Q / 26Q)** | QuadOS records manual TDS ledger deductions; section applicability, threshold limits, TAN details, challan payments, Form 16A certificates, and quarterly 26Q returns remain outside MVP scope. |
| **E-Invoice Cancellation Window** | Official IRP cancellations generally require action within 24 hours on the portal; QuadOS records cancellation status locally without invoking government APIs. |
| **State-Specific E-Way Bill Thresholds** | The built-in ₹50,000 advisory reflects the general interstate threshold; confirm state-specific intrastate thresholds and exempted goods schedules with your CA. |
| **DPDP Act 2023 & Data Retention** | Verify tenant retention schedules (e.g., 6+ years statutory accounting records under GST/Companies Act), customer privacy notices, and incident response playbooks with legal counsel. |
