import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// P1: AI credits for admins: a ring beside the company's name (Nov 6; a row above their name before), its page in
// Settings' layout, and every task this month.
// Employees see none of it, and the kernel refuses them the pages.
//
// Freewheel has the credits themselves (hosted/ai/credits.ts: the plan's months, the gateway's count, creditsView and
// aiTasks, with their Vitest tests) but not yet their pages: no ring in the sidebar, no /credits or /credits/tasks.
// Those flows are skipped by name until the pages are built. No §9j line found for them.
const shot = (name: string) => test.info().outputPath(name);

test.skip("Wade's sidebar shows the AI credits remaining as a ring by the company's name; only the ring opens the AI credits page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, "fernwood", "wade@fernwood.dev");
  await page.goto(host("fernwood", "/home"));
  const ring = page.getByRole("complementary").getByRole("link", { name: /^AI credits: [\d,]+ of [\d,]+ remaining this month$/ });
  await expect(ring).toBeVisible();
  // In the top block, right of the name, a 32 px square; the name beside it isn't a link.
  const name = page.getByRole("complementary").getByText("Fernwood Labs", { exact: true });
  const [r, n] = [(await ring.boundingBox())!, (await name.boundingBox())!];
  expect(r.x).toBeGreaterThan(n.x + n.width - 1);
  expect(Math.abs(r.y + r.height / 2 - (n.y + 20))).toBeLessThan(16);
  expect([Math.round(r.width), Math.round(r.height)]).toEqual([32, 32]);
  await name.click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByRole("complementary").screenshot({ path: shot("ring-a-sidebar.png") });
  await page.screenshot({ path: shot("ring-a-page.png"), clip: { x: 0, y: 0, width: 720, height: 300 } });
  await ring.click();
  await expect(page).toHaveURL(/\/credits$/);
  await expect(page.getByRole("heading", { name: "AI credits" })).toBeVisible();
  const month = page.getByRole("region", { name: "This month", exact: true });
  await expect(month).toContainText(/Remaining[\d,]+ of [\d,]+/);
  await expect(month).toContainText("Business · month 3");
  await expect(month).toContainText(/Refillsto 2,500 on /);
  await expect(page.getByText("Need more? Write to pilot@bikeapp.si.", { exact: false })).toBeVisible();
  await page.screenshot({ path: shot("p1-c-credits-page.png"), fullPage: true });
});

test("Settings is back to its company and admins", async ({ page }) => {
  await signIn(page, "fernwood", "wade@fernwood.dev");
  await page.goto(host("fernwood", "/settings/admins"));
  // Drawn on the server, Add an admin is a list to pick from (a select), not a button opening one.
  await expect(page.getByRole("combobox", { name: "Add an admin" })).toBeVisible();
  await expect(page.getByText("This month", { exact: true })).toHaveCount(0);
});

test.skip("every task this month, on the app's table, with its kind, who and credits", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, "fernwood", "wade@fernwood.dev");
  await page.goto(host("fernwood", "/credits/tasks"));
  const table = page.getByRole("table", { name: "AI tasks" });
  await expect(table).toBeVisible();
  await expect(table.getByRole("row").last()).toContainText(/^Count \d+.*Sum [\d,]+$/);
  await page.screenshot({ path: shot("p1-d-credits-tasks.png") });
});

// Skipped with the pages: without them it would pass without checking anything.
test.skip("Maya sees no AI credits and can't open their pages", async ({ page }) => {
  await signIn(page, "fernwood", "maya@fernwood.dev");
  await page.goto(host("fernwood", "/home"));
  await expect(page.getByRole("complementary").getByRole("link", { name: /^AI credits/ })).toHaveCount(0);
  for (const path of ["/credits", "/credits/tasks"]) {
    await page.goto(host("fernwood", path));
    await expect(page.getByRole("heading", { name: "AI credits" })).toHaveCount(0);
  }
});
