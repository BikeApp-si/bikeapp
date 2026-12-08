// The toolbar's Options, layouts and view picker, as Bike 1's tests/e2e/helpers.ts has them, for the views and board
// flows. Freewheel's Options is one menu with its three parts (Layout, Group, Columns) in it at once, each choice a
// link, and the views are links in the picker's menu (F10).
import { expect, type Page } from "@playwright/test";

const menu = (page: Page) => page.getByRole("menu").filter({ visible: true });

// Opens Options, where Layout, Group and Columns all are.
export async function option(page: Page, _row: "Layout" | "Group" | "Columns") {
  await page.getByRole("button", { name: "Options" }).click();
  await expect(menu(page)).toBeVisible();
}

export async function pickLayout(page: Page, layout: "Table" | "Board") {
  await option(page, "Layout");
  await menu(page).getByRole("link", { name: layout, exact: true }).click();
  await expectLayout(page, layout);
}

// Freewheel: the layout shows itself (a board's step columns, or the table), rather than a "Layout Board" line in
// Options.
export async function expectLayout(page: Page, layout: "Table" | "Board") {
  if (layout === "Board") await expect(page.locator("[data-board]")).toBeVisible();
  else await expect(page.locator("#table table")).toBeVisible();
}

// A sheet's views sit behind one picker on the toolbar (T1).
export const views = (page: Page) => page.getByRole("button", { name: "Views" });
export async function pickView(page: Page, name: string | RegExp) {
  await views(page).click();
  await menu(page).getByRole("link", { name }).click();
  await expect(views(page)).toContainText(name);
}
// Deleting the open view, from the picker: Freewheel's × beside its name.
export async function deleteView(page: Page, name: string) {
  await views(page).click();
  const item = menu(page).getByRole("link", { name });
  await item.hover();
  await menu(page).getByRole("button", { name: `Delete the view ${name}` }).click();
}

// Freewheel's Filter menu: a question opens its choices, and Apply sets them (Bike 1's second Filter button).
export async function filterBy(page: Page, column: string, choice: string) {
  await page.getByRole("button", { name: "Filter" }).click();
  const menu = page.getByRole("menu").filter({ visible: true });
  await menu.getByText(column, { exact: true }).click();
  await menu.getByLabel(choice).check();
  await menu.getByRole("button", { name: "Apply" }).click();
}

// Freewheel: Save view… is in the views picker (F10), its name box is "Name of the view", and an admin's share box
// names the sheet ("Share with everyone who can see Tasks").
export async function saveView(page: Page, name: string, share = false) {
  await views(page).click();
  await page.getByRole("button", { name: "Save view…" }).click();
  await page.getByLabel("Name of the view").fill(name);
  if (share) await page.getByLabel(/^Share with everyone who/).check();
  await page.getByRole("button", { name: "Save view", exact: true }).click();
  // The saved view opens at its own address.
  await expect(page).toHaveURL(/[?&]view=/);
  await expect(views(page)).toContainText(name);
}
