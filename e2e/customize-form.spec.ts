import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";
import { message, openCustomize as open, panel } from "./lib/customize.ts";

// Writing the form through Customize (0.3, M17b) on fernwood-17, whose contract form starts without tabs, replaying the
// answers recorded for tests/forms.ts: the contract form split into Basics, Dates and Documents, the start date asked
// when a contract is added and then not, and on Spend a receipt asked only over $75 with the rule change it needs;
// then Maya's expenses follow it.
test.describe.configure({ mode: "serial", timeout: 240_000 });

const SUB = "fernwood-17";
const AI = { timeout: 60_000 };
const shot = (page: Page, name: string) => page.screenshot({ path: `tmp/screens/m17b-${name}.png` });
// Bike 1's tests/forms.ts: what the admin says, in this order.
const FORMS = {
  split: "Split the contract form into Basics, Dates and Documents.",
  askStart: "Also ask for the start date when a contract is added.",
  onlyTwo: "Only ask for the customer and the value when a contract is added.",
  receipt: "Ask for a receipt only when the amount is over $75.",
} as const;

const openCustomize = (page: Page, capability: string) => open(page, SUB, capability);

// Says it, waits for the preview, applies it and waits for the new version.
async function change(page: Page, text: string, shotName?: string) {
  await message(page).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  const apply = page.getByRole("button", { name: /^Apply( \d+ changes)?$/ }).last();
  await expect(apply).toBeVisible(AI);
  if (shotName) await shot(page, shotName);
  // The chat may already say an earlier version, so wait for one more.
  const versions = page.getByText(/is at version \d+\.$/);
  const before = await versions.count();
  await apply.click();
  await expect(versions).toHaveCount(before + 1, AI);
}

async function newContract(page: Page) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await page.getByRole("button", { name: "New contract" }).first().click();
  // A new row is added in the table, asking what the form asks when creating (plan §9j F9, default 5), not a dialog.
  return page.getByRole("row", { name: "New contract" });
}

test("Wade splits the contract form into tabs, then changes what a new contract asks", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openCustomize(page, "Customer contracts");
  await expect(panel(page).getByText(/^The form:/)).toHaveCount(0);

  await change(page, FORMS.split, "a-split-preview");
  await expect(panel(page).getByText(/^The form: Basics \(.*\), Dates \(.*\), Documents \(.*Signed contract.*\)\./)).toBeVisible();

  await change(page, FORMS.askStart);
  await expect(panel(page).getByText(/Asked when creating: Customer, Value a year and Start\./)).toBeVisible();
  let form = await newContract(page);
  await expect(form.getByLabel("Start")).toBeVisible();

  await openCustomize(page, "Customer contracts");
  await change(page, FORMS.onlyTwo);
  await expect(panel(page).getByText(/Asked when creating: Customer and Value a year\./)).toBeVisible();
  form = await newContract(page);
  await expect(form.getByLabel("Start")).toHaveCount(0);

  // The record has them, as sections on a form this short.
  // The new row in the table is left by opening the app again (Bike 1 closed its dialog).
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  // The table's own "New contract" row at its foot stays; nothing is asked in it.
  await expect(form.getByRole("textbox")).toHaveCount(0);
  // Freewheel: the title is a link that opens the record in its side panel; the record's own buttons, Details and
  // History, then the related sheets with their counts (as form-tabs.spec.ts reads them).
  await page.getByRole("cell", { name: "Northwind", exact: true }).getByRole("link").click();
  const record = page.locator("aside#panel").and(page.getByRole("complementary", { name: "Northwind", exact: true }));
  await expect(record.getByRole("navigation", { name: "Record" }).getByRole("button")).toHaveText(["Details", "History", /^Renewals ?\d+$/, /^Contacts ?\d+$/]);
});

test("Wade asks for a receipt only over $75; the rule for new expenses changes with it", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openCustomize(page, "Spend");
  await change(page, FORMS.receipt, "b-receipt-preview");
  await expect(panel(page).getByText(/Receipt \(file, shown when Amount (is )?(over|more than) \$75(\.00)?\)/)).toBeVisible();
});

// Skipped: file uploads on rows are built, but Maya has no form of her own for Spend ("Add an expense", a role view's
// form), and a new row in the table doesn't show or hide a question by its condition (plan §9j F9, decided default 5;
// F18 item 9, the role view lines not built).
test.skip("Maya's expenses follow it: no receipt asked at $40, asked at $120", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.getByRole("link", { name: /^Spend/ }).click();
  await page.getByRole("link", { name: "Add an expense" }).click();
  const form = page.getByRole("dialog", { name: "Add an expense" });
  await form.getByLabel("What for").fill("Parking");
  await form.getByLabel("Date").fill("Oct 30, 2026");
  await form.getByLabel("Amount").fill("120");
  await expect(form.getByRole("button", { name: "Receipt" })).toBeVisible();
  await form.getByLabel("Amount").fill("40");
  await expect(form.getByRole("button", { name: "Receipt" })).toHaveCount(0);
  await form.getByRole("button", { name: "Create expense" }).click();
  await expect(page.getByRole("dialog", { name: "Parking" }).getByText("Submitted", { exact: true })).toBeVisible();
});
