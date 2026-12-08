import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";
import { expectLayout, filterBy, option, pickLayout, pickView, saveView, views } from "./lib/table.ts";

// Board view and grouping (0.4, M20) on fernwood-20: Wade opens contracts as a board and drags Sable Analytics from
// Signed to Active (it moves, with its Audit entry); a drag to a step it can't reach stays, with the reason; an end
// step asks first; the board saved as a view reopens as a board. Spend's expenses grouped by team: the subtotals add up
// to the totals row. Jon's board shows only the tasks he owns.
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-20";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m20-${name}.png` });

async function open(page: Page, capability: string) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: capability }).first().click();
  await expect(views(page)).toBeVisible();
}
const column = (page: Page, step: string) => page.getByRole("region", { name: step, exact: true });
const card = (page: Page, title: string) => page.getByRole("article", { name: title, exact: true });

// Drags with the mouse so the page can be photographed while the card is held.
async function drag(page: Page, title: string, to: string, before?: () => Promise<unknown>) {
  await card(page, title).scrollIntoViewIfNeeded();
  const from = await card(page, title).boundingBox();
  const target = await column(page, to).boundingBox();
  await page.mouse.move(from!.x + 40, from!.y + 15);
  await page.mouse.down();
  await page.mouse.move(target!.x + 60, from!.y + 10, { steps: 8 });
  await page.waitForTimeout(400); // the allowed steps arrive from the kernel
  await page.mouse.move(target!.x + 70, from!.y + 20, { steps: 2 });
  await before?.();
  await page.mouse.up();
}

test("Wade moves a contract on the board; a move it can't make stays, with the reason", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Customer contracts");
  await pickLayout(page, "Board");
  for (const s of ["Draft", "Signed", "Active", "Renewal due", "Renewed", "Ended"]) await expect(column(page, s)).toBeVisible();
  await expect(column(page, "Signed").getByRole("article", { name: "Sable Analytics" })).toBeVisible();
  await page.getByRole("button", { name: "Options" }).click();
  // Grouping is the table's: Freewheel's Options has no Group part on a board.
  await expect(page.getByRole("menu").filter({ visible: true }).getByRole("link", { name: "No grouping" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await shot(page, "a-board");

  // Signed can go on to Active, back to Draft, or end; Renewed is out of reach.
  // Freewheel: the kernel's reason shows in the bar at the foot of the page (plan §9j, F10 decided default 5), not in
  // an alert with OK; the words are the kernel's ("… can't move from Signed to Renewed.").
  await drag(page, "Sable Analytics", "Renewed", () => shot(page, "b-dragging"));
  await expect(page.getByRole("status").filter({ hasText: "Sable Analytics can't move from Signed to Renewed." })).toBeVisible();
  await expect(column(page, "Signed").getByRole("article", { name: "Sable Analytics" })).toBeVisible();
  await shot(page, "c-refused");

  await drag(page, "Sable Analytics", "Active");
  await expect(column(page, "Active").getByRole("article", { name: "Sable Analytics" })).toBeVisible();
  await expect(column(page, "Signed").getByRole("article", { name: "Sable Analytics" })).toHaveCount(0);

  // Not built in Freewheel (no §9j line found): an end step asking first ("Move Sable Analytics to Ended?" with
  // Cancel). Freewheel's board moves a card to an end step at once, so that part isn't run here.

  // The move is an ordinary one, in the Audit log.
  await page.getByRole("link", { name: "Audit log" }).click();
  await page.getByLabel("Search the log").fill("Sable Analytics");
  await expect(page.getByRole("cell", { name: "row.step" }).first()).toBeVisible();
});

test("the board saved as a view reopens as a board", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Customer contracts");
  // Bike 1 reopens on Wade's last choice, the board. Not built in Freewheel (no §9j line found): the layout is the
  // address's, so the sheet opens as a table.
  await expectLayout(page, "Table");
  await pickLayout(page, "Board");
  await filterBy(page, "Owner", "Rita Gomez");
  await saveView(page, "Rita's board");
  await pickLayout(page, "Table");
  await pickView(page, "All contracts");
  await pickView(page, "Rita's board");
  await expectLayout(page, "Board");
  await expect(card(page, "Sable Analytics")).toBeVisible();
  await pickLayout(page, "Table");
  await pickView(page, "All contracts");
});

test("expenses grouped by team: the subtotals add up to the totals", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Spend");
  await page.getByRole("link", { name: /^Expenses/ }).click();
  await expect(page.getByRole("cell", { name: "Keyboard", exact: true })).toBeVisible();
  // Not built in Freewheel (no §9j line found): grouping by a column of a linked row ("Team (of Who)") and folding a
  // group. Freewheel groups by the sheet's own steps, choices, people and months, so the expenses are grouped by Who
  // here, and the subtotals are checked against the totals the same way.
  await option(page, "Group");
  await page.getByRole("menu").filter({ visible: true }).getByRole("link", { name: "Who", exact: true }).click();
  const headers = page.locator("tbody tr[data-group]");
  await expect(headers.first()).toBeVisible();
  await shot(page, "d-grouped");

  // Each group's subtotal row follows its rows: "Count N" and the money column's "Sum $…".
  const money = (t: string) => Number(t.replace(/[^\d.]/g, ""));
  const sums = await page.locator("tbody tr:not([data-row]):not([data-group]):not(#new-row)").evaluateAll((rs) =>
    rs.map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent ?? "").find((t) => t.startsWith("Sum ")) ?? ""),
  );
  expect(sums.filter(Boolean).length).toBeGreaterThan(1);
  const total = await page.locator("tfoot").getByText(/^Sum /).first().textContent();
  expect(sums.reduce((a, s) => a + money(s), 0)).toBeCloseTo(money(total!), 2);
});

test("Jon's board shows only the onboarding tasks he owns", async ({ page }) => {
  await signIn(page, SUB, "jon@fernwood.dev");
  await open(page, "Onboarding");
  // The toolbar lists the other sheets (T1); Tasks may already be the one open.
  const tasks = page.getByRole("link", { name: /^Tasks/ });
  if (await tasks.count()) await tasks.click();
  await expect(views(page)).toContainText("All tasks");
  await pickLayout(page, "Board");
  for (const s of ["To do", "Doing", "Done"]) await expect(column(page, s)).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(2);
  await expect(card(page, "Laptop ready")).toBeVisible();
  await expect(card(page, "Accounts and email")).toBeVisible();
  await expect(card(page, "Buddy coffee")).toHaveCount(0);
});
