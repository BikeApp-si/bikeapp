import { expect, test, type Page } from "@playwright/test";
import { db, host, signIn } from "./helpers.ts";
import { dataTab, openCustomize as open, say } from "./lib/customize.ts";

// A data move (0.5, M27) on fernwood-27: Customer contracts' typed Customer becomes a link to Customers. Customers has
// every customer but Quill Media, so the first try is refused with that contract listed; once Quill Media is added the
// same request previews 12 contracts linked, and Apply moves them all and keeps what was typed, read only.
// Screenshots in tmp/screens/m27-*.
const SUB = "fernwood-27";
const shot = (page: Page, name: string) => page.screenshot({ path: `tmp/screens/m27-${name}.png` });
const AI = { timeout: 90_000 };
// Bike 1's tests/moves.ts: what the admin types (recorded answers are keyed by these words).
const MOVES = { link: "Customer should be picked from Customers, not typed." };

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

const openCustomize = (page: Page) => open(page, SUB, "Customer contracts");

// Bike 1's helpers.suggestionsWritten: the chips for the app's new version are written.
async function suggestionsWritten(sub: string, app: string) {
  const sql = db();
  const S = `co_${sub.replace(/-/g, "_")}`;
  try {
    await expect
      .poll(
        async () =>
          (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${S}.customize_suggestions s join ${S}.apps a on a.id = s.app and a.version = s.version join ${S}.app_versions v on v.app = a.id and v.version = a.version where v.file->>'name' = $1`, [app]))[0]!.n,
        { timeout: 60_000 },
      )
      .toBe(1);
  } finally {
    await sql.end();
  }
}

test("a contract whose customer isn't in Customers stops the move, listed with why (m27-b)", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openCustomize(page);
  await say(page, MOVES.link);
  await expect(page.getByText("1 contract can’t be linked, so nothing can move yet.")).toBeVisible(AI);
  await expect(page.getByRole("row", { name: /Quill Media/ })).toContainText("No customer is called “Quill Media”.");
  await expect(page.getByText(/The other 11 contracts match\./)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Apply/ })).toHaveCount(0);
  await shot(page, "refused");
});

test("once Quill Media is added, every contract is linked on Apply, and what was typed is kept (m27-a, m27-d)", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customers" }).first().click();
  await page.getByRole("button", { name: "New customer" }).first().click();
  // A new row is added in the table, not a dialog (plan §9j F9, "a new row added in the table").
  const added = page.getByRole("row", { name: "New customer" });
  await added.getByRole("textbox", { name: "Name", exact: true }).fill("Quill Media");
  // Enter adds it (pressed again if it came before the row's script was ready).
  await expect(async () => {
    if (await added.count()) await added.getByRole("textbox", { name: "Name", exact: true }).press("Enter");
    await expect(page.getByRole("link", { name: /Quill Media/ })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });

  await openCustomize(page);
  await say(page, MOVES.link);
  const apply = page.getByRole("button", { name: "Apply and link 12 contracts" });
  await expect(apply).toBeVisible(AI);
  await expect(page.getByText(/All 12 contracts match one customer each by name/)).toBeVisible();
  await shot(page, "preview");
  await apply.click();
  await expect(page.getByText(/Done\. Customer contracts is at version \d+\./)).toBeVisible(AI);
  await suggestionsWritten(SUB, "Customer contracts");

  await dataTab(page).click();
  const northwind = page.getByRole("row", { name: /Northwind/ }).first();
  await expect(page.getByRole("columnheader", { name: "Customer, as typed" })).toBeVisible();
  await expect(northwind.getByRole("cell").first()).toBeVisible();
  await shot(page, "table");

  // The typed value can't be changed; the link can be opened.
  // The title cell, beside its link, opens the record (the link itself goes to the customer).
  // Freewheel: the title is a link that opens the record in its side panel (an aside named for the row, not a dialog).
  await northwind.getByRole("link", { name: "Northwind", exact: true }).click();
  const record = page.locator("aside#panel").and(page.getByRole("complementary", { name: "Northwind", exact: true }));
  await expect(record.getByText("Customer, as typed")).toBeVisible();

  await page.goto(host(SUB, "/audit"));
  await expect(page.getByText(/Customer, as typed → Customer, linked to Customers · 12 linked/).first()).toBeVisible();
});

test("Maya has no Customize, so she can't move data", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  // Freewheel's Customize is a link in the app's top bar (Bike 1's tab).
  await expect(page.getByRole("link", { name: "Customize" })).toHaveCount(0);
});
