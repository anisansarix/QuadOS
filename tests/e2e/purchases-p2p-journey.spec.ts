import { expect, test } from "@playwright/test";

import { computeGstinCheckDigit } from "../../src/lib/india";
import { clickSidebarNav } from "./helpers/nav";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

test.describe("QuadOS Phase 4.3b Procure-to-Pay browser journey (quados_test)", () => {
  test("PO -> Purchase Bill (GRN) -> Debit Note (return stock) -> Service Bill w/ TDS -> TDS Double-Deduction Guard -> Payment Made", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    let allowExpectedGuard409 = false;
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const text = msg.text();
        if (allowExpectedGuard409 && text.includes("status of 409 (Conflict)")) {
          return;
        }
        consoleErrors.push(text);
      }
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const email = `p2p-e2e-${suffix}@example.test`;
    const password = `P2pE2e!${suffix}`;
    const orgName = `E2E P2P Org ${suffix}`;

    // 1. Sign up and onboard a Trading + Services org (Gujarat 24)
    await page.goto("/sign-up");
    await page.getByLabel("Full Name").fill("P2P Owner");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 15_000 });

    await page.getByLabel("Organization Name").fill(orgName);
    await page.getByLabel("Workspace Slug").fill(`e2e-p2p-${suffix}`);
    await page.getByLabel("Company Name").fill(`P2P Traders ${suffix}`);
    await page.getByLabel("Indian State / UT").selectOption("24");
    await page.getByRole("button", { name: "Create Workspace" }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });

    // 2. Create Gujarat Vendor (194C 2%), tracked GOODS (₹1000), SERVICE (₹10000)
    await clickSidebarNav(page, "Parties");
    await expect(page).toHaveURL(/\/app\/masters\/parties/);
    await page.getByLabel("Party Type", { exact: true }).selectOption("VENDOR");
    await page.getByLabel("Party Code").fill("VEND-P2P");
    await page.getByLabel("Party Name").fill("Gujarat Industrial Supply");
    await page.getByLabel("Indian State / UT").selectOption("24");
    await page.getByLabel("GSTIN (Optional)").fill(makeValidGstin("24ABCDE2222F1Z"));
    await page.getByLabel("Default TDS Section (Optional)").fill("194C");
    await page.getByLabel("Default TDS Rate % (Optional)").fill("2.00");
    await page.getByRole("button", { name: "Add Party" }).click();
    await expect(page.getByText("Party created.")).toBeVisible({ timeout: 10_000 });

    await clickSidebarNav(page, "Items & Services");
    await expect(page).toHaveURL(/\/app\/masters\/items/);
    await page.getByLabel("Item Type", { exact: true }).selectOption("GOODS");
    await page.getByLabel("SKU").fill("P2P-LAP");
    await page.getByLabel("Name").fill("Office Workstation");
    await page.getByLabel("HSN Code").fill("8471");
    await page.getByLabel("Default Tax Rate").selectOption({ label: "GST_18 — GST 18%" });
    await page.getByLabel("Purchase Price (INR)").fill("1000");
    await page.getByLabel("Sale Price (INR)").fill("1500");
    await page.getByRole("button", { name: "Add Item" }).click();
    await expect(page.getByRole("row", { name: /Office Workstation/ })).toBeVisible({
      timeout: 10_000,
    });

    await page.getByLabel("Item Type", { exact: true }).selectOption("SERVICE");
    await page.getByLabel("SKU").fill("P2P-SRV");
    await page.getByLabel("Name").fill("Warehouse Logistics Contract");
    await page.getByLabel("SAC Code").fill("998314");
    await page.getByLabel("Default Tax Rate").selectOption({ label: "GST_18 — GST 18%" });
    await page.getByLabel("Purchase Price (INR)").fill("10000");
    await page.getByRole("button", { name: "Add Item" }).click();
    await expect(page.getByRole("row", { name: /Warehouse Logistics Contract/ })).toBeVisible({
      timeout: 10_000,
    });

    // 3. Purchase Order -> Confirm -> Convert to Purchase Bill
    await clickSidebarNav(page, "Purchase Orders", "Orders & Notes");
    await expect(page).toHaveURL(/\/app\/purchases\/orders/);
    await page.getByRole("button", { name: "New Purchase Order" }).click();
    await page.getByLabel("Line 1 Catalog Item").selectOption({
      label: "P2P-LAP — Office Workstation",
    });
    await page.getByLabel("Line 1 Quantity").fill("10");
    await expect(page.getByText("INTRA_STATE (CGST + SGST)")).toBeVisible();
    await expect(page.getByText("₹11,800.00").first()).toBeVisible();
    await page.getByRole("button", { name: "Save Purchase Order" }).click();
    await expect(page).toHaveURL(/\/app\/purchases\/orders\/[0-9a-f-]+$/, { timeout: 15_000 });
    const poId = page.url().split("/").pop()!;

    // Verify authenticated Purchase Order %PDF- download
    const poPdfRes = await page.request.get(`/api/v1/purchases/orders/${poId}/pdf?download=1`);
    expect(poPdfRes.status()).toBe(200);
    expect(poPdfRes.headers()["content-type"]).toContain("application/pdf");
    const poPdfBuf = await poPdfRes.body();
    expect(poPdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(poPdfBuf.byteLength).toBeGreaterThan(2000);
    console.log(`[E2E] Downloaded Purchase Order PDF: ${poPdfBuf.byteLength} bytes`);

    await page.getByRole("button", { name: "Confirm Order" }).click();
    await expect(page.getByText("CONFIRMED", { exact: true })).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: "Convert to Purchase Bill" }).click();
    await expect(page).toHaveURL(/\/app\/purchases\/bills\/[0-9a-f-]+$/, { timeout: 15_000 });

    // 4. Fill Vendor Bill Number -> Post Purchase Bill
    await page.getByLabel("Vendor Bill Number").fill("SUP-INV-001");
    await page.getByRole("button", { name: "Post Purchase Bill" }).click();
    await expect(page.getByText(/Purchase bill posted as PB\//)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("POSTED", { exact: true })).toBeVisible();
    await expect(page.getByText("UNPAID", { exact: true })).toBeVisible();

    // 5. Issue Debit Note with Return tracked goods checked (2 units) -> Post
    await page.getByRole("button", { name: "Issue Debit Note" }).click();
    await page.getByLabel("Reason").fill("Damaged units returned to supplier");
    await page.getByLabel(/Return tracked goods to vendor/).check();
    await page.getByLabel("Line 1 Quantity").fill("2");
    await page.getByRole("button", { name: "Create Draft Debit Note" }).click();
    await expect(page).toHaveURL(/\/app\/purchases\/debit-notes\/[0-9a-f-]+$/, {
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Post Debit Note" }).click();
    await expect(page.getByText(/Debit Note posted as DN\//)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("POSTED", { exact: true })).toBeVisible();

    // 6. Second Purchase Bill (SERVICE ₹10,000 + 18% GST = ₹11,800) with Bill-Time TDS 194C ₹200
    await clickSidebarNav(page, "Purchase Bills");
    await expect(page).toHaveURL(/\/app\/purchases\/bills/);
    await page.getByRole("button", { name: "New Purchase Bill" }).click();
    await page.getByLabel("Vendor Bill Number").fill("SUP-SRV-002");
    await page.getByLabel("Bill-Time TDS Section").fill("194C");
    await page.getByLabel("Bill-Time TDS (INR)").fill("200");
    await page.getByLabel("Line 1 Catalog Item").selectOption({
      label: "P2P-SRV — Warehouse Logistics Contract",
    });
    await page.getByRole("button", { name: "Save Draft Purchase Bill" }).click();
    await expect(page).toHaveURL(/\/app\/purchases\/bills\/[0-9a-f-]+$/, { timeout: 15_000 });

    await page.getByRole("button", { name: "Post Purchase Bill" }).click();
    await expect(page.getByText(/Purchase bill posted as PB\//)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("₹11,600.00").first()).toBeVisible();

    // 7. Test TDS Double-Deduction Guard UX -> then settle cleanly with TDS = 0
    await page.getByRole("button", { name: "Record Payment Made" }).click();
    await expect(page.getByText(/TDS Double-Deduction Guard:/)).toBeVisible();
    await page.getByLabel("Net Paid (INR)").fill("11400");
    await page.getByLabel("Payment-Time TDS (INR)").fill("200");
    allowExpectedGuard409 = true;
    await page.getByRole("button", { name: "Confirm Payment" }).click();
    await expect(page.getByText(/TDS_ALREADY_DEDUCTED_ON_BILL/)).toBeVisible({ timeout: 10_000 });
    allowExpectedGuard409 = false;

    // Now clear Payment-Time TDS to 0 and settle full ₹11,600.00 Net Payable
    await page.getByLabel("Payment-Time TDS (INR)").fill("0");
    await page.getByLabel("Net Paid (INR)").fill("11600");
    await page.getByRole("button", { name: "Confirm Payment" }).click();
    await expect(page.getByText(/Payment PAY\/.* recorded\./)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("PAID", { exact: true })).toBeVisible();

    // Confirm payment appears in Payments Made register
    await clickSidebarNav(page, "Payments Made");
    await expect(page).toHaveURL(/\/app\/purchases\/payments/);
    await expect(page.getByText("₹11,600.00").first()).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
