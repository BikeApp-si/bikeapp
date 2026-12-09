import { expect, test, type Page } from "@playwright/test";
import { tmpdir } from "node:os";
import { host, signIn } from "./helpers.ts";

// Forms and records as rows, like the sidebar (0.5, L2), on fernwood-shots, which no flow changes: nothing is saved here.
// Screenshots for approval in tmp/screens/l2-*.
const SUB = "fernwood-shots";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/l2-${name}.png` });
const NO_LINE = "rgba(0, 0, 0, 0)";

async function contracts(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("complementary").getByRole("link", { name: "Customer contracts" }).click();
  await expect(page.getByText(/Count 12$/)).toBeVisible();
}

// Freewheel: the record is a side panel (an aside named by the row) whose tabs are buttons, History last (Dec 9); a
// folded section's rows are hidden, not taken out.
test("a record: rows, copy and edit on hover, sections that fold, related rows as a table", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await contracts(page);
  await page.getByRole("cell", { name: "Northwind", exact: true }).getByRole("link").click();
  const panel = page.getByRole("complementary", { name: "Northwind" });
  await expect(panel.getByRole("navigation", { name: "Record" }).getByRole("button")).toHaveText(["Details", /^Renewals/, /^Contacts/, "History"]);
  await expect(panel.getByRole("button", { name: "Basics" })).toHaveAttribute("aria-expanded", "true");
  await shot(page, "h-record");

  const value = panel.getByRole("button", { name: "$38,400" });
  const row = value.locator("xpath=ancestor::div[contains(@class, 'group/row')]");
  expect((await row.boundingBox())?.height).toBe(36);
  const copy = panel.getByRole("button", { name: "Copy Value a year" });
  await expect(copy).toHaveCSS("opacity", "0");
  await row.hover();
  await expect(copy).toHaveCSS("opacity", "1");
  await shot(page, "h-record-hover");
  await copy.click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("$38,400");
  await panel.getByRole("button", { name: "Change Value a year" }).click();
  await expect(panel.getByLabel("Value a year", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: "Dates" }).click();
  await expect(panel.getByRole("button", { name: "Dates" })).toHaveAttribute("aria-expanded", "false");
  await expect(panel.getByText("Renews on")).toBeHidden();

  await panel.getByRole("navigation", { name: "Record" }).getByRole("button", { name: /^Contacts/ }).click();
  await expect(panel.getByRole("columnheader").first()).toBeVisible();
  await expect(panel.getByRole("link", { name: /Add contact/i })).toBeVisible();
  await shot(page, "k-related");
});

// Freewheel: a row is added in the table (plan §9j F9, decided default 5), so the form's look is the record's Edit
// (7b): no box until a question has focus, Tab moves on, and what's wrong is said as it is typed. Left unsaved.
test("a new form: no box until a question has focus; the keyboard still fills it", async ({ page }) => {
  await contracts(page);
  await page.getByRole("cell", { name: "Northwind", exact: true }).getByRole("link").click();
  const form = page.getByRole("complementary", { name: "Northwind" });
  await form.getByRole("button", { name: "Edit" }).click();
  const customer = form.getByLabel("Customer", { exact: true });
  const value = form.getByLabel("Value a year", { exact: true });
  await expect(value).toHaveCSS("border-top-color", NO_LINE);
  await expect(form.getByText("Required").first()).toBeVisible();
  await shot(page, "i-new-quick");

  await customer.focus();
  await page.keyboard.press("Tab");
  await expect(value).toBeFocused();
  await expect(value).not.toHaveCSS("border-top-color", NO_LINE);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("lots");
  await expect(form.getByText("Value a year must be an amount, like 41,000.")).toBeVisible();
  await customer.fill("");
  await expect(form.getByText("Customer is needed.")).toBeVisible();
  await shot(page, "i-new-errors");
  await form.getByRole("button", { name: "Cancel" }).click();
});

// Skipped: no request form with "What happens next" in Freewheel; a row is added in the table (plan §9j F9, decided
// default 5), and no §9j line builds the request's next steps.
test.skip("an employee's request: rows, then what happens next", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("complementary").getByRole("link", { name: "Time off" }).click();
  await page.getByRole("link", { name: "Request time off" }).first().click();
  const form = page.getByRole("dialog", { name: "Request time off" });
  await form.getByRole("radio", { name: "Vacation" }).click();
  await form.getByLabel("From").fill("Dec 21, 2026");
  await form.getByLabel("To").fill("Dec 23, 2026");
  await form.getByLabel("Note").fill("Visiting family over the holidays.\nBack on the 24th.");
  await expect(form.getByRole("button", { name: "What happens next" })).toBeVisible();
  await expect(form.getByText(/It goes to\s*P?\s*Priya Nair\s*your manager/)).toBeVisible();
  await expect(form.getByText(/Within your balance\s*OK/)).toBeVisible();
  await shot(page, "j-request");
  await page.setViewportSize({ width: 1280, height: 640 });
  await shot(page, "j-request-short");
});
