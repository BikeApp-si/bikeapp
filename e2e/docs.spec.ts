import { expect, test } from "@playwright/test";
import { ROOT, signIn } from "./helpers.ts";

// bikeapp.si/docs (E1, approved as mocked: tmp/screens/e1-a…c): pages in groups, written from the Bike guide, under
// the site's own menu; Next walks them all; on a phone the list folds into one line; Bike's sidebar links out to them.

const docs = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Docs" });
const shot = (name: string) => test.info().outputPath(name);

test("Docs from the site's menu opens the first page; Next walks every page to the last", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(ROOT);
  // The dark home page (plan §9j F17, decided Dec 6) has Docs in its footer, not in the header's menu.
  await page.getByRole("contentinfo").getByRole("link", { name: "Docs" }).click();
  await page.waitForURL(`${ROOT}/docs/what-bike-is`);
  await expect(page.getByRole("heading", { level: 1, name: "What Bike is" })).toBeVisible();
  for (const g of ["Getting started", "Working in Bike", "Building and changing apps", "Run Bike yourself", "Reference"]) await expect(docs(page).getByText(g, { exact: true })).toBeVisible();
  const titles: string[] = [];
  for (;;) {
    const title = (await page.getByRole("heading", { level: 1 }).textContent())!;
    titles.push(title);
    await expect(docs(page).getByRole("link", { name: title, exact: true })).toHaveAttribute("aria-current", "page");
    const next = page.getByRole("link", { name: /Next ›$/ });
    if (!(await next.count())) break;
    await next.click();
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(title);
  }
  // 22 from the Bike guide and 1 on running Bike yourself (O5b): site made true of Freewheel (dea3f40), the open
  // Bike's update, back-up and AI guides come back with its first release.
  expect(titles).toHaveLength(23);
  expect(titles.at(-1)).toBe("Not in Bike yet");
  await expect(page.getByText(/^Payroll, stock and its valuation/)).toBeVisible();
});

test("Customize reads as approved: eyebrow, lead, a quote, the guide's changes and the callout (e1-a)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${ROOT}/docs/customize`);
  await expect(page.getByText("Building and changing apps", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/^Change an app by writing what you want in plain words/)).toBeVisible();
  await expect(page.locator("blockquote")).toHaveText("Add a Legal review step before Signed, only for contracts over $50,000.");
  await expect(page.getByText(/^Nothing is live until the admin clicks Apply/)).toBeVisible();
  await expect(page.getByRole("link", { name: "What Customize can't change Next ›" })).toBeVisible();
  await page.screenshot({ path: shot("e1-built-a-docs.png") });
  await page.screenshot({ path: shot("e1-built-a2-docs-full.png"), fullPage: true });
  expect((await page.request.get(`${ROOT}/docs/no-such-page`)).status()).toBe(404);
});

test("on a phone, the page list folds into one line and opens to every page (e1-b)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ROOT}/docs/customize`);
  await expect(docs(page)).toBeHidden();
  const fold = page.locator("details").filter({ hasText: "Building and changing apps · Customize" });
  await expect(fold).toBeVisible();
  await page.screenshot({ path: shot("e1-built-b-phone.png"), fullPage: true });
  await fold.locator("summary").click();
  await fold.getByRole("link", { name: "Your Inbox" }).click();
  await page.waitForURL(`${ROOT}/docs/your-inbox`);
  await expect(page.getByRole("heading", { level: 1, name: "Your Inbox" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

// Bike links out to the docs, for everyone, in a new tab (e1-c).
for (const [who, email] of [["wade", "wade@fernwood.dev"], ["maya", "maya@fernwood.dev"]] as const) {
  test(`Docs at the foot of the sidebar opens bikeapp.si/docs in a new tab, for ${who} (e1-c)`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, "fernwood", email);
    const link = page.getByRole("complementary").getByRole("link", { name: "Docs" });
    await expect(link).toHaveAttribute("href", `${ROOT}/docs`);
    await expect(link).toHaveAttribute("target", "_blank");
    await page.screenshot({ path: shot(`e1-built-c-sidebar-${who}.png`), clip: { x: 0, y: 0, width: 720, height: 900 } });
    const [tab] = await Promise.all([page.context().waitForEvent("page"), link.click()]);
    await tab.waitForURL(`${ROOT}/docs/what-bike-is`);
  });
}
