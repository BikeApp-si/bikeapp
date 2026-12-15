import { tmpdir } from "node:os";
import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// The sidebar is as tall as the window: its list scrolls on its own, the name and Log out stay at the bottom,
// and it stays put while the page scrolls. Date fields have a calendar beside them; typing still works.
const shot = (name: string) => `${tmpdir()}/freewheel-screens/${name}.png`;

test("on a short window the sidebar keeps the name and Log out in view, and stays put", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await signIn(page, "fernwood", "wade@fernwood.dev");
  const sidebar = page.getByRole("complementary");
  const me = sidebar.getByRole("button", { name: /Wade Wilson/ });
  const inView = async () => {
    const box = (await me.boundingBox())!;
    return box.y >= 0 && box.y + box.height <= 500;
  };
  expect(await inView()).toBe(true);
  // The list is longer than the space, so it scrolls by itself.
  const list = sidebar.locator("nav");
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

  // A long page scrolls inside its panel; the sidebar doesn't move.
  await page.goto(host("fernwood", "/audit"));
  const top = (await sidebar.boundingBox())!.y;
  await page.mouse.move(900, 400);
  await page.mouse.wheel(0, 2000);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll("div")].some((el) => el.scrollTop > 0 && !el.closest("aside")))).toBe(true);
  expect((await sidebar.boundingBox())!.y).toBe(top);
  expect(await inView()).toBe(true);
  await page.screenshot({ path: shot("sidebar-short") });
  await me.click();
  await expect(page.getByRole("menuitem", { name: "Log out" })).toBeVisible();
});

// Freewheel adds a row in the table (plan §9j F9, decided default 5): Start is a date of the record's Edit (7b), left
// unsaved (Cancel).
test("the sidebar stays where it was scrolled to when another app opens, and when it draws itself again (Dec 11)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 });
  await signIn(page, "fernwood", "wade@fernwood.dev");
  const list = page.getByRole("complementary").locator("nav");
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const at = await list.evaluate((el) => el.scrollTop);
  expect(at).toBeGreaterThan(0);
  const app = list.getByRole("link", { name: "Customer contracts" });
  await app.click();
  await expect(page.getByRole("heading", { level: 1 }).filter({ hasText: "Customer contracts" })).toBeVisible();
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(at);
  // A change elsewhere redraws the list; it stays put.
  await page.evaluate(() => document.body.dispatchEvent(new CustomEvent("bike:table")));
  await page.waitForResponse((r) => r.url().includes("/sidebar?"));
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBe(at);
});

test("a date field's calendar fills the date, and typing still works", async ({ page }) => {
  await signIn(page, "fernwood", "wade@fernwood.dev");
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await page.getByRole("cell", { name: "Lumen Retail", exact: true }).getByRole("link").click();
  const panel = page.getByRole("complementary", { name: "Lumen Retail" });
  await panel.getByRole("button", { name: "Edit" }).click();
  const start = panel.getByLabel("Start", { exact: true });
  await start.locator("xpath=..").getByRole("button", { name: "Calendar" }).click();
  await page.getByRole("button", { name: /15th/ }).click();
  await expect(start).toHaveValue(/^[A-Z][a-z]{2} 15, 20\d\d$/);
  await page.screenshot({ path: shot("date-picked") });
  // Typed, as before.
  await start.fill("Nov 1, 2026");
  await start.locator("xpath=..").getByRole("button", { name: "Calendar" }).click();
  await expect(page.getByRole("button", { name: "Sunday, November 1st, 2026, selected" })).toBeVisible();
  await page.screenshot({ path: shot("date-picker") });
  await panel.getByRole("button", { name: "Cancel" }).click();
});

// #4: on a short window Home's content was centred inside its scrolling area, so its top (the heading and the message
// box) sat above where scrolling starts and couldn't be reached. It starts a fixed distance under the top bar now.
test("on a short window Home starts under the top bar, heading and message box in view (#4)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 670 });
  await signIn(page, "fernwood", "wade@fernwood.dev");
  await page.goto(host("fernwood", "/home"));
  // Freewheel: the top bar's title is the page's h1 ("Home"); the day's heading is the one below it.
  const heading = page.getByRole("heading", { level: 2 }).first();
  await expect(heading).toBeVisible();
  const top = (await heading.boundingBox())!.y;
  // Under the 56 px top bar (T1), with the fixed margin above it, and not pushed off the top.
  expect(top).toBeGreaterThanOrEqual(56 + 32);
  expect(top).toBeLessThan(160);
  // Freewheel names the box "Message to Bike"; its placeholder is Bike 1's words.
  await expect(page.getByPlaceholder("Ask about your data")).toBeInViewport();
});

// #8: Home's box offered only CSV and PDF, so a document pack's Word write-up and zip export couldn't be picked (a
// flow attaching them passes: Playwright doesn't apply the picker's filter, so the filter itself is checked here).
test("Home's attach takes a document pack: PDF, Word, Markdown, Excel, CSV and zip (#8, #10)", async ({ page }) => {
  await signIn(page, "fernwood", "wade@fernwood.dev");
  await page.goto(host("fernwood", "/home"));
  const accept = await page.locator('input[type="file"]').first().getAttribute("accept");
  for (const ext of [".pdf", ".docx", ".md", ".xlsx", ".csv", ".zip"]) expect(accept?.split(",")).toContain(ext);
});
