import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// Working in the table (0.3, M18) on fernwood-15: cells changed in place with the same checks and Audit entries as
// the panel, an Undo bar, a new row added in the table, file and linked-row chips with a preview card, and the
// same in Maya's own lists; Priya's cells don't open.

// Bike 1 shares fernwood-15 with three other flows; this copy is the table flows' own (e2e/seeds/table.ts).
const SUB = "fernwood-15t";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m18-${name}.png` });

async function openContracts(page: Page, sheet?: string) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await expect(page.getByRole("button", { name: "New contract" }).first()).toBeVisible();
  if (sheet) await page.getByRole("link", { name: new RegExp(`^${sheet}`) }).click();
}

test("Wade changes contracts from the table, with checks, Undo and the Audit log", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  await shot(page, "e-rich-cells");
  const row = page.getByRole("row", { name: /Lumen Retail/ });

  // A refused value keeps the editor open with its reason; Esc puts it back. The row's panel doesn't open.
  // Freewheel: a cell is the table's own cell (it opens on a click or Enter), not a button; the value is checked when
  // Enter saves it, so the refusal shows then.
  await row.getByRole("cell", { name: "$24,000" }).click();
  // The editor comes from the server; typed into once it has focus.
  await expect(row.getByRole("textbox", { name: "Value a year" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("lots");
  await page.keyboard.press("Enter");
  await expect(row.getByRole("alert")).toHaveText("Value a year must be an amount, like 41,000.");
  await shot(page, "c-refused");
  await page.keyboard.press("Escape");
  await expect(row.getByText("$24,000")).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Lumen Retail" })).toHaveCount(0);

  // A date changed in place, then undone.
  await row.getByRole("cell", { name: "60 days" }).click();
  await expect(row.getByRole("textbox", { name: "Notice" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("45");
  await shot(page, "a-editing");
  await page.keyboard.press("Enter");
  await expect(row.getByText("45 days")).toBeVisible();
  const bar = page.getByRole("status").filter({ hasText: "Changed Notice on Lumen Retail" });
  await expect(bar).toBeVisible();
  await shot(page, "b-undo");
  await bar.getByRole("button", { name: "Undo" }).click();
  await expect(row.getByText("60 days")).toBeVisible();

  await page.getByRole("link", { name: "Audit log" }).click();
  await page.getByLabel("Search the log").fill("Lumen Retail");
  // Freewheel: Undo is a change set of its own, shown on the entry it reverses ("Undone"), not as a second
  // "Notice 45 → 60" line (the Audit log is a view of the change sets, plan §9j F12).
  const changed = page.getByRole("row").filter({ hasText: /Contracts\/Lumen Retail · Notice 60 → 45/ });
  await expect(changed).toBeVisible();
  await expect(changed).toContainText("Undone");
});

test("Wade adds a contract as a row of the table, then undoes it", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  await page.getByRole("button", { name: "New contract" }).last().click();
  const draft = page.getByRole("row", { name: "New contract" });
  await expect(draft.getByLabel("Customer")).toBeFocused();
  await page.keyboard.type("Meridian");
  await page.keyboard.press("Tab");
  await page.keyboard.type("9000");
  await shot(page, "f-new-row");
  await page.keyboard.press("Enter");
  const added = page.getByRole("row", { name: /Meridian.*\$9,000/ });
  await expect(added).toBeVisible();
  // Freewheel: the step's pill is a menu button named for the row ("Move Meridian on"); it reads Draft.
  await expect(added.getByRole("button", { name: "Move Meridian on" })).toHaveText("Draft");
  const bar = page.getByRole("status").filter({ hasText: "Added Meridian" });
  await bar.getByRole("button", { name: "Undo" }).click();
  await expect(added).toHaveCount(0);
});

// #5: in the table a choice is a dropdown, as Status is; its pills are only in the form and the record.
test("Wade changes a time-off request's type from the Time off table, with a dropdown (#5)", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: /^Time off/ }).first().click();
  const row = page.getByRole("row", { name: /Maya Chen.*Vacation/ }).first();
  await row.getByRole("cell", { name: "Vacation" }).click();
  // The list opens at once, and no pills are drawn in the row. Freewheel: the dropdown is the browser's own list (a
  // select), picked from as one.
  const type = page.getByRole("combobox", { name: "Type" });
  await expect(type).toBeFocused();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await type.selectOption({ label: "Personal" });
  await expect(page.getByRole("status").filter({ hasText: "Changed Type on Maya Chen" })).toBeVisible();
});

// Freewheel: the name is a link where the cell can't be changed; Wade can change this one, so a click opens its
// editor, and the card's Open goes to the contract (G5).
test("a Renewal's contract shows its card on hover", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page, "Renewals");
  await expect(page.getByRole("columnheader", { name: "New value a year" })).toBeVisible();
  const card = page.getByRole("link", { name: "Open" });
  // Hovered again if the sheet was still swapping in the first time.
  await expect(async () => {
    await page.mouse.move(0, 0);
    await page.getByRole("table").getByText("Northwind", { exact: true }).first().hover();
    await expect(card).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(card.locator("xpath=..").getByText("Value a year")).toBeVisible();
  await shot(page, "d-preview");
});

test("Maya changes her own expense from her list; her requests and Priya's cells don't open", async ({ page, browser }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.getByRole("link", { name: /^Spend/ }).click();
  // Freewheel: Spend opens on its first sheet (Purchases), not Bike 1's role view of her own lists; her expenses are
  // the Expenses sheet (role views not built, plan §9j F18 item 9).
  await page.getByRole("link", { name: /^Expenses/ }).click();
  const taxi = page.getByRole("row", { name: /Taxi to SFO/ });
  await taxi.getByRole("cell", { name: /^\$/ }).click();
  await expect(taxi.getByRole("textbox")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("52");
  await page.keyboard.press("Enter");
  await expect(taxi.getByText("$52")).toBeVisible();

  // She may see and add time off, not change it: her requests' cells don't open.
  await page.getByRole("link", { name: /^Time off/ }).click();
  // Freewheel: a cell that doesn't open isn't focusable to edit, and a click on it opens no list.
  // Freewheel shows a request's first and last day in their own columns ("Dec 28, 2026"), not as one range.
  // Its type is Vacation, or Personal once the flow above changed it (Freewheel lists this request first).
  const hers = page.locator("tbody tr").filter({ hasText: "Dec 28, 2026" });
  await hers.getByRole("cell", { name: /^(Vacation|Personal)$/ }).click();
  await expect(page.getByRole("combobox", { name: "Type" })).toHaveCount(0);

  const priya = await browser.newPage();
  await signIn(priya, SUB, "priya@fernwood.dev");
  await priya.getByRole("link", { name: /^Time off/ }).click();
  await expect(priya.getByRole("row", { name: /Maya Chen/ }).first()).toBeVisible();
  await priya.getByRole("row", { name: /Maya Chen/ }).first().getByRole("cell", { name: /^(Vacation|Personal)$/ }).click();
  await expect(priya.getByRole("combobox", { name: "Type" })).toHaveCount(0);
  await priya.close();
});
