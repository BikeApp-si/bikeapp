import { tmpdir } from "node:os";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// G4 · The professional services set's main days, on firm-g4: Kestrel Partners added the set on Jan 5 (seed/services-firm.ts).
// Jan (consultant) logs time and sends it to Marko, his manager, and sees only his own time. Marko approves Jan's last
// four hours on Booking site from his Inbox: they count at Jan's rate on the day and take the project €120 over its
// budget (the email to Ana, the partner, is checked in the kernel's test; flows run no mail worker). Nina (finance) approves Eva's print proofs, which count toward Brand refresh.
test.describe.configure({ mode: "serial" });

const SUB = "firm-g4";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/g4-built-${name}.png` });
const email = (user: string) => `${user}@kestrel.test`;

async function openApp(page: Page, app: string, sheet?: RegExp) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: app }).first().click();
  // Freewheel: the sheets beside the views are links to the other sheets; the sheet shown has none.
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: app })).toBeVisible();
  if (sheet) await page.getByRole("main").getByRole("link", { name: sheet }).click();
  if (sheet) await expect(page.getByRole("main").getByRole("link", { name: sheet })).toHaveCount(0);
}
const rowIn = (page: Page, table: string, name: string) => page.getByRole("table", { name: table }).locator("tbody tr[data-row]").filter({ hasText: name });
async function cell(page: Page, table: string, name: string, column: string) {
  await expect(rowIn(page, table, name).first()).toBeVisible();
  const heads = await page.getByRole("table", { name: table }).locator("thead th").allInnerTexts();
  return rowIn(page, table, name).first().locator("td").nth(heads.findIndex((h) => h.trim() === column));
}
// Freewheel: a new row is added in the table, its questions asked in the row and Enter adding it (plan §9j F9, decided
// default 5), so the form is the new row and a choice or link is a select in its cell.
async function pick(_page: Page, form: Locator, column: string, option: string) {
  await form.getByLabel(column, { exact: true }).selectOption({ label: option });
}
// Freewheel: the record is a side panel named by the row (not a dialog); its moves are the steps' buttons under the
// title ("Submit", "Approve"), made at once, and the step reads beside the title.
const recordPanel = (page: Page, name: string) => page.locator("aside#panel").and(page.getByRole("complementary", { name, exact: true }));

test("Jan logs two hours and sends them to Marko; he sees only his own time", async ({ page }) => {
  await signIn(page, SUB, email("jan"));
  await openApp(page, "Timesheets");
  await expect(page.getByText("Launch fixes")).toBeVisible();
  await expect(page.getByText("Shelf mock-ups")).toHaveCount(0); // Eva's
  await page.getByRole("link", { name: "Log time" }).or(page.getByRole("button", { name: "Log time" })).first().click();
  // Freewheel: the new row asks for Who, Project, Date and Hours; Work done is filled in its record from its pencil.
  const form = page.getByRole("row").filter({ has: page.getByLabel("Hours", { exact: true }) });
  await pick(page, form, "Project", "Ticketing app");
  await form.getByLabel("Hours").fill("2");
  await form.getByLabel("Hours").press("Enter");
  await expect(form.getByLabel("Hours", { exact: true })).toHaveCount(0);
  // Jan has no other time on Ticketing app, so its title opens the new row.
  await rowIn(page, "Time", "Ticketing app").getByRole("link", { name: "Ticketing app" }).click();
  const panel = recordPanel(page, "Ticketing app");
  await panel.getByRole("button", { name: "Change Work done", exact: true }).click();
  await expect(panel.getByLabel("Work done", { exact: true })).toBeFocused();
  await panel.getByLabel("Work done", { exact: true }).fill("Code review");
  await panel.getByLabel("Work done", { exact: true }).press("Enter");
  await expect(panel.getByText("Code review", { exact: true })).toBeVisible();
  await expect(page.getByRole("table", { name: "Time" }).getByText("Code review")).toBeVisible();
  await shot(page, "a-your-time");

  await expect(panel.getByText("Draft", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(panel.getByText("Submitted", { exact: true })).toBeVisible();
  // Jan can't approve his own time.
  await expect(panel.getByRole("button", { name: /Approve/ })).toHaveCount(0);
});

test("Marko approves Jan's last hours on Booking site: it goes €120 over its budget", async ({ page }) => {
  await signIn(page, SUB, email("marko"));
  await page.goto(host(SUB, "/inbox"));
  const todo = page.getByRole("region", { name: "Timesheets" });
  await expect(todo.getByRole("link", { name: /Ticketing app · Approve or reject/ })).toBeVisible(); // Jan's, just sent
  await expect(todo.getByRole("link", { name: /Brand refresh · Approve or reject/ })).toBeVisible(); // Eva's
  await shot(page, "b-inbox");
  await todo.getByRole("link", { name: /Booking site · Approve or reject/ }).click();
  const panel = recordPanel(page, "Booking site");
  await expect(panel.getByText("Launch fixes")).toBeVisible();
  await panel.getByRole("button", { name: "Approve" }).click();
  await expect(panel.getByText("Approved", { exact: true })).toBeVisible();

  await openApp(page, "Projects");
  await expect(await cell(page, "Projects", "Booking site", "Spent")).toHaveText("€8,120");
  await expect(await cell(page, "Projects", "Booking site", "Remaining")).toHaveText("-€120");
  await shot(page, "c-over-budget");
});

test("Nina approves Eva's print proofs, which count toward Brand refresh", async ({ page }) => {
  await signIn(page, SUB, email("nina"));
  await page.goto(host(SUB, "/inbox"));
  await page.getByRole("region", { name: "Spend" }).getByRole("link", { name: /Print proofs · Approve or reject/ }).click();
  const panel = recordPanel(page, "Print proofs");
  await panel.getByRole("button", { name: "Approve" }).click();
  await expect(panel.getByText("Approved", { exact: true })).toBeVisible();

  // 13 hours of Eva at €85 and the €185 proofs.
  await openApp(page, "Projects");
  await expect(await cell(page, "Projects", "Brand refresh", "Spent")).toHaveText("€1,290");
  await openApp(page, "Projects", /^Budget entries/);
  await expect(rowIn(page, "Budget entries", "Expense")).toHaveCount(1);
  await shot(page, "d-budget-entries");
});
