import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";
import { customizeTab, dataTab, message } from "./lib/customize.ts";
import { suggestionsWritten } from "./lib/sheets.ts";

// Bike 1's tests/dated.ts: the message typed.
const DATED = { customize: "Keep spending limits for each category, each with the date it starts. An expense can't be over its category's limit in force on its date." };

// Dated sheets (0.5, M30). On fernwood-30, Customize adds spending limits to Spend from the admin's words (m30-d), and
// limits added by hand decide which expenses go through. On fernwood-30s, Spend's spending limits as Customize leaves them (m30-a to m30-c): Meals is
// $75 until Oct 31 and $90 from Nov 1, still to come on the seed's today (Oct 27). Maya's $85 meal on Oct 20 is over
// the limit then, and one on Nov 3 isn't; a limit in force has no Edit or Delete, one still to come does.

const shot = (page: Page, name: string) => page.screenshot({ path: `tmp/screens/m30-${name}.png` });

const rowIn = (page: Page, table: string, name: string | RegExp) => page.getByRole("table", { name: table }).locator("tbody tr[data-row]").filter({ hasText: name });
async function cell(page: Page, table: string, name: string | RegExp, column: string) {
  await expect(rowIn(page, table, name).first()).toBeVisible();
  const heads = await page.getByRole("table", { name: table }).locator("thead th").allInnerTexts();
  return rowIn(page, table, name).first().locator("td").nth(heads.findIndex((h) => h.trim() === column));
}
async function openLimits(page: Page, sub: string) {
  await page.goto(host(sub, "/home"));
  await page.getByRole("link", { name: /^Spend/ }).first().click();
  await page.getByRole("link", { name: /^Spending limits/ }).click();
}

// A new row is put in place by HTMX, which focuses its first question again when it settles (20 ms later); typing
// before then could land in the first question.
const settled = (form: ReturnType<Page["locator"]>) => expect(form).not.toHaveClass(/htmx-added/);

// Long enough for a live answer while recording (E2E_RECORD=1); replayed, it takes a second.
const AI = { timeout: 90_000 };

test.describe("from Customize, on fernwood-30", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });
  const SUB = "fernwood-30";
  let sheet = ""; // the dated sheet's name, as the plan called it

  test("Wade keeps spending limits by date, sees it in the text, and applies it (m30-d)", async ({ page }) => {
    await signIn(page, SUB, "wade@fernwood.dev");
    await page.goto(host(SUB, "/home"));
    await page.getByRole("link", { name: /^Spend/ }).first().click();
    await customizeTab(page).click();
    await message(page).fill(DATED.customize);
    await page.getByRole("button", { name: "Send" }).click();
    const apply = page.getByRole("button", { name: /^Apply/ });
    await expect(apply).toBeVisible(AI);
    await page.getByRole("radio", { name: "Text" }).click();
    // Freewheel: the sentences are in the text twice (the sheet's own line and the preview's change).
    // Freewheel: the Picture keeps its own copy, hidden once Text is chosen; in the Text a sentence may share its line.
    const text = page.locator("[data-view=text]");
    await expect(text.getByText(/are kept by date: each category's .* starts on its .* date and lasts until the next one\./).first()).toBeVisible();
    await expect(text.getByText(/An expense is added only when .* in force on Date .*\)\./).first()).toBeVisible();
    await shot(page, "built-d-customize");
    await apply.click();
    await expect(page.getByText(/Done\. Spend is at version \d+\./)).toBeVisible(AI);
    await suggestionsWritten(SUB, "Spend");

    await dataTab(page).click();
    // The new sheet's tab, as the plan named it, once the Data tab has drawn its sheets.
    await expect(page.getByRole("link", { name: /limit/i }).first()).toBeVisible();
    const tabs = await page.getByRole("link").allInnerTexts();
    sheet = tabs.map((t) => t.replace(/\s*\d+$/, "").trim()).find((t) => /limit/i.test(t))!;
    expect(sheet).toBeTruthy();
  });

  test("with Meals at $75, then $90 from Nov 1, an $85 meal goes through only on Nov 3", async ({ page }) => {
    await signIn(page, SUB, "wade@fernwood.dev");
    await page.goto(host(SUB, "/home"));
    await page.getByRole("link", { name: /^Spend/ }).first().click();
    await page.getByRole("link", { name: new RegExp(`^${sheet}`) }).click();
    // Freewheel: a new row is added in the table, its questions asked in the row and Enter adding it (plan §9j F9,
    // decided default 5); a choice is a list.
    const rows = page.getByRole("table", { name: sheet }).locator("tbody tr[data-row]");
    for (const [i, [from, limit]] of [["Jan 1, 2026", "75"], ["Nov 1, 2026", "90"]].entries()) {
      await page.getByRole("button", { name: /^(Add|New)/ }).first().click();
      const form = page.locator("tr#new-row");
      await expect(form.getByRole("combobox").or(form.getByRole("textbox")).first()).toBeFocused();
      await settled(form);
      await form.getByRole("combobox", { name: /categor/i }).selectOption({ label: "Meals" });
      // The plan names the questions: the day it starts (From, Starts on) and the limit.
      await form.getByRole("textbox", { name: /from|start|effective/i }).first().fill(from!);
      await form.getByRole("textbox", { name: /limit|amount/i }).first().fill(limit!);
      await form.getByRole("textbox", { name: /limit|amount/i }).first().press("Enter");
      await expect(rows).toHaveCount(i + 1);
    }
    await expect(rows).toHaveCount(2);
    // Freewheel: the table doesn't read a dated row as in force or still to come (no §9j line found), and the clock
    // isn't pinned to Oct 27 (catalogue [~], the clock), so Nov 1's limit may already be in force; the earlier one
    // lasts until Oct 31.
    await expect(rows.nth(0)).toContainText("Nov 1, 2026");
    await expect(rows.nth(1)).toContainText("Oct 31, 2026");

    const maya = await page.context().browser()!.newPage();
    await signIn(maya, SUB, "maya@fernwood.dev");
    // Freewheel: Home's Do it yourself link opens Expenses with a new row in the table (plan §9j F9, decided default 5).
    await maya.getByRole("link", { name: /^Add an expense/ }).click();
    // The check is named by the plan ("Within the limit", "Within category limit"); its refusal reads the limit in force.
    // Freewheel checks when Enter adds the row, not as you type (no §9j line found), so there's no "OK" to see.
    const form = maya.locator("tr#new-row");
    await expect(form.getByLabel("What for")).toBeFocused();
    await settled(form);
    await form.getByLabel("What for").fill("Client dinner, Kova");
    await form.getByLabel("Date").fill("Oct 20, 2026");
    await form.getByLabel("Amount").fill("85");
    await form.getByLabel("Category").selectOption({ label: "Meals" });
    await form.getByLabel("Amount").press("Enter");
    await expect(form.getByText(/: it needs .*in force on Date\.$/)).toBeVisible();
    await expect(form).toBeVisible();
    await form.getByLabel("Date").fill("Nov 3, 2026");
    await form.getByLabel("Date").press("Enter");
    await expect(maya.getByRole("row", { name: /Client dinner, Kova/ })).toBeVisible();
    await maya.close();
  });
});

test.describe("on fernwood-30s", () => {
  const SUB = "fernwood-30s";

  // Freewheel runs on the real today, not Oct 27 (catalogue [~], the clock): Meals' $90 from Nov 1 is in force, the
  // $75 one is over, and a limit still to come is added in the next flow.
  test("the limits read by category, newest first, in force or still to come (m30-a)", async ({ page }) => {
    await signIn(page, SUB, "wade@fernwood.dev");
    await openLimits(page, SUB);
    const limits = page.getByRole("table", { name: "Spending limits" });
    await expect(limits.locator("tbody tr[data-row]")).toHaveCount(8);
    const meals = rowIn(page, "Spending limits", "Meals");
    await expect(meals.nth(0)).toContainText("In force");
    await expect(meals.nth(0)).toContainText("Nov 1, 2026");
    await expect(meals.nth(1)).not.toContainText("In force");
    await expect(meals.nth(1)).toContainText("Oct 31, 2026");
    await expect(meals.nth(2)).not.toContainText("In force");
    await expect(meals.nth(2)).toContainText("Dec 31, 2025");
    await expect(await cell(page, "Spending limits", "Travel", "Limit")).toHaveText("$500");
    // Nothing added up: each limit applies in its own time.
    await expect(limits.getByText(/^Sum /)).toHaveCount(0);
    await shot(page, "built-a-table");
  });

  test("a limit in force has no Edit or Delete, and says why; one still to come can be changed (m30-c)", async ({ page }) => {
    await signIn(page, SUB, "wade@fernwood.dev");
    await openLimits(page, SUB);
    // Freewheel: the record is a side panel (aside#panel), opened from the row's name, not a dialog.
    await rowIn(page, "Spending limits", "In force").filter({ hasText: "Meals" }).getByRole("link").first().click();
    const panel = page.locator("aside#panel");
    await expect(panel.getByText("In force", { exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "Edit" })).toHaveCount(0);
    await expect(panel.getByRole("button", { name: "Delete" })).toHaveCount(0);
    await expect(panel.getByText("Limits already in force can't be changed. Add a new one from the date it changes.")).toBeVisible();
    await shot(page, "built-c-locked");
    await page.keyboard.press("Escape");
    await expect(page.locator("aside#panel")).toHaveCount(0);

    // A limit still to come (Freewheel: added here, as the seed's are all in force on the real today).
    await page.getByRole("button", { name: /^(Add|New)/ }).first().click();
    const form = page.locator("tr#new-row");
    await settled(form);
    await form.getByRole("combobox", { name: "Category" }).selectOption({ label: "Travel" });
    await form.getByRole("textbox", { name: "From" }).fill("Jan 1, 2099");
    await form.getByRole("textbox", { name: "Limit" }).fill("600");
    await form.getByRole("textbox", { name: "Limit" }).press("Enter");
    await rowIn(page, "Spending limits", "From Jan 1").getByRole("link").first().click();
    await expect(page.locator("aside#panel").getByRole("button", { name: "Edit" })).toBeVisible();
    await expect(page.locator("aside#panel").getByRole("button", { name: "Delete" })).toBeVisible();
  });

  test("Maya's $85 meal on Oct 20 is over the limit then; on Nov 3 it's within it (m30-b)", async ({ page }) => {
    await signIn(page, SUB, "maya@fernwood.dev");
    // Freewheel: Home's Do it yourself link opens Expenses with a new row in the table (plan §9j F9, decided default 5),
    // checked when Enter adds it, not as you type (no §9j line found), so the reason shows then and there's no "OK".
    await page.getByRole("link", { name: /^Add an expense/ }).click();
    const form = page.locator("tr#new-row");
    await expect(form.getByLabel("What for")).toBeFocused();
    await settled(form);
    await form.getByLabel("What for").fill("Client dinner, Kova");
    await form.getByLabel("Date").fill("Oct 20, 2026");
    await form.getByLabel("Amount").fill("85");
    await form.getByLabel("Category").selectOption({ label: "Meals" });
    // Freewheel: Paid with isn't asked in the new row (it is in the form's Payment tab, read by no check).
    await form.getByLabel("Amount").press("Enter");
    await expect(form.getByText(/^Within the limit: it needs .* in force on Date\.$/)).toBeVisible();
    await shot(page, "built-b-refused");
    await expect(page.locator("tr#new-row")).toBeVisible();

    await form.getByLabel("Date").fill("Nov 3, 2026");
    await form.getByLabel("Date").press("Enter");
    await expect(page.getByRole("row", { name: /Client dinner, Kova/ })).toBeVisible();
  });
});
