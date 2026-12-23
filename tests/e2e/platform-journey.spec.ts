import { expect, test } from "@playwright/test";

import { computeGstinCheckDigit } from "../../src/lib/india";

function makeValidGstin(prefix14: string): string {
  const check = computeGstinCheckDigit(prefix14);
  if (!check) throw new Error(`Invalid GSTIN prefix: ${prefix14}`);
  return `${prefix14}${check}`;
}

test.describe("QuadOS Phase 3.3 full browser platform journey (quados_test)", () => {
  test("unauthenticated access to /app redirects to /sign-in", async ({ page }) => {
    await page.goto("/app");
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("heading", { name: "Sign in to QuadOS" })).toBeVisible();
  });

  test("Sign Up -> Onboarding -> Branches -> Company Settings -> Audit Log -> Sign Out -> Sign In", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));

    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const email = `e2e-${suffix}@example.test`;
    const password = `E2eStrongPass!${suffix}`;
    const orgName = `E2E Orbit Group ${suffix}`;
    const orgSlug = `e2e-orbit-${suffix}`;
    const companyName = `Orbit Trading ${suffix}`;
    const gjGstin = makeValidGstin("24ABCDE1234F1Z");
    const mhGstin = makeValidGstin("27ABCDE1234F1Z");

    // 1. Sign up -> /onboarding
    await page.goto("/sign-up");
    await page.getByLabel("Full Name").fill("Anis E2E Owner");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/\/onboarding/, { timeout: 15_000 });

    // 2. Complete Onboarding Wizard (Trading + Services, Gujarat 24 branch)
    await page.getByLabel("Organization Name").fill(orgName);
    await page.getByLabel("Workspace Slug").fill(orgSlug);
    await page.getByLabel("Company Name").fill(companyName);
    await page.getByLabel("Legal Name").fill(`${companyName} Pvt Ltd`);
    await page.getByLabel("PAN (Optional)").fill("ABCDE1234F");
    await page.getByLabel("Branch Name").fill("Ahmedabad HO");
    await page.getByLabel("Branch Code").fill("AMD");
    await page.getByLabel("Indian State / UT").selectOption("24");
    await page.getByLabel("GSTIN (Optional)").fill(gjGstin);
    await page.getByLabel("City (Optional)").fill("Ahmedabad");
    await page.getByLabel("Pincode (Optional)").fill("380001");
    await page.getByRole("button", { name: "Create Workspace" }).click();

    // 3. Overview page shows org, company, FY label, both module badges, and Warehouses link
    await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: orgName })).toBeVisible();
    await expect(page.getByText("Trading / Inventory")).toBeVisible();
    await expect(page.getByText("Services / Agencies")).toBeVisible();
    await expect(page.getByText(/FY\d{4}-\d{2}/).first()).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", {
        name: "Warehouses",
      }),
    ).toBeVisible();

    // 4. Add second Maharashtra (27) branch as default
    await page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: "Branches & GSTINs" })
      .click();
    await expect(page).toHaveURL(/\/app\/settings\/branches/);
    await page.getByLabel("Indian State / UT").selectOption("27");
    await page.getByLabel("Branch Name").fill("Mumbai Branch");
    await page.getByLabel("Branch Code").fill("MUM");
    await page.getByLabel("GSTIN (Optional)").fill(mhGstin);
    await page.getByLabel("City (Optional)").fill("Mumbai");
    await page.getByLabel("Set as default branch").check();
    await page.getByRole("button", { name: "Add Branch" }).click();

    const mumRow = page.getByRole("row", { name: /Mumbai Branch/ });
    const amdRow = page.getByRole("row", { name: /Ahmedabad HO/ });
    await expect(mumRow).toBeVisible({ timeout: 10_000 });
    await expect(mumRow.getByText("Default", { exact: true })).toBeVisible();
    await expect(amdRow).toBeVisible();
    await expect(amdRow.getByText("Default", { exact: true })).toHaveCount(0);

    // 5. Disable Inventory & Warehouses module and verify persistence across reload
    await page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: "Company Settings" })
      .click();
    await expect(page).toHaveURL(/\/app\/settings\/company/);
    const inventoryCheckbox = page.getByLabel("Inventory & Warehouses").first();
    await expect(inventoryCheckbox).toBeChecked();
    await inventoryCheckbox.uncheck();
    await page.getByRole("button", { name: "Save Company Settings" }).first().click();
    await expect(page.getByText("Company settings saved.")).toBeVisible({ timeout: 10_000 });

    await page.reload();
    await expect(page.getByLabel("Inventory & Warehouses").first()).not.toBeChecked();
    await expect(
      page.getByRole("navigation", { name: "Workspace navigation" }).getByRole("link", {
        name: "Warehouses",
      }),
    ).toHaveCount(0);

    // 6. Verify immutable audit log entries
    await page
      .getByRole("navigation", { name: "Workspace navigation" })
      .getByRole("link", { name: "Audit Log" })
      .click();
    await expect(page).toHaveURL(/\/app\/settings\/audit-logs/);
    await expect(page.getByText("organization.created")).toBeVisible();
    await expect(page.getByText("branch.created")).toBeVisible();
    await expect(page.getByText("company.updated")).toBeVisible();

    // 7. Sign out -> confirm /app redirects -> sign back in
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(page).toHaveURL(/\/sign-in/, { timeout: 10_000 });

    await page.goto("/app");
    await expect(page).toHaveURL(/\/sign-in/);

    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign In" }).click();
    // Fresh sign-in session has no active_organization_id yet -> lands on /select-org
    await expect(page).toHaveURL(/\/select-org/, { timeout: 15_000 });
    await expect(page.getByText(orgName)).toBeVisible();
    await page.getByRole("button", { name: "Open" }).click();
    await expect(page).toHaveURL(/\/app$/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { name: orgName })).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});
