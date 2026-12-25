import type { Locator, Page } from "@playwright/test";

export type SidebarSectionName = "Orders & Notes" | "Accounting & Reports" | "Setup & Admin";

/**
 * Return the desktop workspace navigation landmark inside `<aside>`.
 */
export function getSidebarNav(page: Page): Locator {
  return page.locator("aside").getByRole("navigation", { name: "Workspace navigation" });
}

/**
 * Ensure a collapsible sidebar section is expanded so its links are visible in the DOM.
 */
export async function expandSidebarSection(page: Page, sectionName: SidebarSectionName) {
  const nav = getSidebarNav(page);
  const toggle = nav.getByRole("button", { name: sectionName, exact: true });
  const expanded = await toggle.getAttribute("aria-expanded");
  if (expanded !== "true") {
    await toggle.click();
  }
}

/**
 * Navigate using the Civic Ledger sidebar. If the target link is not currently visible
 * (e.g., its collapsible group is closed), expands `sectionName` before clicking.
 */
export async function clickSidebarNav(
  page: Page,
  linkName: string,
  sectionName?: SidebarSectionName,
) {
  const nav = getSidebarNav(page);
  const link = nav.getByRole("link", { name: linkName, exact: true });

  if (!(await link.isVisible().catch(() => false)) && sectionName) {
    await expandSidebarSection(page, sectionName);
  }

  await link.click();
}
