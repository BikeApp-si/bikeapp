import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// A click in the sidebar shows the loading screen at once, not the page being left, until the new page arrives.
// The server's answer is held back on purpose so the in-between moment can be seen.
// The navigation's own request (an RSC fetch that isn't a prefetch) waits two seconds; a request the browser
// has already dropped is let go.
async function slowNavigation(route: import("@playwright/test").Route) {
  const h = route.request().headers();
  if (h["rsc"] && !h["next-router-prefetch"]) await new Promise((r) => setTimeout(r, 2_000));
  await route.continue().catch(() => {});
}

// Freewheel's pages are whole pages drawn on the server (plan §9j, decided Dec 6: no React, nothing renders in the
// browser): a sidebar link is a plain link, so there is no loading screen drawn in the browser between two pages.
test.skip("switching capabilities shows the loading screen, never the old capability", async ({ page }) => {
  await signIn(page, "fernwood", "wade@fernwood.dev");
  const sidebar = page.getByRole("complementary");
  await sidebar.getByRole("link", { name: /^Spend/ }).click();
  await page.waitForURL(/\/c\//);
  const spendUrl = page.url();
  // The capability's own header (its name), not the sidebar's link.
  const title = (name: string) => page.getByRole("heading", { level: 1 }).filter({ hasText: name });
  await expect(title("Spend")).toBeVisible();

  // Hold back the next page's data (Next sends it with an RSC header) for two seconds.
  await page.route("**/*", slowNavigation);
  await sidebar.getByRole("link", { name: /^Hiring/ }).click();
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible({ timeout: 1_000 });
  await expect(title("Spend")).toHaveCount(0);

  await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0, { timeout: 15_000 });
  expect(page.url()).not.toBe(spendUrl);
  await expect(title("Hiring")).toBeVisible();
  await page.unroute("**/*");

  // And a Workspace page, from a capability.
  await page.route("**/*", slowNavigation);
  await sidebar.getByRole("link", { name: /^People/ }).click();
  await expect(page.getByRole("status", { name: "Loading" })).toBeVisible({ timeout: 1_000 });
  await page.waitForURL(host("fernwood", "/people"), { timeout: 15_000 });
  await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0, { timeout: 15_000 });
});

// Found with the loading screen: a capability's own add button didn't open its form once the page was showing.
// Freewheel asks a new row's questions in the table (plan §9j F9, decided default 5): the add button opens the new
// row, not a form panel; Esc puts it away.
test("a capability's own add button opens its form, on a page already open", async ({ page }) => {
  await signIn(page, "fernwood", "maya@fernwood.dev");
  await page.getByRole("complementary").getByRole("link", { name: /^Time off/ }).click();
  await expect(page.getByRole("heading", { level: 1 }).filter({ hasText: "Time off" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Request time off" }).first().click();
  const form = page.locator("tr#new-row input, tr#new-row select").first();
  await expect(form).toBeVisible();
  await expect(form).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(page).not.toHaveURL(/new=1/);
  // And again, after closing it.
  await page.getByRole("button", { name: "Request time off" }).first().click();
  await expect(form).toBeVisible();
});
