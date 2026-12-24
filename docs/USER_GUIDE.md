# QuadOS — Indian SMB User Guide

Welcome to **QuadOS**, designed for Indian B2B Trading/Wholesale businesses and B2B Services/Agencies.

## 1. Sign Up & Onboarding

1. Open `/sign-up` and create your administrator account.
2. On `/onboarding`, enter your **Organization Name** and **Workspace Slug**.
3. Create your primary **Company** (Name, Legal Name, optional PAN, Financial Year Start Month — default **April** for April–March Indian FY, and rounding mode: Nearest Rupee or Exact Paise).
4. Toggle **Inventory & Warehouses** (for trading/goods) and/or **Services & Agencies**.
5. Add your primary **Branch** with Indian State/UT code, optional **15-character GSTIN** (validated via mod-36 check digit), City, and 6-digit Pincode (needed for NIC e-Invoice JSON exports).
6. QuadOS automatically seeds 8 standard Indian GST tax slabs (`GST_0`–`GST_28`, `EXEMPT`, `NIL_RATED`, `NON_GST`) and a 19-account Indian SMB Chart of Accounts.

## 2. Company, Branch & Invoice PDF Setup

- **Settings → Branches / Warehouses:** Add additional GSTINs/states or storage warehouses.
- **Settings → Invoice PDF Template:** Customize accent color, tagline, PNG/JPEG logo (base64 data URL, capped for safety), bank account & IFSC details, UPI ID (`VPA`), and toggle scannable UPI QR codes on posted unpaid invoices.
- **Settings → Audit Logs:** Review immutable activity logs for compliance and internal controls.

## 3. Masters

- **Parties (`/app/masters/parties`):** Create Customers, Vendors, or Both with State/UT, GSTIN, PAN, payment terms, credit limit, and optional default TDS section/rate.
- **Items & Services (`/app/masters/items`):** Manage `GOODS` (HSN code, optional inventory tracking) and `SERVICE` (SAC code, never inventory tracked, optional TDS section metadata).
- **Tax Rates & Chart of Accounts:** Review seeded GST slabs and `gl_accounts`.

## 4. Sales (Order-to-Cash)

1. **Quotations (`/app/sales/quotations`):** Create quotes with live Intra-State (`CGST + SGST`) vs Inter-State (`IGST`) previews, download PDFs, mark Accepted, and convert to Sales Orders.
2. **Sales Orders (`/app/sales/orders`):** Confirm orders and convert directly to Draft Tax Invoices.
3. **Tax Invoices (`/app/sales/invoices`):** Edit drafts, then click **Post Invoice** (assigns a gap-free Indian FY sequential number, posts balanced double-entry GL journals, and deducts stock for tracked `GOODS`). Posted invoices are immutable.
4. **PDFs & Email Dispatch:** Click **View PDF / Download PDF** or use **Email Tax Invoice PDF** to queue a background job that archives an immutable PDF copy and sends it to the customer.
5. **Payment Receipts:** Record receipts directly from a posted invoice, including optional **manual TDS deduction** (e.g., Sec `194J`; `Net + TDS` must equal allocated amount).
6. **Credit Notes:** Issue GST reversals against posted invoices. Leave **Restock returned goods** unchecked for price/service adjustments; check it for physical goods returns.

## 5. Purchases (Procure-to-Pay)

1. **Purchase Orders (`/app/purchases/orders`):** Create POs, download PDFs, confirm, and convert to Draft Purchase Bills.
2. **Purchase Bills / GRN (`/app/purchases/bills`):** Post vendor bills to record Input GST, Accounts Payable, optional bill-time TDS payable, and moving weighted-average stock-in for tracked `GOODS`.
3. **Debit Notes (`/app/purchases/debit-notes`):** Reverse payables/Input GST (and return stock when `return_stock_items` is checked).
4. **Payments Made (`/app/purchases/payments`):** Record vendor payments. QuadOS guards against **double-deducting TDS** if TDS was already recorded on the bill.

## 6. Opening Balances & Reports

- **Accounting → Opening Balances:** Post Opening GL/AR/AP journals (uses separate `OB` sequence so GST invoice numbers are untouched) and Opening Stock cutovers.
- **Reports Hub (`/app/reports`):** View Trial Balance, GL Ledger, Party Ledger & AR/AP Aging, Stock Summary & Ledger, GST Sales/Purchase Registers, Profit & Loss, and Balance Sheet (splitting Prior Periods Earnings vs Current FY Net Profit). All key registers export formula-safe CSVs.

## 7. E-Invoice & E-Way Bill Readiness (NIC Portal Mode)

On any **Posted Sales Invoice** or **Posted Credit Note**, use the **E-Invoice & E-Way Bill Compliance** panel:
1. Ensure supplier branch and buyer billing address have valid GSTINs and 6-digit Indian pincodes.
2. Click **Download NIC v1.1 JSON** and upload it to your authorized GSP/ASP or official NIC IRP portal.
3. Paste the returned **64-hex IRN**, **Ack No.**, **Ack Date**, and **Signed QR Payload** into **Record Official IRP Acknowledgement**. Subsequent PDFs automatically include the IRN strip and scannable signed QR code.
4. For consignments containing `GOODS` meeting/exceeding ₹50,000, enter transport details and your 12-digit E-Way Bill number (or export NIC EWB JSON).
