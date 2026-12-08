import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// A capability at every limit (0.5, M25) on fernwood-25: Admissions has 6 sheets of 40 questions and 20 rules. Its
// sheets fit beside the views at 1440 px, the table scrolls sideways inside its frame (never the page), a row opens
// with all 40 questions reachable, and the Customize text names every sheet.
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-25";
const SHEETS = ["Applications", "Documents", "Interactions", "Fees", "Contacts", "Notes"];
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m25-${name}.png` });

async function open(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Admissions" }).first().click();
  await expect(page.getByRole("heading", { level: 1 }).filter({ hasText: "Admissions" })).toBeVisible();
}

test("the six sheets fit, and the table scrolls inside its frame", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page);
  // The other five sheets are links beside the views, each fully in view.
  for (const name of SHEETS.slice(1)) {
    const link = page.getByRole("link", { name: new RegExp(`^${name}\\s*\\d+$`) });
    await expect(link).toBeInViewport({ ratio: 1 });
  }
  await expect(page.getByRole("cell", { name: "Aarav Shah", exact: true })).toBeVisible();
  const widths = await page.evaluate(() => {
    const table = document.querySelector("table")!;
    let box: HTMLElement | null = table.parentElement;
    while (box && box.scrollWidth <= box.clientWidth) box = box.parentElement;
    return { page: document.documentElement.scrollWidth, view: window.innerWidth, frame: box ? box.scrollWidth > box.clientWidth : false };
  });
  expect(widths.page).toBeLessThanOrEqual(widths.view);
  expect(widths.frame).toBe(true);
  await shot(page, "a-table");
});

test("a row opens with all 40 questions reachable", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page);
  // The row opens in the panel, a dialog named by the row (a click before the table is ready does nothing).
  // Freewheel: the record panel is a side panel (an aside named by the row), opened from the title's link; its
  // sections are a row of buttons ("Record"), not tabs.
  const panel = page.locator("aside#panel").and(page.getByRole("complementary", { name: "Aarav Shah", exact: true }));
  await expect(async () => {
    await page.getByRole("cell", { name: "Aarav Shah", exact: true }).getByRole("link").click();
    await expect(panel).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(panel.getByText("Answer 0", { exact: true })).toBeVisible();
  await shot(page, "b-record");
  // The last question, on whichever tab or section it falls in.
  const tabs = panel.getByRole("navigation", { name: "Record" }).getByRole("button");
  for (let i = 0; i < (await tabs.count()) && !(await panel.getByText("Last answer 0", { exact: true }).isVisible()); i++) await tabs.nth(i).click();
  await panel.getByText("Last answer 0", { exact: true }).scrollIntoViewIfNeeded();
  await expect(panel.getByText("Last answer 0", { exact: true })).toBeVisible();
  await shot(page, "c-record-last");
});

test("the Customize text names all six sheets", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page);
  // Freewheel: Data and Customize are links ("Data or Customize"), each its own page.
  await page.getByRole("navigation", { name: "Data or Customize" }).getByRole("link", { name: "Customize" }).click();
  await expect(page.getByText("How Admissions works")).toBeVisible();
  const text = page.getByRole("button", { name: "Text" });
  if (await text.isVisible()) await text.click();
  for (const name of SHEETS) await expect(page.getByText(new RegExp(`\\b${name}\\b`)).first()).toBeVisible();
  await shot(page, "d-customize");
});
