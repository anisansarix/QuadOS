import { expect, test } from "@playwright/test";

import { computeGstinCheckDigit } from "../../src/lib/india";
import { signUpWithRateLimitRetry } from "./helpers/auth";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

test.describe("QuadOS Phase 4.4b Opening Balances & Reports E2E journey (quados_test)", () => {
  test("Opening GL & Stock (OB seq) -> Sales Invoice (INV 0001) -> Trial Balance/GL Ledger -> Stock -> Party Aging/Ledger -> GST CSV Download", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    let allowSignUp429 = false;

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const text = msg.text();
        if (allowSignUp429 && text.includes("status of 429 (Too Many Requests)")) {
          return;
        }
        consoleErrors.push(text);
      }
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const email = `rep-e2e-${suffix}@example.test`;
    const password = `RepE2e!${suffix}`;
    const orgName = `E2E Reports Org ${suffix}`;
    const customerGstin = makeValidGstin("27ABCDE4321F1Z");

    // 1. Sign up & onboard (Gujarat 24)
    await signUpWithRateLimitRetry(page, {
      name: "Reports Owner",
      email,
      password,
      onAllow429: (allow) => {
        allowSignUp429 = allow;
      },
    });

    await page.getByLabel("Organization Name").fill(orgName);
    await page.getByLabel("Workspace Slug").fill(`e2e-rep-${suffix}`);
    await page.getByLabel("Company Name").fill(`Reports Traders ${suffix}`);
    await page.getByLabel("Indian State / UT").selectOption("24");
    await page.getByRole("button", { name: "Create Workspace" }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });

    const nav = page.getByRole("navigation", { name: "Workspace navigation" });

    // 2. Create Maharashtra B2B Customer & tracked GOODS item (HSN 8471, GST 18%)
    await nav.getByRole("link", { name: "Parties" }).click();
    await expect(page).toHaveURL(/\/app\/masters\/parties/);
    await page.getByLabel("Party Type", { exact: true }).selectOption("CUSTOMER");
    await page.getByLabel("Party Code").fill("CUST-REP");
    await page.getByLabel("Party Name").fill("Mumbai B2B Buyers");
    await page.getByLabel("Indian State / UT").selectOption("27");
    await page.getByLabel("GSTIN (Optional)").fill(customerGstin);
    await page.getByRole("button", { name: "Add Party" }).click();
    await expect(page.getByText("Party created.")).toBeVisible({ timeout: 10_000 });

    await nav.getByRole("link", { name: "Items & Services" }).click();
    await expect(page).toHaveURL(/\/app\/masters\/items/);
    await page.getByLabel("Item Type", { exact: true }).selectOption("GOODS");
    await page.getByLabel("SKU").fill("REP-LAP");
    await page.getByLabel("Name").fill("Precision Sensor");
    await page.getByLabel("HSN Code").fill("8471");
    await page.getByLabel("Default Tax Rate").selectOption({ label: "GST_18 — GST 18%" });
    await page.getByLabel("Purchase Price (INR)").fill("100");
    await page.getByLabel("Sale Price (INR)").fill("300");
    await page.getByRole("button", { name: "Add Item" }).click();
    await expect(page.getByRole("row", { name: /Precision Sensor/ })).toBeVisible({
      timeout: 10_000,
    });

    // 3. Opening Balances: GL voucher (Bank Dr 100,000) & Opening Stock (10 @ ₹100)
    await nav.getByRole("link", { name: "Opening Balances" }).click();
    await expect(page).toHaveURL(/\/app\/accounting\/opening-balances/);
    await page.getByLabel("Opening Line 1 Debit").fill("100000");
    await page.getByRole("button", { name: "Post Opening Voucher" }).click();
    await expect(page.getByText(/Opening balance voucher posted as OB\//)).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("button", { name: "Opening Stock Cutover" }).click();
    await page.getByLabel("Opening Stock Line 1 Quantity").fill("10");
    await page.getByLabel("Opening Stock Line 1 Unit Cost").fill("100");
    await page.getByRole("button", { name: "Post Opening Stock" }).click();
    await expect(page.getByText(/Opening stock voucher posted as OB\//)).toBeVisible({
      timeout: 15_000,
    });

    // 4. Create & Post Sales Invoice (2 units @ ₹300 + 18% IGST = ₹708.00) -> starts at 0001
    await nav.getByRole("link", { name: "Tax Invoices" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/invoices/);
    await page.getByRole("button", { name: "New Draft Invoice" }).click();
    await page.getByLabel("Line 1 Catalog Item").selectOption({
      label: "REP-LAP — Precision Sensor",
    });
    await page.getByLabel("Line 1 Quantity").fill("2");
    await page.getByRole("button", { name: "Save Draft Invoice" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/invoices\/[0-9a-f-]+$/, { timeout: 15_000 });
    await page.getByRole("button", { name: "Post Invoice" }).click();
    await expect(page.getByText(/Invoice posted as INV\/.*\/0001/)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/INV\/.*\/0001/, {
      timeout: 10_000,
    });
    const invoiceHeading = await page.getByRole("heading", { level: 1 }).textContent();
    const postedInvoiceNumber = (invoiceHeading ?? "").trim();

    // 5. Trial Balance -> Balanced, Inventory = 800.00, View Ledger drill-down
    await nav.getByRole("link", { name: "Trial Balance" }).click();
    await expect(page).toHaveURL(/\/app\/reports\/trial-balance/);
    await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
    const invRow = page.getByRole("row", { name: /Inventory/i }).first();
    await expect(invRow.getByText("800.00").first()).toBeVisible();
    await invRow.getByRole("button", { name: "View Ledger" }).click();
    await expect(page.getByText(/GL Ledger:/)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("OPENING_BALANCE").first()).toBeVisible();
    await expect(page.getByText("SALES_INVOICE").first()).toBeVisible();

    // 6. Stock Summary & Ledger -> 8.00 Qty On Hand, ₹800.00 valuation
    await nav.getByRole("link", { name: "Stock Summary & Ledger" }).click();
    await expect(page).toHaveURL(/\/app\/reports\/stock/);
    await expect(page.getByText("₹800.00").first()).toBeVisible();
    await page.getByRole("button", { name: "Stock Ledger" }).click();
    await expect(page.getByText("OPENING_STOCK").first()).toBeVisible();
    await expect(page.getByText("SALES_INVOICE").first()).toBeVisible();

    // 7. Party Ledger & Aging -> AR Aging shows ₹708.00 & Party Ledger renders ₹708.00
    await nav.getByRole("link", { name: "Party Ledger & Aging" }).click();
    await expect(page).toHaveURL(/\/app\/reports\/parties/);
    await expect(page.getByText("Mumbai B2B Buyers").first()).toBeVisible();
    await expect(page.getByText("₹708.00").first()).toBeVisible();
    await page.getByRole("button", { name: "Party Ledger Statement" }).click();
    await page.getByRole("button", { name: "Load Statement" }).click();
    await expect(page.getByText("Statement: Mumbai B2B Buyers")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("708.00").first()).toBeVisible();

    // 8. GST & TDS Registers -> Disclaimer, B2B badge, HSN 8471, authenticated CSV download
    await nav.getByRole("link", { name: "GST & TDS Registers" }).click();
    await expect(page).toHaveURL(/\/app\/reports\/gst/);
    await expect(page.getByText(/Chartered Accountant review/)).toBeVisible();
    await expect(page.getByText("B2B", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("8471").first()).toBeVisible();

    const csvHref = await page
      .getByRole("link", { name: "Download Sales CSV" })
      .getAttribute("href");
    expect(csvHref).toBeTruthy();
    const csvRes = await page.request.get(csvHref!);
    expect(csvRes.status()).toBe(200);
    expect(csvRes.headers()["content-type"]).toContain("text/csv");
    expect(csvRes.headers()["content-disposition"]).toContain("attachment");
    const csvText = await csvRes.text();
    expect(csvText).toContain(postedInvoiceNumber);
    expect(csvText).toContain(customerGstin);
    console.log(`[E2E] Downloaded GST Sales CSV: ${csvText.length} bytes`);

    // 9. Profit & Loss & Balance Sheet -> Balanced badge & authenticated CSV downloads
    await nav.getByRole("link", { name: "Profit & Loss" }).click();
    await expect(page).toHaveURL(/\/app\/reports\/profit-and-loss/);
    await expect(page.getByText("₹600.00").first()).toBeVisible();
    await expect(page.getByText("₹400.00").first()).toBeVisible();
    const pnlCsvHref = await page
      .getByRole("link", { name: "Download P&L CSV" })
      .getAttribute("href");
    const pnlCsvRes = await page.request.get(pnlCsvHref!);
    expect(pnlCsvRes.status()).toBe(200);
    expect(pnlCsvRes.headers()["content-type"]).toContain("text/csv");
    const pnlCsvText = await pnlCsvRes.text();
    expect(pnlCsvText).toContain("Gross Profit");
    console.log(`[E2E] Downloaded P&L CSV: ${pnlCsvText.length} bytes`);

    await nav.getByRole("link", { name: "Balance Sheet" }).click();
    await expect(page).toHaveURL(/\/app\/reports\/balance-sheet/);
    await expect(page.getByText("Balanced", { exact: true })).toBeVisible();
    const bsCsvHref = await page
      .getByRole("link", { name: "Download Balance Sheet CSV" })
      .getAttribute("href");
    const bsCsvRes = await page.request.get(bsCsvHref!);
    expect(bsCsvRes.status()).toBe(200);
    expect(bsCsvRes.headers()["content-type"]).toContain("text/csv");
    const bsCsvText = await bsCsvRes.text();
    expect(bsCsvText).toContain("Total Assets");
    console.log(`[E2E] Downloaded Balance Sheet CSV: ${bsCsvText.length} bytes`);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
