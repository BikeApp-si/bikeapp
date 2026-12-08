import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";
import { pickLayout } from "./lib/table.ts";
import { openCustomize } from "./lib/customize.ts";

// pnpm site:shots: the whole file in a 2× window, for the website.
const SITE_SHOTS = process.env.SITE_SHOTS === "1";
if (SITE_SHOTS) test.use({ deviceScaleFactor: 2 });

// The website's product screenshots (hosted/site/files), from fernwood-shots, a copy of Fernwood no other
// flow changes, so they show the seeded company and nothing a test left behind. Nothing is saved: each is taken with
// the change still open. Copied by hand into the site's files when the site's pictures are renewed.
// Freewheel: the pictures go to the test's own output folder; an app is at /a/<id>, reached from the sidebar.
const hd = (name: string) => test.info().outputPath(SITE_SHOTS ? `site-hd/${name}.png` : `site-shot-${name}.png`);
// The record panel is a side panel named by its row (an aside), its tabs a "Record" row of buttons.
const recordPanel = (page: import("@playwright/test").Page, name: string) => page.locator("aside#panel").and(page.getByRole("complementary", { name, exact: true }));
const contracts = async (page: import("@playwright/test").Page) => {
  await page.goto(host("fernwood-shots", "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
};

test("a contract's record with its tabs", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await contracts(page);
  await page.getByRole("cell", { name: "Lumen Retail", exact: true }).click();
  const panel = recordPanel(page, "Lumen Retail");
  await expect(panel.getByRole("navigation", { name: "Record" }).getByRole("button", { name: "Details" })).toBeVisible();
  await page.screenshot({ path: hd("record") });
});

test("the contracts table with a cell being changed", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await contracts(page);
  const row = page.getByRole("row", { name: /Lumen Retail/ });
  // A cell is the table's own cell, opening on a click (Bike 1: a button in the cell).
  await row.getByRole("cell", { name: "60 days" }).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("45");
  await page.mouse.move(0, 0);
  await page.screenshot({ path: hd("table") });
});

test("Maya's time-off request being filled in", async ({ page }) => {
  await signIn(page, "fernwood-shots", "maya@fernwood.dev");
  await page.getByRole("link", { name: /^Time off/ }).click();
  // Freewheel adds a row in the table (plan §9j F9: "a new row added in the table"): its required questions are asked
  // in the row, so there is no form with a note or "It goes to" to show.
  await page.getByRole("button", { name: "Request time off" }).first().click();
  const form = page.getByRole("row", { name: "New request" });
  await form.getByLabel("Type").selectOption({ label: "Vacation" });
  await form.getByLabel("From").fill("Dec 21, 2026");
  await form.getByLabel("To").fill("Dec 23, 2026");
  await page.screenshot({ path: hd("form") });
});

// 0.4: the board, ⌘K, a record's related rows and its Tutorial. Nothing is changed.
test("0.4: contracts as a board", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await contracts(page);
  await pickLayout(page, "Board");
  await expect(page.getByRole("region", { name: "Renewal due", exact: true })).toBeVisible();
  await page.screenshot({ path: hd("board") });
  // Back to the table, so the person's choice stays as it was.
  await pickLayout(page, "Table");
  await expect(page.getByText(/Count 12$/)).toBeVisible();
});

test("0.4: ⌘K", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await page.goto(host("fernwood-shots", "/home"));
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByLabel("Search Bike").fill("nor");
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.screenshot({ path: hd("command") });
});

test("0.4: a contract's renewals beside its record", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await contracts(page);
  await page.getByRole("cell", { name: "Northwind", exact: true }).click();
  const panel = recordPanel(page, "Northwind");
  await panel.getByRole("navigation", { name: "Record" }).getByRole("button", { name: /^Contacts/ }).click();
  await expect(panel.getByRole("link", { name: /^Dana Whitfield/ })).toBeVisible();
  await page.screenshot({ path: hd("related") });
});

// Deferred (plan §9j F18, decided Dec 7): tutorials (each app's How to use) aren't built in Freewheel.
test.skip("0.4: Spend's tutorial", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await page.goto(host("fernwood-shots", "/home"));
  await page.getByRole("complementary").getByRole("link", { name: /^Spend( \d+ waiting on you)?$/ }).click();
  await page.getByRole("link", { name: /^Expenses/ }).click();
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Spend · Help" }).getByRole("listitem").first()).toBeVisible();
  await page.screenshot({ path: hd("tutorial") });
});

// Why Bike (Nov 3): everyone sees their part, and every change is on record. Nothing is changed.
test("Maya's own Time off", async ({ page }) => {
  await signIn(page, "fernwood-shots", "maya@fernwood.dev");
  await page.getByRole("link", { name: /^Time off/ }).click();
  await expect(page.getByRole("button", { name: "Request time off" }).first()).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: hd("employee") });
});

test("the Audit log", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await page.goto(host("fernwood-shots", "/audit"));
  // One capability's changes, not the sign-ins this flow just made. Drawn on the server, App is a select.
  await page.getByRole("combobox", { name: "App" }).selectOption({ label: "Customer contracts" });
  await expect(page.getByRole("cell", { name: "Spend", exact: true })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "Customer contracts", exact: true }).first()).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: hd("audit") });
});

// 0.7: Accounts, on fernwood-books-shots (Fernwood's books in rupees, in Karnataka, for October 2026), and a record's
// lines on fernwood-shots. Nothing is changed.
const BOOKS = "fernwood-books-shots";

test("0.7: October's trial balance", async ({ page }) => {
  await signIn(page, BOOKS, "wade@fernwood.dev");
  await page.goto(host(BOOKS, "/accounts/statements/trial-balance?from=2026-10-01&to=2026-10-31"));
  await expect(page.getByText("Trade receivables").first()).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: hd("accounts") });
});

test("0.7: a tax invoice with CGST and SGST", async ({ page }) => {
  await signIn(page, BOOKS, "wade@fernwood.dev");
  await page.goto(host(BOOKS, "/accounts/sales"));
  await page.getByText("INV/26-27/0001").first().click();
  await expect(page.getByText(/CGST/).first()).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: hd("invoice") });
});

test("0.7: a draft bill from Spend waits in the Inbox", async ({ page }) => {
  await signIn(page, BOOKS, "wade@fernwood.dev");
  await page.goto(host(BOOKS, "/inbox"));
  await expect(page.getByText(/Bill from Apple/).first()).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: hd("drafts") });
});

// Dec 8 (the actual app’s screenshots everywhere on the site): every main page as it opens, for the site's
// pages and docs. Nothing is changed. Copied into the site's files as JPEGs (sips) when the pictures are renewed.
const PAGES: [string, string, string][] = [
  ["home", "fernwood-shots", "/home"],
  ["inbox", "fernwood-shots", "/inbox"],
  ["chats", "fernwood-shots", "/chats"],
  ["reports", "fernwood-shots", "/reports"],
  ["ontology-page", "fernwood-shots", "/ontology"],
  ["people", "fernwood-shots", "/people"],
  ["settings", "fernwood-shots", "/settings"],
  ["settings-ai", "fernwood-shots", "/settings/ai"],
  ["settings-mcp", "fernwood-shots", "/settings/mcp"],
  ["audit-all", "fernwood-shots", "/audit"],
  ["books-home", BOOKS, "/accounts"],
  ["profit-loss", BOOKS, "/accounts/statements/profit-and-loss?from=2026-10-01&to=2026-10-31"],
  ["balance-sheet", BOOKS, "/accounts/statements/balance-sheet?to=2026-10-31"],
  ["journals", BOOKS, "/accounts/journals"],
  ["sales", BOOKS, "/accounts/sales"],
  ["months", BOOKS, "/accounts/months"],
];
for (const [name, company, path] of PAGES)
  test(`site page: ${name}`, async ({ page }) => {
    await signIn(page, company, "wade@fernwood.dev");
    await page.goto(host(company, path));
    await page.waitForLoadState("networkidle");
    await page.mouse.move(0, 0);
    await page.screenshot({ path: hd(name) });
  });

test("site page: Maya's Home", async ({ page }) => {
  await signIn(page, "fernwood-shots", "maya@fernwood.dev");
  await page.goto(host("fernwood-shots", "/home"));
  await page.waitForLoadState("networkidle");
  await page.mouse.move(0, 0);
  await page.screenshot({ path: hd("employee-home") });
});

test("site page: Customize beside Customer contracts", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await openCustomize(page, "fernwood-shots", "Customer contracts");
  await page.waitForLoadState("networkidle");
  await page.mouse.move(0, 0);
  await page.screenshot({ path: hd("customize-chat") });
});

for (const [name, app] of [["spend", /^Spend/], ["hiring", /^Hiring/], ["timeoff-admin", /^Time off/], ["onboarding", /^Onboarding/]] as const)
  test(`site page: the ${name} app`, async ({ page }) => {
    await signIn(page, "fernwood-shots", "wade@fernwood.dev");
    await page.goto(host("fernwood-shots", "/home"));
    await page.getByRole("complementary").getByRole("link", { name: app }).first().click();
    await page.waitForLoadState("networkidle");
    await page.mouse.move(0, 0);
    await page.screenshot({ path: hd(name) });
  });
