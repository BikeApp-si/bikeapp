import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// ⌘K, keyboard moves and filters in plain words (0.4, M21) on fernwood-21: Wade goes anywhere with ⌘K; Maya's ⌘K
// lists only what she may open; the table moves by keyboard, a status change included; plain words become the
// filter chips (filter-words@1's recorded answers).
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-21";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m21-${name}.png` });
const bar = (page: Page) => page.getByRole("dialog", { name: "Go to" });
const results = (page: Page) => page.getByRole("listbox", { name: "Results" });

async function command(page: Page, text: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await expect(bar(page)).toBeVisible();
  await bar(page).getByLabel("Search Bike").fill(text);
}

test("Wade goes anywhere with ⌘K", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  // Before typing: capabilities, Do it yourself, pages.
  await page.keyboard.press("ControlOrMeta+k");
  await expect(results(page).getByRole("option", { name: "Customer contracts", exact: true })).toBeVisible();
  await shot(page, "a0-command-bar-open");
  await page.keyboard.press("Escape");
  await command(page, "nor");
  await expect(results(page).getByRole("option").first()).toBeVisible();
  // The contract, and its renewal (whose title is the contract it links to). Freewheel names a row's app and sheet,
  // without its step.
  await expect(results(page).getByRole("option", { name: "Northwind Customer contracts · Contracts", exact: true })).toBeVisible();
  await expect(results(page).getByRole("option", { name: "Northwind Customer contracts · Renewals" })).toBeVisible();
  await shot(page, "a-command-bar");

  // A row opens in its capability's panel.
  await page.keyboard.press("Enter");
  // Freewheel: the record panel is a side panel beside the table (an aside), not a dialog (F10).
  await expect(page.getByRole("complementary", { name: "Northwind" })).toBeVisible();

  // A capability, by its name; then a new contract from anywhere.
  await command(page, "spend");
  await results(page).getByRole("option", { name: "Spend", exact: true }).click();
  // .first(): Freewheel has the button in the top bar and again at the foot of the table.
  await expect(page.getByRole("button", { name: "Request a purchase" }).first()).toBeVisible();
  await command(page, "new contract");
  await expect(results(page).getByRole("option", { name: "New contract Customer contracts" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  // Freewheel: a new row opens as a row of the table to fill in (F9), not a form in a dialog.
  await expect(page.getByRole("row", { name: "New contract" })).toBeVisible();

  // The sidebar's Search opens it too; Esc closes it.
  await page.getByRole("button", { name: /Search/ }).click();
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar(page)).toBeHidden();
});

test("Maya's ⌘K lists only what she may open", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await command(page, "lunch");
  await expect(results(page).getByRole("option", { name: /^Team lunch/ })).toBeVisible();
  await shot(page, "b-command-bar-maya");
  await bar(page).getByLabel("Search Bike").fill("north");
  await expect(results(page).getByRole("option")).toHaveCount(0);
  await bar(page).getByLabel("Search Bike").fill("audit");
  await expect(results(page).getByRole("option")).toHaveCount(0);
  // Her expense opens in her own view of Spend.
  await bar(page).getByLabel("Search Bike").fill("taxi");
  await results(page).getByRole("option", { name: /^Taxi to SFO/ }).click();
  // Freewheel: the record panel is a side panel (an aside), not a dialog (F10).
  await expect(page.getByRole("complementary", { name: "Taxi to SFO" })).toBeVisible();
});

// Recorded answer missing: filter-words@1. Bike 1's answers were recorded with today = 2026-10-27 in the request;
// Freewheel asks with the real today (the clock, [~] in the catalogue), so the request differs and has no recording.
// Recording it again wouldn't hold: the request names the day it runs, so the answer misses from the next day on. It
// waits on a fixed day for the flows (Dec 7, an open question).
test.skip("plain words become filter chips", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await expect(page.getByText(/Count 12$/)).toBeVisible();
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByLabel("Describe the rows").fill("renewing next month over $20,000");
  await shot(page, "c0-filter-words-box");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Renews on Nov 1, 2026 – Nov 30, 2026")).toBeVisible();
  await expect(page.getByText("Value a year from $20,000")).toBeVisible();
  await expect(page.getByText(/showing 2$/)).toBeVisible();
  await shot(page, "c-plain-words");

  // The chips are ordinary ones.
  // Freewheel: a chip's × is a link to the table without it.
  await page.getByRole("link", { name: "Remove Renews on Nov 1, 2026 – Nov 30, 2026" }).click();
  await page.getByRole("link", { name: "Remove Value a year from $20,000" }).click();
  await expect(page.getByText(/Count 12$/)).toBeVisible();

  // What it can't use is said under the box, and nothing is added for it.
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Spend" }).first().click();
  await page.getByRole("link", { name: /^Expenses/ }).click();
  await expect(page.getByRole("cell", { name: "Keyboard", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Filter" }).click();
  await page.getByLabel("Describe the rows").fill("the ones with a receipt");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Bike can't filter by whether a receipt is attached." })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Remove / })).toHaveCount(0);
});

// Not built in Freewheel: picking a row with the arrow keys, x to select it and s for its status menu. Freewheel's
// table moves by cell (arrow keys between cells, Enter to edit, Esc to put it back: plan §9j, F9).
test.skip("the table moves by keyboard, a status change included", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await expect(page.getByText(/Count 12$/)).toBeVisible();
  const first = page.locator("tbody tr[data-row]").first();
  const second = page.locator("tbody tr[data-row]").nth(1);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(second).toHaveClass(/outline-primary/);
  await page.keyboard.press("ArrowUp");
  await expect(first).toHaveClass(/outline-primary/);

  // Enter opens it; Esc closes the panel, and the row stays picked.
  const name = (await first.locator("td").nth(1).textContent())!.trim();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name })).toHaveCount(0);
  await expect(first).toHaveClass(/outline-primary/);

  // x selects it; s opens its status menu, and the keyboard moves it.
  await page.keyboard.press("x");
  await expect(first.getByRole("checkbox", { name: "Select" })).toBeChecked();
  await page.keyboard.press("x");
  await page.keyboard.press("s");
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem").first()).toBeVisible();
  await expect(page.getByRole("dialog", { name })).toHaveCount(0);
  await page.keyboard.press("ArrowDown");
  await shot(page, "d-keyboard-status");
  // The last item is the move back, Active; End goes there, Enter moves it.
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem").last()).toBeFocused();
  await expect(menu.getByRole("menuitem").last()).toContainText("Active");
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await expect(page.locator("tbody tr[data-row]", { hasText: name }).first()).toContainText("Active");

  // An ordinary move, in the Audit log.
  await page.getByRole("link", { name: "Audit log" }).click();
  await page.getByLabel("Search the log").fill(name);
  await expect(page.getByRole("cell", { name: "row.step" }).first()).toBeVisible();
});

// #3: moving the mouse over the results crashed the page ("Something went wrong"): scrolling the picked line into view
// returned a Promise from the effect in current Chrome, and React took it for a cleanup.
test("⌘K: the mouse over the results moves the pick, and nothing crashes (#3)", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await signIn(page, "fernwood-21", "wade@fernwood.dev");
  await page.goto(host("fernwood-21", "/home"));
  await page.getByRole("link", { name: "Onboarding" }).first().click();
  // Once the app's page has loaded, with its scripts.
  await page.waitForURL(/\/a\//);
  await expect(page.getByRole("heading", { name: "Onboarding" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const list = page.getByRole("listbox", { name: "Results" });
  await expect(list.getByRole("option").nth(3)).toBeVisible();
  for (const n of [1, 2, 3, 2, 0]) await list.getByRole("option").nth(n).hover();
  await expect(list.getByRole("option").nth(0)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("Something went wrong")).toHaveCount(0);
  expect(errors).toEqual([]);
});
