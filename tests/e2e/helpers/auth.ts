import { expect, type Page } from "@playwright/test";

/**
 * Shared Playwright sign-up helper.
 * Better Auth enforces a 3/10s per-IP rate limit on sign-up in production & local standalone.
 * When multiple E2E journey specs run back-to-back on 127.0.0.1, retry once after the 10s
 * window expires if the rate-limit alert is displayed (never modifies production auth config).
 */
export async function signUpWithRateLimitRetry(
  page: Page,
  params: {
    name: string;
    email: string;
    password: string;
    onAllow429?: (allow: boolean) => void;
  },
) {
  params.onAllow429?.(true);
  await page.goto("/sign-up");
  await page.getByLabel("Full Name").fill(params.name);
  await page.getByLabel("Email").fill(params.email);
  await page.getByLabel("Password").fill(params.password);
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
  params.onAllow429?.(false);
}
