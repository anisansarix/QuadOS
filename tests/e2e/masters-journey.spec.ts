import { expect, test } from "@playwright/test";

import { computeGstinCheckDigit } from "../../src/lib/india";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

test.describe("QuadOS Phase 4.1b Masters browser journey (quados_test)", () => {
  test("Onboarding -> Tax Rates -> Chart of Accounts -> Parties -> Items & Services", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const email = `masters-e2e-${suffix}@example.test`;
    const password = `MastersE2e!${suffix}`;
    const orgName = `E2E Masters Org ${suffix}`;
    const mhGstin = makeValidGstin("27ABCDE1234F1Z");

    // 1. Sign up and onboard a Trading + Services org (Gujarat 24)
    await page.goto("/sign-up");
    await page.getByLabel("Full Name").fill("Masters Owner");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 15_000 });

    await page.getByLabel("Organization Name").fill(orgName);
    await page.getByLabel("Workspace Slug").fill(`e2e-masters-${suffix}`);
    await page.getByLabel("Company Name").fill(`Masters Co ${suffix}`);
    await page.getByLabel("Indian State / UT").selectOption("24");
    await page.getByRole("button", { name: "Create Workspace" }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });

    const nav = page.getByRole("navigation", { name: "Workspace navigation" });

    // 2. Tax Rates — verify auto-seeded GST_18 and EXEMPT
    await nav.getByRole("link", { name: "Tax Rates" }).click();
    await expect(page).toHaveURL(/\/app\/masters\/tax-rates/);
    const gst18Row = page.getByRole("row", { name: /GST_18/ });
    await expect(gst18Row).toBeVisible();
    await expect(gst18Row.getByText("18%", { exact: true })).toBeVisible();
    await expect(gst18Row.getByText(/9% \/ 9% \/ 18%/)).toBeVisible();
    await expect(page.getByRole("row", { name: /EXEMPT/ })).toBeVisible();

    // 3. Chart of Accounts — verify seeded Indian SMB accounts + add custom Expense
    await nav.getByRole("link", { name: "Chart of Accounts" }).click();
    await expect(page).toHaveURL(/\/app\/masters\/gl-accounts/);
    await expect(page.getByText("Accounts Receivable")).toBeVisible();
    await expect(page.getByText("Output CGST")).toBeVisible();
    await expect(page.getByText("TDS Receivable")).toBeVisible();
    await expect(page.getByText("Rounding Adjustment")).toBeVisible();

    await page.getByLabel("Account Code").fill("5300");
    await page.getByLabel("Account Name").fill("Office Rent");
    await page.getByLabel("Account Type", { exact: true }).selectOption("EXPENSE");
    await page.getByRole("button", { name: "Add Account" }).click();
    await expect(page.getByText("GL account created.")).toBeVisible({ timeout: 10_000 });
    await page.reload();
    await expect(page.getByRole("row", { name: /Office Rent/ })).toBeVisible();

    // 4. Parties — create MH Customer (valid GSTIN) & GJ Vendor (TDS 194C 2%)
    await nav.getByRole("link", { name: "Parties" }).click();
    await expect(page).toHaveURL(/\/app\/masters\/parties/);

    await page.getByLabel("Party Type", { exact: true }).selectOption("CUSTOMER");
    await page.getByLabel("Party Code").fill("CUST-001");
    await page.getByLabel("Party Name").fill("Mumbai Buyers Pvt Ltd");
    await page.getByLabel("Indian State / UT").selectOption("27");
    await page.getByLabel("GSTIN (Optional)").fill(mhGstin);
    await page.getByRole("button", { name: "Add Party" }).click();
    await expect(page.getByText("Party created.")).toBeVisible({ timeout: 10_000 });

    await page.getByLabel("Party Type", { exact: true }).selectOption("VENDOR");
    await page.getByLabel("Party Code").fill("VEND-001");
    await page.getByLabel("Party Name").fill("Gujarat Freight Services");
    await page.getByLabel("Indian State / UT").selectOption("24");
    await page.getByLabel("Default TDS Section (Optional)").fill("194C");
    await page.getByLabel("Default TDS Rate % (Optional)").fill("2.00");
    await page.getByRole("button", { name: "Add Party" }).click();
    await expect(page.getByRole("row", { name: /Gujarat Freight Services/ })).toBeVisible({
      timeout: 10_000,
    });

    await page.getByLabel("Filter by party type").selectOption("CUSTOMER");
    await expect(page.getByRole("row", { name: /Mumbai Buyers Pvt Ltd/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Gujarat Freight Services/ })).toHaveCount(0);

    await page.getByLabel("Filter by party type").selectOption("VENDOR");
    await expect(page.getByRole("row", { name: /Gujarat Freight Services/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Mumbai Buyers Pvt Ltd/ })).toHaveCount(0);

    // 5. Items & Services — create tracked GOODS (₹45,000) & SERVICE (SAC + TDS 194J 10%)
    await nav.getByRole("link", { name: "Items & Services" }).click();
    await expect(page).toHaveURL(/\/app\/masters\/items/);

    await page.getByLabel("Item Type", { exact: true }).selectOption("GOODS");
    await page.getByLabel("SKU").fill("LAP-001");
    await page.getByLabel("Name").fill("Business Laptop");
    await page.getByLabel("HSN Code").fill("8471");
    await page.getByLabel("Default Tax Rate").selectOption({ label: "GST_18 — GST 18%" });
    await page.getByLabel("Sale Price (INR)").fill("45000");
    await page.getByRole("button", { name: "Add Item" }).click();
    await expect(page.getByRole("row", { name: /Business Laptop/ })).toBeVisible({
      timeout: 10_000,
    });

    await page.getByLabel("Item Type", { exact: true }).selectOption("SERVICE");
    const trackCheckbox = page.getByLabel("Track Inventory");
    await expect(trackCheckbox).toBeDisabled();
    await expect(trackCheckbox).not.toBeChecked();

    await page.getByLabel("SKU").fill("SRV-001");
    await page.getByLabel("Name").fill("ERP Consulting");
    await page.getByLabel("SAC Code").fill("998314");
    await page.getByLabel("Default Tax Rate").selectOption({ label: "GST_18 — GST 18%" });
    await page.getByLabel("Sale Price (INR)").fill("75000");
    await page.getByLabel("Default TDS Section (Optional)").fill("194J");
    await page.getByLabel("Default TDS Rate % (Optional)").fill("10.00");
    await page.getByRole("button", { name: "Add Item" }).click();
    await expect(page.getByRole("row", { name: /ERP Consulting/ })).toBeVisible({
      timeout: 10_000,
    });

    await page.reload();
    await expect(
      page.getByRole("row", { name: /Business Laptop/ }).getByText("₹45,000.00"),
    ).toBeVisible();
    await expect(
      page.getByRole("row", { name: /ERP Consulting/ }).getByText("₹75,000.00"),
    ).toBeVisible();
    await expect(
      page.getByRole("row", { name: /ERP Consulting/ }).getByText(/TDS 194J/),
    ).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
