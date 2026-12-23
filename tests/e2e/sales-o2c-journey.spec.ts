import { expect, test } from "@playwright/test";

import { computeGstinCheckDigit } from "../../src/lib/india";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

test.describe("QuadOS Phase 4.2c Order-to-Cash & PDF E2E journey (quados_test)", () => {
  test("PDF customizer -> Quotation -> Sales Order -> Posted Invoice -> %PDF- download -> Receipt w/ TDS -> Credit Note", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    let allowSignUp429 = true;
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
    const email = `o2c-e2e-${suffix}@example.test`;
    const password = `O2cE2e!${suffix}`;
    const orgName = `E2E O2C Org ${suffix}`;
    const customerGstin = makeValidGstin("27ABCDE5678F1Z");

    // 1. Sign up and onboard (Maharashtra 27)
    // Better Auth enforces a 3/10s rate limit on sign-up per IP; when all 4 journey specs
    // run sequentially on 127.0.0.1, retry once after the 10s window expires if throttled.
    await page.goto("/sign-up");
    await page.getByLabel("Full Name").fill("O2C Owner");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create Account" }).click();
    const rateLimitAlert = page.getByText(/Too many requests/i);
    const navigated = await page
      .waitForURL(/\/onboarding/, { timeout: 3_000 })
      .then(() => true)
      .catch(() => false);
    if (!navigated && (await rateLimitAlert.isVisible().catch(() => false))) {
      await page.waitForTimeout(10_500);
      await page.getByRole("button", { name: "Create Account" }).click();
    }
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 15_000 });
    allowSignUp429 = false;

    await page.getByLabel("Organization Name").fill(orgName);
    await page.getByLabel("Workspace Slug").fill(`e2e-o2c-${suffix}`);
    await page.getByLabel("Company Name").fill(`O2C Traders ${suffix}`);
    await page.getByLabel("Indian State / UT").selectOption("27");
    await page.getByRole("button", { name: "Create Workspace" }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });

    const nav = page.getByRole("navigation", { name: "Workspace navigation" });

    // 2. Customize Invoice PDF Template
    await nav.getByRole("link", { name: "Invoice PDF Template" }).click();
    await expect(page).toHaveURL(/\/app\/settings\/pdf/);
    await page.getByLabel("Accent Color", { exact: true }).fill("#1D4ED8");
    await page.getByLabel("Tagline (optional)").fill("Trusted B2B Partner");
    await page.getByLabel("Bank Name").fill("HDFC Bank");
    await page.getByLabel("IFSC Code").fill("HDFC0001234");
    await page.getByLabel("UPI ID (VPA)").fill("o2ctraders@okhdfcbank");
    await page.getByLabel("Show UPI QR Code (Posted & Unpaid)").check();
    await page.getByRole("button", { name: "Save PDF Settings" }).click();
    await expect(page.getByText("Invoice PDF template settings saved.")).toBeVisible({
      timeout: 10_000,
    });
    await page.reload();
    await expect(page.getByLabel("Accent Color", { exact: true })).toHaveValue("#1D4ED8");
    await expect(page.getByLabel("UPI ID (VPA)")).toHaveValue("o2ctraders@okhdfcbank");

    // 3. Create Customer (MH 27) & Service Item (SAC 998314, ₹10,000, GST 18%)
    await nav.getByRole("link", { name: "Parties" }).click();
    await expect(page).toHaveURL(/\/app\/masters\/parties/);
    await page.getByLabel("Party Type", { exact: true }).selectOption("CUSTOMER");
    await page.getByLabel("Party Code").fill("CUST-O2C");
    await page.getByLabel("Party Name").fill("Pune Tech Solutions");
    await page.getByLabel("Indian State / UT").selectOption("27");
    await page.getByLabel("GSTIN (Optional)").fill(customerGstin);
    await page.getByRole("button", { name: "Add Party" }).click();
    await expect(page.getByText("Party created.")).toBeVisible({ timeout: 10_000 });

    await nav.getByRole("link", { name: "Items & Services" }).click();
    await expect(page).toHaveURL(/\/app\/masters\/items/);
    await page.getByLabel("Item Type", { exact: true }).selectOption("SERVICE");
    await page.getByLabel("SKU").fill("SRV-O2C");
    await page.getByLabel("Name").fill("Annual Maintenance Contract");
    await page.getByLabel("SAC Code").fill("998314");
    await page.getByLabel("Default Tax Rate").selectOption({ label: "GST_18 — GST 18%" });
    await page.getByLabel("Sale Price (INR)").fill("10000");
    await page.getByRole("button", { name: "Add Item" }).click();
    await expect(page.getByRole("row", { name: /Annual Maintenance Contract/ })).toBeVisible({
      timeout: 10_000,
    });

    // 4. Create Quotation -> verify live intra-state GST calculation
    await nav.getByRole("link", { name: "Quotations" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/quotations/);
    await page.getByRole("button", { name: "New Quotation" }).click();
    await page.getByLabel("Line 1 Catalog Item").selectOption({
      label: "SRV-O2C — Annual Maintenance Contract",
    });
    await expect(page.getByText("INTRA_STATE (CGST + SGST)")).toBeVisible();
    await expect(page.getByText("₹11,800.00").first()).toBeVisible();
    await page.getByRole("button", { name: "Save Quotation" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/quotations\/[0-9a-f-]+$/, { timeout: 15_000 });
    const quotationId = page.url().split("/").pop()!;

    // Verify authenticated Quotation %PDF- download
    const qPdfRes = await page.request.get(
      `/api/v1/sales/quotations/${quotationId}/pdf?download=1`,
    );
    expect(qPdfRes.status()).toBe(200);
    expect(qPdfRes.headers()["content-type"]).toContain("application/pdf");
    const qPdfBuf = await qPdfRes.body();
    expect(qPdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(qPdfBuf.byteLength).toBeGreaterThan(2000);
    console.log(`[E2E] Downloaded Quotation PDF: ${qPdfBuf.byteLength} bytes`);

    // 5. Accept Quotation -> Convert to Sales Order -> Confirm -> Convert to Tax Invoice
    await page.getByRole("button", { name: "Mark Accepted" }).click();
    await expect(page.getByText("ACCEPTED", { exact: true })).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: "Convert to Sales Order" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/orders\/[0-9a-f-]+$/, { timeout: 15_000 });
    await page.getByRole("button", { name: "Confirm Order" }).click();
    await expect(page.getByText("CONFIRMED", { exact: true })).toBeVisible({ timeout: 10_000 });

    await page.getByRole("button", { name: "Convert to Tax Invoice" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/invoices\/[0-9a-f-]+$/, { timeout: 15_000 });
    const invoiceId = page.url().split("/").pop()!;

    // 6. Post Draft Invoice
    await page.getByRole("button", { name: "Post Invoice" }).click();
    await expect(page.getByText(/Invoice posted as/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("POSTED", { exact: true })).toBeVisible();
    await expect(page.getByText("UNPAID", { exact: true })).toBeVisible();

    // 7. Authenticated %PDF- binary download check against .next/standalone/server.js
    const pdfRes = await page.request.get(`/api/v1/sales/invoices/${invoiceId}/pdf?download=1`);
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()["content-type"]).toContain("application/pdf");
    expect(pdfRes.headers()["content-disposition"]).toContain("attachment");
    const pdfBuf = await pdfRes.body();
    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdfBuf.byteLength).toBeGreaterThan(2000);
    console.log(`[E2E] Downloaded posted invoice PDF: ${pdfBuf.byteLength} bytes`);

    // 8. Record Payment Receipt with manual TDS (10800 net + 1000 TDS = 11800 gross)
    await page.getByRole("button", { name: "Record Payment Receipt" }).click();
    await page.getByLabel("Net Received (INR)").fill("10800");
    await page.getByLabel("TDS Deducted (INR)").fill("1000");
    await page.getByLabel("TDS Section (optional)").fill("194J");
    await page.getByRole("button", { name: "Confirm Receipt" }).click();
    await expect(page.getByText(/Receipt .* recorded\./)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("PAID", { exact: true })).toBeVisible();

    // 9. Second Invoice -> Issue Credit Note (price/service adjustment, restock unchecked) -> Post
    await nav.getByRole("link", { name: "Tax Invoices" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/invoices/);
    await page.getByRole("button", { name: "New Draft Invoice" }).click();
    await page.getByLabel("Line 1 Catalog Item").selectOption({
      label: "SRV-O2C — Annual Maintenance Contract",
    });
    await page.getByRole("button", { name: "Save Draft Invoice" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/invoices\/[0-9a-f-]+$/, { timeout: 15_000 });
    await page.getByRole("button", { name: "Post Invoice" }).click();
    await expect(page.getByText(/Invoice posted as/)).toBeVisible({ timeout: 15_000 });

    await page.getByRole("button", { name: "Issue Credit Note" }).click();
    await page.getByLabel("Reason").fill("Service billing waiver");
    await expect(page.getByLabel(/Restock returned goods/)).not.toBeChecked();
    await page.getByRole("button", { name: "Create Draft Credit Note" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/credit-notes\/[0-9a-f-]+$/, { timeout: 15_000 });
    await page.getByRole("button", { name: "Post Credit Note" }).click();
    await expect(page.getByText(/Credit Note posted as/)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("POSTED", { exact: true })).toBeVisible();
    const creditNoteId = page.url().split("/").pop()!;

    // Verify authenticated Credit Note %PDF- download
    const cnPdfRes = await page.request.get(
      `/api/v1/sales/credit-notes/${creditNoteId}/pdf?download=1`,
    );
    expect(cnPdfRes.status()).toBe(200);
    expect(cnPdfRes.headers()["content-type"]).toContain("application/pdf");
    const cnPdfBuf = await cnPdfRes.body();
    expect(cnPdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(cnPdfBuf.byteLength).toBeGreaterThan(2000);
    console.log(`[E2E] Downloaded Credit Note PDF: ${cnPdfBuf.byteLength} bytes`);

    // Check Receipts & Credit Notes registers render cleanly
    await nav.getByRole("link", { name: "Receipts" }).click();
    await expect(page).toHaveURL(/\/app\/sales\/receipts/);
    await expect(page.getByText("194J")).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
