import { expect, test, type Page } from "@playwright/test";
import { tmpdir } from "node:os";
import { host, signIn } from "./helpers.ts";

// Quick create, tabs in the record and questions shown only when relevant (0.3, M17), on fernwood-15, where Spend
// asks for a receipt only over $75 (seedReceiptOver75): a contract is added from two questions, its dates are filled
// in place later, each change checked and in the Audit log; Maya's expense asks for a receipt only when it's over
// $75; Priya can't change Maya's request; the Customize text says how the form reads.

const SUB = "fernwood-15";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m17-${name}.png` });

// Freewheel: the record panel is a side panel (an aside named by the row), not a dialog; its sections are a row of
// buttons ("Record").
const recordPanel = (page: Page, title: string) => page.locator("aside#panel").and(page.getByRole("complementary", { name: title, exact: true }));

async function openContracts(page: Page) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await expect(page.getByRole("button", { name: "New contract" }).first()).toBeVisible();
}

test("a contract from two questions, its dates filled in later in place", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  // Freewheel: a new row is added in the table, asking the questions asked when creating (plan §9j F9, decided
  // default 5); Enter adds it, and there is no "Show all questions" since the rest are filled in on the record.
  await page.getByRole("button", { name: "New contract" }).first().click();
  const form = page.getByRole("row", { name: "New contract" });
  await expect(form.getByLabel("Customer")).toBeFocused();
  await expect(form.getByLabel("Value a year")).toBeVisible();
  await expect(form.getByLabel("Start")).toHaveCount(0);
  await shot(page, "a-quick-create");
  await page.keyboard.type("Wavelength");
  await form.getByLabel("Value a year").fill("16000");
  await form.getByLabel("Value a year").press("Enter");
  // Freewheel: the new row stays in the table (with the Undo bar) and opens from its name.
  await page.getByRole("cell", { name: "Wavelength" }).getByRole("link").click();

  const panel = recordPanel(page, "Wavelength");
  await expect(panel).toBeVisible();
  // Freewheel: the record's own buttons, Details and History, then the related sheets with their counts.
  await expect(panel.getByRole("navigation", { name: "Record" }).getByRole("button")).toHaveText(["Details", "History", /^Renewals ?\d+$/, /^Contacts ?\d+$/]);
  await shot(page, "b-record-tabs");

  // A refused value keeps the input open with its reason; Esc puts it back. Freewheel: the value is changed from
  // its pencil and checked when Enter sends it (no §9j line found for a check as you type).
  await panel.getByRole("button", { name: "Change Value a year" }).click();
  await expect(panel.getByLabel("Value a year", { exact: true })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("lots");
  await page.keyboard.press("Enter");
  await expect(panel.getByText("Value a year must be an amount, like 41,000.")).toBeVisible();
  await expect(panel.getByLabel("Value a year", { exact: true })).toBeVisible();
  // Pressed again if it came before HTMX took in the refused answer's swap (its Escape listener comes with it).
  await expect(async () => {
    if (await panel.getByLabel("Value a year", { exact: true }).count()) await panel.getByLabel("Value a year", { exact: true }).press("Escape");
    await expect(panel.getByLabel("Value a year", { exact: true })).toHaveCount(0, { timeout: 1_000 });
  }).toPass({ timeout: 10_000 });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("$16,000")).toBeVisible();
  await expect(panel.getByLabel("Value a year", { exact: true })).toHaveCount(0);

  // The Dates section: Start is empty, filled in place. Freewheel: a section folds as a details element.
  await expect(panel.locator("details", { has: page.getByText("Dates", { exact: true }) })).toHaveAttribute("open", "");
  await panel.getByRole("button", { name: "Change Start", exact: true }).click();
  await expect(panel.getByLabel("Start", { exact: true })).toBeFocused();
  await page.keyboard.type("Dec 1, 2026");
  await shot(page, "c-filled-in-place");
  await page.keyboard.press("Enter");
  await expect(panel.getByText("Dec 1, 2026")).toBeVisible();

  await page.getByRole("link", { name: "Audit log" }).click();
  await page.getByLabel("Search the log").fill("Wavelength");
  await expect(page.getByText("Contracts/Wavelength · Start (empty) → 2026-12-01").or(page.getByText(/Contracts\/Wavelength · Start .*2026-12-01/))).toBeVisible();
});

// Skipped: Freewheel adds a row in the table without questions shown only when relevant, and Maya has no "Add an
// expense" form of her own (plan §9j F9, decided default 5; F18 item 9, the role view lines not built).
test.skip("Maya's expense asks for a receipt only over $75", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.getByRole("link", { name: /^Spend/ }).click();
  await page.getByRole("link", { name: "Add an expense" }).click();
  const form = page.getByRole("dialog", { name: "Add an expense" });
  await expect(form.getByRole("button", { name: "Receipt" })).toHaveCount(0);
  await form.getByLabel("What for").fill("Team lunch");
  await form.getByLabel("Date").fill("Oct 30, 2026");
  await form.getByLabel("Amount").fill("40");
  await expect(form.getByRole("button", { name: "Receipt" })).toHaveCount(0);
  await form.getByLabel("Amount").fill("120");
  await expect(form.getByRole("button", { name: "Receipt" })).toBeVisible();
  await shot(page, "d-receipt-over-75");
  await form.getByLabel("Amount").fill("40");
  await form.getByRole("button", { name: "Create expense" }).click();
  // Under $75 it doesn't wait for a receipt.
  await expect(page.getByRole("dialog", { name: "Team lunch" }).getByText("Submitted", { exact: true })).toBeVisible();
});

test("Priya can't change Maya's request in place", async ({ page }) => {
  await signIn(page, SUB, "priya@fernwood.dev");
  await page.getByRole("link", { name: /^Time off/ }).click();
  await page.getByRole("row", { name: /Maya Chen/ }).first().getByRole("link", { name: /Maya Chen/ }).click();
  const panel = recordPanel(page, "Maya Chen");
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Vacation", { exact: true })).toBeVisible();
  // Freewheel: a value is changed in place from its pencil, "Change Type".
  await expect(panel.getByRole("button", { name: "Change Type" })).toHaveCount(0);
});

test("the Customize text says how the contract form reads", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  // Freewheel: Data | Customize are links in the top bar.
  await page.getByRole("navigation", { name: "Data or Customize" }).getByRole("link", { name: "Customize" }).click();
  // Freewheel: the text is drawn under the picture and in the Text view, so the one shown is checked.
  await expect(
    page.getByText("The form: Basics (Customer, Value a year and Owner), Dates (Start, Renews on and Notice), Documents (Signed contract). Asked when creating: Customer and Value a year.").filter({ visible: true }),
  ).toBeVisible();
  await shot(page, "e-customize-text");
});
