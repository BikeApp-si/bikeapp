import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";
import { deleteView, filterBy, option, pickView, saveView, views } from "./lib/table.ts";

// Saved views, columns and search (0.4, M19) on fernwood-19: Wade saves a view of contracts and shares one of
// Onboarding's tasks; Jon, who owns two tasks, opens the shared view and sees only his; Wade's columns stick after a
// reload and Krishna's table isn't touched; `/` finds a row; Maya can't share a view.
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-19";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m19-${name}.png` });

// Freewheel: sort is on the column headers, with no Sort word in the toolbar (plan §9j, F10 decided default 3).
async function sortBy(page: Page, column: string) {
  await page.getByRole("columnheader", { name: column }).getByRole("link").click();
  await expect(page.getByRole("columnheader", { name: column })).toHaveAttribute("aria-sort", "ascending");
}

async function open(page: Page, capability: string) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: capability }).first().click();
  await expect(views(page)).toBeVisible();
}

test("Wade saves a view of contracts, and it opens from its tab and the address", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Customer contracts");
  await expect(views(page)).toContainText("All contracts");
  // Bike 1 counted 4 on its pinned Oct 27; Freewheel runs on the real today (the clock, [~] in the catalogue), when
  // the date rules may have moved more contracts to Renewal due, so the count is the table's own.
  const due = await page.locator("tbody tr[data-row]").filter({ has: page.getByRole("button", { name: /^Move .* on$/ }).filter({ hasText: /^\s*Renewal due\s*$/ }) }).count();
  expect(due).toBeGreaterThan(0);
  await filterBy(page, "Status", "Renewal due");
  await expect(page.getByText(new RegExp(`showing ${due}$`))).toBeVisible();
  await saveView(page, "Renewing soon");
  await expect(views(page)).toContainText("Renewing soon");
  // Freewheel has no "Save as view" button that comes and goes; the saved view is the one open, and in the address.
  await expect(page).toHaveURL(/[?&]view=/);
  await shot(page, "a-view-tabs");
  await pickView(page, "All contracts");
  await expect(page.getByText(/Count 12$/)).toBeVisible();
  await pickView(page, "Renewing soon");
  await expect(page.getByText(new RegExp(`showing ${due}$`))).toBeVisible();
  // The view is in the address before reloading (see the race test below).
  await expect(page).toHaveURL(/[?&]view=/);
  await page.reload();
  await expect(views(page)).toContainText("Renewing soon");
  await expect(page.getByText(new RegExp(`showing ${due}$`))).toBeVisible();

  // Deleting it; the rows stay. Freewheel: the view's × deletes it without asking first (F10's picker; no §9j line).
  await deleteView(page, "Renewing soon");
  await expect(page).not.toHaveURL(/[?&]view=/);
  await views(page).click();
  await expect(page.getByRole("menu").filter({ visible: true }).getByRole("link", { name: "Renewing soon" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Count 12$/)).toBeVisible();
});

test("Wade arranges the columns; they stick after a reload, and only for him", async ({ page, browser }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Customer contracts");
  await option(page, "Columns");
  // Each change saves at once (decided Dec 9): the table redraws under the open menu, with no Save button.
  const columnsSaved = () => page.waitForResponse((r) => r.url().includes("/columns?") && r.request().method() === "POST");
  let done = columnsSaved();
  await page.getByRole("checkbox", { name: "Notice" }).uncheck();
  await done;
  await expect(page.getByRole("columnheader", { name: "Notice" })).toHaveCount(0);
  for (let i = 0; i < 2; i++) {
    done = columnsSaved();
    await page.getByRole("button", { name: "Move Owner up" }).click();
    await done;
  }
  done = columnsSaved();
  await page.getByRole("checkbox", { name: "Freeze the first column" }).check();
  await done;
  await expect(page.getByRole("button", { name: "Save columns" })).toHaveCount(0);
  await shot(page, "b-columns-menu");
  await expect.poll(async () => { const h = await page.getByRole("columnheader").allTextContents(); return h.indexOf("Owner") < h.indexOf("Renews on"); }).toBe(true);
  await page.keyboard.press("Escape");
  const header = page.getByRole("columnheader", { name: "Customer" });
  const edge = header.getByRole("separator");
  await header.hover();
  const box = (await edge.boundingBox())!;
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 120, box.y + box.height / 2, { steps: 6 });
  await shot(page, "c-resize");
  const saved = page.waitForResponse((r) => r.request().method() === "POST");
  await page.mouse.up();
  await saved;
  await page.reload();
  await expect(page.getByRole("columnheader", { name: "Notice" })).toHaveCount(0);
  const heads = await page.getByRole("columnheader").allTextContents();
  expect(heads.indexOf("Owner")).toBeLessThan(heads.indexOf("Renews on"));
  expect((await page.getByRole("columnheader", { name: "Customer" }).boundingBox())!.width).toBeGreaterThan(200);
  // Frozen: the name stays put while the table scrolls sideways.
  expect(await header.evaluate((th) => getComputedStyle(th).position)).toBe("sticky");
  expect(await page.getByRole("cell", { name: "Northwind", exact: true }).evaluate((td) => getComputedStyle(td).left)).toBe("40px");

  const krishna = await browser.newPage();
  await signIn(krishna, SUB, "krishna@fernwood.dev");
  await open(krishna, "Customer contracts");
  await expect(krishna.getByRole("columnheader", { name: "Notice" })).toBeVisible();
  await krishna.close();
});

test("`/` searches the sheet", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Customer contracts");
  await page.mouse.click(900, 860);
  await page.keyboard.press("/");
  // Freewheel names the box for its sheet ("Search Contracts").
  await expect(page.getByRole("searchbox", { name: "Search Contracts" })).toBeFocused();
  await page.keyboard.type("north");
  await expect(page.getByText(/showing 1$/)).toBeVisible();
  await expect(page.getByRole("cell", { name: "Northwind", exact: true })).toBeVisible();
  await shot(page, "d-search");
  await page.keyboard.type(" nobody");
  await expect(page.getByText(/showing 0$/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Count 12$/)).toBeVisible();
});

test("a shared view shows each person only their rows", async ({ page, browser }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Onboarding");
  await page.getByRole("link", { name: /^Tasks/ }).click();
  await expect(views(page)).toContainText("All tasks");
  await sortBy(page, "Due");
  await saveView(page, "By due date", true);
  await expect(views(page)).toContainText("By due date");

  const jon = await browser.newPage();
  await signIn(jon, SUB, "jon@fernwood.dev");
  await jon.goto(host(SUB, "/home"));
  await jon.getByRole("link", { name: "Onboarding" }).first().click();
  await pickView(jon, /By due date/);
  // Exact: Freewheel's status cell is named for its row too ("Move Laptop ready on").
  await expect(jon.getByRole("cell", { name: "Laptop ready", exact: true })).toBeVisible();
  await expect(jon.getByRole("cell", { name: "Accounts and email", exact: true })).toBeVisible();
  await expect(jon.getByRole("cell", { name: "Buddy coffee", exact: true })).toHaveCount(0);
  // Jon can't change or share it. Freewheel: a view's own action is its × (delete); Jon's picker has none for it.
  await views(jon).click();
  await expect(jon.getByRole("button", { name: "Delete the view By due date" })).toHaveCount(0);
  await jon.close();
});

test("Maya can't share a view", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await open(page, "Onboarding");
  await page.getByRole("link", { name: /^Tasks/ }).click();
  await expect(views(page)).toContainText("All tasks");
  await sortBy(page, "Due");
  await views(page).click();
  await page.getByRole("button", { name: "Save view…" }).click();
  await expect(page.getByLabel("Name of the view")).toBeVisible();
  await expect(page.getByLabel(/^Share with everyone who/)).toHaveCount(0);
});

// Found on GitHub (Nov 3): back to a view while the address was still on its way to "All contracts", the view was
// compared with the old address, matched it, and was never asked for; the late address then dropped it. Held back
// here on purpose, so it shows on any machine.
test("a view picked while the address is still changing still reaches the address", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Customer contracts");
  await filterBy(page, "Status", "Active");
  await saveView(page, "Active now");
  await expect(page).toHaveURL(/[?&]view=/);
  // The page fetch for an address without a view takes a while; everything else is as fast as ever. Freewheel: the
  // picker's views are links to whole pages (/a/contracts?…), so the slow fetch is that page's.
  await page.route(/\/a\/contracts\?(?!.*view=)/, async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await pickView(page, "All contracts");
  await pickView(page, "Active now");
  await expect(views(page)).toContainText("Active now");
  await page.waitForTimeout(3000);
  await expect(page).toHaveURL(/[?&]view=/);
  await page.unroute(/\/a\/contracts\?(?!.*view=)/);
  await deleteView(page, "Active now");
});
