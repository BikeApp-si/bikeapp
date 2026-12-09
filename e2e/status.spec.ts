import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// A row's status as a dropdown, and the new form layout (0.3, M15), on its own copy of Fernwood (fernwood-15):
// Wade moves contracts on from the panel's pill and from a table cell, an end step asks first, a new contract is
// filled from the keyboard only, and Maya's time off says where it went. The kernel checks every move as before.

const SUB = "fernwood-15s"; // its own copy here (e2e/seeds/status.ts); Bike 1 shared fernwood-15
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m15-${name}.png` });

async function openContracts(page: Page) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await expect(page.getByRole("button", { name: "New contract" }).first()).toBeVisible();
}

test("Wade moves a contract on from the panel's status, and an end step asks first", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  // Freewheel: the contract is opened from its name (other sheets' cells name it too); the record is a side panel
  // named by the row, not a dialog.
  await page.getByRole("link", { name: "Sable Analytics", exact: true }).first().click();
  const panel = page.getByRole("complementary", { name: "Sable Analytics" });
  await panel.getByRole("button", { name: "Signed", exact: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText(["Active", "EndedEnds it", "Back to Draft"]);
  await shot(page, "a-panel-status-open");

  await menu.getByRole("menuitem", { name: /Ended/ }).click();
  const confirm = page.getByRole("dialog", { name: "Move Sable Analytics to Ended?" });
  await expect(confirm.getByText("This ends it, and it can't be moved on.")).toBeVisible();
  await shot(page, "b-end-step-confirm");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toBeHidden();
  await expect(panel.getByRole("button", { name: "Signed", exact: true })).toBeVisible();

  await panel.getByRole("button", { name: "Signed", exact: true }).click();
  await page.getByRole("menuitem", { name: "Active" }).click();
  await expect(page.getByRole("complementary", { name: "Sable Analytics" }).getByRole("button", { name: "Active", exact: true })).toBeVisible();
  // Freewheel: the status cell's button is named for what it does ("Move Sable Analytics on") and shows the step.
  await expect(page.getByRole("button", { name: "Move Sable Analytics on" })).toHaveText("Active");
});

test("Wade moves a contract from its status in the table, without opening it", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  // Freewheel: the status cell's button is named for what it does ("Move Kova on") and shows the step. Which contracts
  // are still Active depends on today's date (a rule moves them to Renewal due ahead of their renewal), so the test
  // takes the first one that is.
  const active = page.getByRole("button", { name: /^Move .+ on$/ }).filter({ hasText: /^Active$/ }).first();
  const name = /^Move (.+) on$/.exec((await active.getAttribute("aria-label"))!)![1]!;
  const row = page.getByRole("row", { name: new RegExp(name) });
  const status = row.getByRole("button", { name: `Move ${name} on` });
  await expect(status).toHaveText("Active");
  await status.click();
  await expect(page.getByRole("menuitem", { name: "Renewal due" })).toBeVisible();
  await shot(page, "e-table-status-open");
  await page.getByRole("menuitem", { name: "Renewal due" }).click();
  await expect(row.getByRole("button", { name: `Move ${name} on` })).toHaveText("Renewal due");
  await expect(page.getByRole("complementary", { name })).toHaveCount(0);
});

test("a new contract is filled from the keyboard only, and says it was created", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  await page.getByRole("button", { name: "New contract" }).first().click();
  // Freewheel (plan §9j F9, decided default 5): a new row is a row of the table asking its name and the required
  // questions, so Tab goes to the next one and Enter creates it (Bike 1's form: Enter, then ⌘+Enter).
  const form = page.getByRole("row", { name: "New contract" });
  await expect(form.getByLabel("Customer")).toBeFocused();
  await shot(page, "c-new-contract-form");

  await page.keyboard.type("Quartz Studio");
  await page.keyboard.press("Tab");
  await expect(form.getByLabel("Value a year")).toBeFocused();
  await page.keyboard.type("21,000");
  await page.keyboard.press("Enter");
  const made = page.getByRole("row", { name: /Quartz Studio/ });
  await expect(made.getByRole("button", { name: "Move Quartz Studio on" })).toHaveText("Draft");
  await expect(made.getByRole("cell", { name: "$21,000" })).toBeVisible();
  // Freewheel: a row added in the table says so in the Undo bar (plan §9j F9: "each with an Undo bar"), not
  // "Contract created." in a panel.
  await expect(page.getByRole("status")).toContainText("Added Quartz Studio");
});

// Not built in Freewheel: a role's own request form (the radio for the type, "It goes to Priya Nair", Create request)
// and the panel's "Sent to Priya Nair" line. No §9j line found (F9 decided default 5 makes a new row a row of the
// table; F18 item 9 lists the role view lines as not built).
test.skip("Maya's time off says it went to Priya; she can't move it on herself", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.getByRole("link", { name: /^Time off/ }).click();
  await page.getByRole("link", { name: "Request time off" }).click();
  const form = page.getByRole("dialog", { name: "Request time off" });
  await form.getByRole("radio", { name: "Vacation" }).click();
  await form.getByLabel("From").fill("Dec 14, 2026");
  await form.getByLabel("To").fill("Dec 15, 2026");
  await expect(form.getByText(/It goes to\s*P?\s*Priya Nair/)).toBeVisible();
  await form.getByRole("button", { name: "Create request" }).click();
  const panel = page.getByRole("dialog", { name: "Maya Chen" });
  await expect(panel.getByRole("status")).toHaveText("Sent to Priya Nair. You'll see it under your requests.");
  await shot(page, "d-sent-to-priya");
  // Submitted waits on Priya: Maya's pill is plain, with nothing to open.
  await expect(panel.getByText("Submitted", { exact: true })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Submitted" })).toHaveCount(0);
});
