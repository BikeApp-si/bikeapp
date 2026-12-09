import { expect, test, type Page } from "@playwright/test";
import { tmpdir } from "node:os";
import { host, signIn } from "./helpers.ts";

// The record (0.4, M22) on fernwood-22: Wade opens Northwind and finds its renewals and contacts in their own tabs,
// adds a renewal already linked and comes back to it, writes a note and moves it, and History shows both; Rita reads
// the History of a contract she owns; Maya can't reach Northwind at all.
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-22";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m22-${name}.png` });
let northwindAt = "";

// Freewheel: the record panel is a side panel (an aside named by the row), not a dialog; its sections are a row of
// buttons ("Record"), and a related sheet's button reads its name and count ("Renewals 4").
const recordPanel = (page: Page, name: string) => page.locator("aside#panel").and(page.getByRole("complementary", { name, exact: true }));
const tabsOf = (panel: ReturnType<typeof recordPanel>) => panel.getByRole("navigation", { name: "Record" });

async function openNorthwind(page: Page) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await page.getByRole("cell", { name: "Northwind", exact: true }).getByRole("link").click();
  const panel = recordPanel(page, "Northwind");
  await expect(panel).toBeVisible();
  return panel;
}

test("Wade finds Northwind's renewals and contacts, and adds a renewal already linked", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  let panel = await openNorthwind(page);
  northwindAt = new URL(page.url()).pathname + new URL(page.url()).search;
  const tabs = tabsOf(panel);
  await expect(tabs.getByRole("button")).toHaveText(["Details", /^Renewals ?\d+$/, /^Contacts ?2$/, "History"]);
  const renewals = Number((await tabs.getByRole("button", { name: /^Renewals/ }).textContent())!.replace(/\D/g, ""));

  await tabs.getByRole("button", { name: /^Renewals/ }).click();
  await expect(panel.getByRole("table", { name: "Renewals" }).getByRole("link", { name: /^Northwind/ })).toHaveCount(renewals);
  await shot(page, "a-renewals");

  await tabs.getByRole("button", { name: /^Contacts/ }).click();
  const contacts = panel.getByRole("table", { name: "Contacts" });
  await expect(contacts.getByRole("link", { name: /^Dana Whitfield/ })).toBeVisible();
  await expect(contacts.getByRole("link", { name: /^Accounts payable/ })).toBeVisible();
  await shot(page, "b-contacts");

  // Freewheel: a new row is added in its sheet's table (plan §9j F9, decided default 5), so the renewal is added on
  // Renewals with Northwind picked as its contract, rather than from an Add renewal link in the record.
  // An app's other sheets show their counts beside their names, as Bike 1's ("Renewals 4").
  await page.getByRole("link", { name: /^Renewals \d+$/ }).click();
  await page.getByRole("button", { name: "New renewal" }).first().click();
  const form = page.getByRole("row", { name: "New renewal" });
  await expect(form).toBeVisible();
  await form.getByLabel("Contract").selectOption({ label: "Northwind" });
  await shot(page, "d-add-linked");
  await form.getByLabel("Contract").press("Enter");
  // The table is drawn again, its new row put away (its New renewal button back).
  await expect(form.getByLabel("Contract")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // Back on Northwind, with one more renewal.
  await page.goto(host(SUB, northwindAt));
  panel = recordPanel(page, "Northwind");
  await expect(panel).toBeVisible();
  await expect(tabsOf(panel).getByRole("button", { name: new RegExp(`^Renewals ?${renewals + 1}$`) })).toBeVisible();
});

test("a note and a move show in Northwind's History, newest first", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  const panel = await openNorthwind(page);
  await tabsOf(panel).getByRole("button", { name: "History" }).click();
  // Freewheel: History is the panel body's list (no name of its own); a note is posted with its button.
  const history = panel.getByRole("list");
  await panel.getByLabel("Add a note").fill("Called Dana, they want the same price.");
  await panel.getByRole("button", { name: "Post note" }).click();
  await expect(history.getByRole("listitem").first()).toContainText("Called Dana, they want the same price.");
  await expect(history.getByRole("listitem").first()).toContainText("Wade Wilson");

  // A move, from the status in the panel's header.
  // Freewheel: the moves are buttons in the panel's title block, not a menu.
  await panel.getByRole("button", { name: /Back to Active/ }).click();
  await expect(page.getByRole("status")).toContainText("Moved Northwind to Active");
  await tabsOf(panel).getByRole("button", { name: "History" }).click();
  await expect(history.getByRole("listitem").first()).toContainText("Moved from Renewal due to Active");
  await expect(history.getByRole("listitem").nth(1)).toContainText("Called Dana");
  // Freewheel's Fernwood is Bike 1's seed replayed write by write (test/fernwood-seeded.ts), so a seeded contract's
  // first entry reads Created, not Imported from contracts.csv.
  await expect(history.getByRole("listitem").last()).toContainText(/Imported from contracts\.csv|Created/);
  await shot(page, "c-history");
});

test("Rita reads the History of a contract she owns; Maya can't reach Northwind", async ({ page, browser }) => {
  await signIn(page, SUB, "rita@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await page.getByRole("cell", { name: "Kova", exact: true }).getByRole("link").click();
  const panel = recordPanel(page, "Kova");
  await tabsOf(panel).getByRole("button", { name: "History" }).click();
  // Freewheel: a seeded row's first entry reads Created (the seed is replayed write by write, test/fernwood-seeded.ts).
  await expect(panel.getByRole("list").getByRole("listitem").last()).toContainText(/Imported from contracts\.csv|Created/);

  const maya = await browser.newPage();
  await signIn(maya, SUB, "maya@fernwood.dev");
  await maya.goto(host(SUB, northwindAt));
  await expect(recordPanel(maya, "Northwind")).toHaveCount(0);
  await expect(maya.getByText("Northwind")).toHaveCount(0);
  await maya.close();
});
