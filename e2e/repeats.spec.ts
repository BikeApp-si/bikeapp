import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";
import { customizeTab, dataTab, message } from "./lib/customize.ts";
import { suggestionsWritten } from "./lib/sheets.ts";

// Bike 1's tests/repeats.ts: the message typed.
const REPEATS = { customize: "Every month on the 1st, add the office rent to Expenses: $2,400, Office, paid with the company card, for Wade." };

// Rows that repeat (0.5, M32). On fernwood-32, Customize on Spend writes "every month on the 1st, add the office rent"
// from the admin's words, previewed as m32-a: its schedule, the next date (Nov 1 on the seed's today, Oct 27), the row it
// adds and the dates it would have added, and nothing added until the 1st. On fernwood-32r, the rule saved on Sep 15
// has added Oct 1's rent (m32-b): History says a rule added it, and Maya never sees it.

const shot = (page: Page, name: string) => page.screenshot({ path: `tmp/screens/m32-${name}.png` });
const rentRows = (page: Page) => page.getByRole("table", { name: "Expenses" }).locator("tbody tr[data-row]").filter({ hasText: "Office rent" });

// Freewheel runs on the real today, not Oct 27 (catalogue [~], the clock): the dates a rule reads are worked out from
// today in Fernwood's time zone, as Bike 1's flows read them on the seed's day.
const DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
const fmt = (d: string, year = true) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" });
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
// Every 1st after `from` (not counting it) up to today.
const firstsSince = (from: string) => {
  const out: string[] = [];
  for (let d = addDays(from, 1); d <= DAY; d = addDays(d, 1)) if (d.endsWith("-01")) out.push(d);
  return out;
};
const nextFirst = () => {
  let d = addDays(DAY, 1);
  while (!d.endsWith("-01")) d = addDays(d, 1);
  return d;
};
// "Aug 1, Sep 1 and Oct 1, 2026": the year once, at the end, when they share it.
const listed = (days: string[]) => {
  const one = new Set(days.map((d) => d.slice(0, 4))).size === 1;
  const words = days.map((d, i) => fmt(d, !one || i === days.length - 1));
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0]!;
};

// Long enough for a live answer while recording (E2E_RECORD=1); replayed, it takes a second.
const AI = { timeout: 90_000 };

test.describe("from Customize, on fernwood-32", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });
  const SUB = "fernwood-32";

  test("Wade writes the office rent, sees when it adds and what, and applies it (m32-a)", async ({ page }) => {
    await signIn(page, SUB, "wade@fernwood.dev");
    await page.goto(host(SUB, "/home"));
    await page.getByRole("link", { name: /^Spend/ }).first().click();
    await customizeTab(page).click();
    await message(page).fill(REPEATS.customize);
    await page.getByRole("button", { name: "Send" }).click();
    // One new rule reads as 6f: its button says what it adds.
    const apply = page.getByRole("button", { name: /^(Apply|Add this rule)/ });
    await expect(apply).toBeVisible(AI);
    await expect(page.getByRole("cell", { name: `Every month on the 1st, from ${fmt(DAY)}` })).toBeVisible();
    await expect(page.getByText(`Checked once a day; the next one is added on ${fmt(nextFirst())}. Each one reads:`)).toBeVisible();
    await expect(page.getByRole("cell", { name: "Office rent", exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "$2,400", exact: true })).toBeVisible();
    const before = firstsSince(addDays(DAY, -91));
    await expect(page.getByText(`On your last 90 days it would have added ${before.length} expenses: ${listed(before)}. Nothing is added for those.`)).toBeVisible();
    await page.getByRole("radio", { name: "Text" }).click();
    await shot(page, "built-a-customize");
    await apply.click();
    await expect(page.getByText(/Done\. Spend is at version \d+\./)).toBeVisible(AI);
    await suggestionsWritten(SUB, "Spend");
    await dataTab(page).click();
    await page.getByRole("link", { name: /^Expenses/ }).click();
    await expect(page.getByRole("table", { name: "Expenses" })).toBeVisible();
    await expect(rentRows(page)).toHaveCount(0);
  });
});

test.describe("added by the rule, on fernwood-32r", () => {
  const SUB = "fernwood-32r";

  test("Oct 1's rent is Wade's, and its History says a rule added it (m32-b)", async ({ page }) => {
    await signIn(page, SUB, "wade@fernwood.dev");
    await page.goto(host(SUB, "/home"));
    await page.getByRole("link", { name: /^Spend/ }).first().click();
    await page.getByRole("link", { name: /^Expenses/ }).click();
    // Freewheel: on the real today the rule has caught up every 1st since Sep 15, Oct 1's first.
    await expect(rentRows(page)).toHaveCount(firstsSince("2026-09-15").length);
    const oct1 = rentRows(page).filter({ hasText: "Oct 1, 2026" });
    await expect(oct1).toHaveCount(1);
    await expect(oct1).toContainText("Wade Wilson");
    // Freewheel: the row opens from its title in a side panel named by it (not a dialog); History is a button.
    await oct1.getByRole("link", { name: "Office rent" }).click();
    const panel = page.locator("aside#panel");
    await panel.getByRole("button", { name: "History" }).click();
    await expect(panel.getByText("Added: “Every month on the 1st, add the office rent to Expenses: $2,400, Office, paid with the company card, for Wade”")).toBeVisible();
    await shot(page, "built-b-row");
  });

  test("Maya never sees it", async ({ page }) => {
    await signIn(page, SUB, "maya@fernwood.dev");
    await page.goto(host(SUB, "/home"));
    await page.getByRole("link", { name: /^Spend/ }).first().click();
    // Freewheel: Spend opens on its first sheet she sees, Purchases, so Maya opens Expenses.
    await page.getByRole("link", { name: /^Expenses/ }).click();
    await expect(page.getByRole("table", { name: "Expenses" })).toBeVisible();
    await expect(rentRows(page)).toHaveCount(0);
  });
});
