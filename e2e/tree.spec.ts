import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";
import { customizeTab, message } from "./lib/customize.ts";
import { suggestionsWritten } from "./lib/sheets.ts";

// Bike 1's tests/trees.ts: the message typed.
const TREES = { customize: "Add cost centres. They sit under each other, each expense goes to one, and each shows what was spent, including the ones under it." };

// Trees (0.5, M28). On fernwood-28, Customize adds cost centres to Spend from the admin's words (m28-d), and a
// cost centre four levels down gets an expense that shows in every total above it. On fernwood-28t: Spend's cost centres sit under each other (m28-a), each with Spent and Total
// spent, which includes the ones under it. A fold hides a branch; a loop and deleting a cost centre with others
// under it are refused with a plain reason (m28-b); an expense on a cost centre far down shows in every total above it.

const SUB = "fernwood-28t";
// Long enough for a live answer while recording (E2E_RECORD=1); replayed, it takes a second.
const AI = { timeout: 90_000 };
const shot = (page: Page, name: string) => page.screenshot({ path: `tmp/screens/m28-${name}.png` });

async function openCentres(page: Page) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Spend" }).first().click();
  await page.getByRole("link", { name: /^Cost centres/ }).click();
  await expect(page.getByRole("table", { name: "Cost centres" })).toBeVisible();
}

// A row by its title; the cells of a column by its header.
const rowIn = (page: Page, table: string, name: string) =>
  page.getByRole("table", { name: table }).locator("tbody tr[data-row]").filter({ has: page.locator("td:nth-child(2)", { hasText: new RegExp(`^${name}$`) }) });
const row = (page: Page, name: string) => rowIn(page, "Cost centres", name);
async function cell(page: Page, table: string, name: string, column: string) {
  await expect(rowIn(page, table, name)).toBeVisible();
  const heads = await page.getByRole("table", { name: table }).locator("thead th").allInnerTexts();
  return rowIn(page, table, name).locator("td").nth(heads.findIndex((h) => h.trim() === column));
}
const total = (page: Page, name: string) => row(page, name).locator("td").nth(5);
// Picks a link cell's row. Freewheel: a cell is the table's own cell, opened by a click, and a link's editor is a list
// named by the column (no picker button, no option chips).
async function edit(page: Page, at: Awaited<ReturnType<typeof cell>>, column: string, pick: string) {
  await at.click();
  // The editor comes from the server; picked from once it has focus.
  const list = at.getByRole("combobox", { name: column, exact: true });
  await expect(list).toBeFocused();
  await list.selectOption({ label: pick });
}
// Freewheel: a row's box is "Pick <its title>", not "Select".
const pickBox = (page: Page, name: string) => row(page, name).getByRole("checkbox", { name: `Pick ${name}` });

// The Data tab draws the cost centres in tree order, set in by level, with their totals and a fold on each row with
// rows under it (G5).
test("cost centres read as a tree with their totals, and a fold hides a branch (m28-a)", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openCentres(page);
  const table = page.getByRole("table", { name: "Cost centres" });
  const names = await table.locator("tbody tr[data-row] td:nth-child(2)").allInnerTexts();
  expect(names.map((n) => n.trim())).toEqual(["Fernwood Labs", "Engineering", "Platform", "Cloud hosting", "Web", "Growth", "Operations", "Office"]);
  await expect(total(page, "Fernwood Labs")).toHaveText("$3,015");
  await expect(total(page, "Engineering")).toHaveText("$2,276");
  await expect(total(page, "Platform")).toHaveText("$1,550");
  // The footer adds up Spent; Total spent would count each cost centre once for every one above it.
  await expect(table.getByText("Sum $3,015")).toHaveCount(1);
  await shot(page, "built-a-table");

  await row(page, "Operations").getByRole("button", { name: "Hide the rows under it" }).click();
  // Freewheel: a folded row is hidden on the page, not taken out of it.
  await expect(row(page, "Office")).toBeHidden();
  await expect(total(page, "Operations")).toHaveText("$278");
  await row(page, "Operations").getByRole("button", { name: "Show the rows under it" }).click();
  await expect(row(page, "Office")).toBeVisible();

  // Sorted, the table is flat. Freewheel: sorted by the name's header.
  await table.getByRole("columnheader").nth(1).getByRole("link").click();
  await expect(page).toHaveURL(/sort=/);
  await expect(row(page, "Cloud hosting").getByRole("button", { name: /rows under it/ })).toHaveCount(0);
});

test("a loop and deleting a cost centre with others under it are refused with a plain reason (m28-b)", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openCentres(page);
  const eng = row(page, "Engineering");
  await edit(page, await cell(page, "Cost centres", "Engineering", "Under"), "Under", "Platform");
  await expect(eng.getByRole("alert")).toHaveText("Platform sits under Engineering, so Engineering can't go under it.");
  await shot(page, "built-b-refused");
  await page.keyboard.press("Escape");
  // Freewheel: a link's value reads as text in the table, not a chip.
  await expect(await cell(page, "Cost centres", "Engineering", "Under")).toHaveText("Fernwood Labs");

  await pickBox(page, "Operations").check();
  await page.getByRole("button", { name: "Delete" }).click();
  // Freewheel: the refusal shows in the delete dialog, whose Delete can't be pressed.
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("1 cost centre sits under Operations. Move it first.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Delete 1 cost centre" })).toBeDisabled();
});

test("an expense moved onto a cost centre four levels down shows in every total above it", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Spend" }).first().click();
  await page.getByRole("link", { name: /^Expenses/ }).click();
  await edit(page, await cell(page, "Expenses", "Keyboard", "Cost centre"), "Cost centre", "Cloud hosting");
  await expect(await cell(page, "Expenses", "Keyboard", "Cost centre")).toHaveText("Cloud hosting");
  await openCentres(page);
  await expect(total(page, "Cloud hosting")).toHaveText("$1,690");
  await expect(total(page, "Platform")).toHaveText("$1,690");
  await expect(total(page, "Engineering")).toHaveText("$2,416");
  await expect(total(page, "Fernwood Labs")).toHaveText("$3,155");
});

test.describe("from Customize, on fernwood-28", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });
  const NEW = "fernwood-28";

  test("Wade adds cost centres to Spend, sees them in the text, and applies them (m28-d)", async ({ page }) => {
    await signIn(page, NEW, "wade@fernwood.dev");
    await page.goto(host(NEW, "/home"));
    await page.getByRole("link", { name: "Spend" }).first().click();
    await customizeTab(page).click();
    await message(page).fill(TREES.customize);
    await page.getByRole("button", { name: "Send" }).click();
    const apply = page.getByRole("button", { name: /^Apply/ });
    await expect(apply).toBeVisible(AI);
    await page.getByRole("radio", { name: "Text" }).click();
    // Freewheel: the sentence is in the text twice (the sheet's own line and the preview's change).
    // A hidden copy of each sentence comes first on the page, so look for the visible one.
    await expect(page.getByText(/sit under each other, up to 8 levels deep; one with .* under it can't be deleted\./).filter({ visible: true }).first()).toBeVisible();
    await expect(page.getByText(/includes? the .* under it\./).filter({ visible: true }).first()).toBeVisible();
    await shot(page, "built-d-customize");
    await apply.click();
    await expect(page.getByText(/Done\. Spend is at version \d+\./)).toBeVisible(AI);
    await suggestionsWritten(NEW, "Spend");
  });

  test("four levels of cost centres, and an expense at the bottom shows in every total above it", async ({ page }) => {
    await signIn(page, NEW, "wade@fernwood.dev");
    await page.goto(host(NEW, "/home"));
    await page.getByRole("link", { name: "Spend" }).first().click();
    const tab = page.getByRole("link", { name: /^Cost centres/ });
    await tab.click();
    const table = page.getByRole("table", { name: "Cost centres" });
    await expect(table.locator("thead th").nth(1)).toBeVisible();
    const heads = (await table.locator("thead th").allInnerTexts()).map((h) => h.trim());
    // The question naming the row above, whatever the plan called it: the link column that isn't the title.
    const parentName = heads.find((h, i) => i > 1 && /under|parent/i.test(h))!;
    const totalName = heads.find((h) => /total/i.test(h)) ?? heads.filter(Boolean).at(-1)!;
    // Added with their name (the form asks only that), then each put under the one above in the table.
    const chain = ["Fernwood Labs", "Engineering", "Platform", "Cloud hosting"];
    // Freewheel: a new row is added in the table, its name asked in the row and Enter adding it (plan §9j F9,
    // decided default 5).
    for (const name of chain) {
      await page.getByRole("button", { name: /^(Add|New) a? ?cost centre/i }).first().click();
      const form = page.getByRole("row", { name: /^New cost centre/i });
      // Its first question has focus once the row is drawn.
      await expect(form.getByLabel(heads[1]!, { exact: true })).toBeFocused();
      await form.getByLabel(heads[1]!, { exact: true }).fill(name);
      await form.getByLabel(heads[1]!, { exact: true }).press("Enter");
      await expect(rowIn(page, "Cost centres", name)).toBeVisible();
    }
    for (const [i, name] of chain.entries()) {
      if (!i) continue;
      await edit(page, await cell(page, "Cost centres", name, parentName), parentName, chain[i - 1]!);
      await expect(await cell(page, "Cost centres", name, parentName)).toHaveText(chain[i - 1]!);
    }
    // In tree order, each under the one above.
    expect((await table.locator("tbody tr[data-row] td:nth-child(2)").allInnerTexts()).map((n) => n.trim())).toEqual(chain);

    // A paid expense: what was spent counts the expenses that were paid.
    await page.getByRole("link", { name: /^Expenses/ }).click();
    await edit(page, await cell(page, "Expenses", "Keyboard", "Cost centre"), "Cost centre", "Cloud hosting");
    await expect(await cell(page, "Expenses", "Keyboard", "Cost centre")).toHaveText("Cloud hosting");

    await tab.click();
    for (const name of ["Fernwood Labs", "Engineering", "Platform", "Cloud hosting"]) await expect(await cell(page, "Cost centres", name, totalName)).toHaveText("$140");
    await shot(page, "built-e-four-levels");
  });
});

// G1: a cost centre is a pick from a list. Deleting one keeps its expenses, with Cost centre left empty, and says so
// before Delete (§6, Nov 7: "Deleting a cost centre deletes its expenses").
test("deleting a cost centre keeps its expenses, with Cost centre left empty", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openCentres(page);
  await pickBox(page, "Office").check();
  await page.getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("1 expense stays, with Cost centre left empty.")).toBeVisible();
  await shot(page, "g1-delete-preview");
  await dialog.getByRole("button", { name: "Delete 1 cost centre" }).click();
  await expect(row(page, "Office")).toHaveCount(0);

  await page.getByRole("link", { name: /^Expenses/ }).click();
  const plants = rowIn(page, "Expenses", "Office plants");
  await expect(plants).toBeVisible();
  await expect(await cell(page, "Expenses", "Office plants", "Cost centre")).not.toContainText("Office");
});
