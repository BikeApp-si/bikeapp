import { tmpdir } from "node:os";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// G3 · The CBSE school set's main days, on school-g3: Greenfield Public School added the set on April 1 (seed/school.ts).
// Rahul (office) admits Aarav, who joins Students without a section yet and gets a fee card charged for the year. Sunita
// (accountant) records Riya's payment: what's owing and overdue fall, in rupees. Kavya (class teacher of 6 A) marks
// Riya absent with no reason, which waits on her until she calls the parents; Arjun (6 B) doesn't see it. Kavya fills
// Riya's report card from its Marks tab, each subject graded on CBSE's scale, and sends it to Meera (principal).
test.describe.configure({ mode: "serial" });

const SUB = "school-g3";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/g3-built-${name}.png` });
const email = (user: string) => `${user}@greenfield.test`;

async function openSheet(page: Page, app: string, sheet: RegExp) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: app }).first().click();
  // Freewheel: the sheets beside the views are links to the other sheets; the sheet shown has none (it's the views'
  // name), so the app's first sheet is already open.
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: app })).toBeVisible();
  const other = page.getByRole("main").getByRole("link", { name: sheet });
  if (await other.count()) await other.first().click();
  await expect(page.getByRole("main").getByRole("link", { name: sheet })).toHaveCount(0);
}
const recordPanel = (page: Page, name: string) => page.locator("aside#panel").and(page.getByRole("complementary", { name, exact: true }));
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
const newRow = (page: Page, one: string) => page.getByRole("row", { name: `New ${one}` });

test("Rahul admits Aarav: he joins Students without a section yet, with a fee card for the year", async ({ page, browser }) => {
  await signIn(page, SUB, email("rahul"));
  await openSheet(page, "Admissions", /^Applications/);
  // Freewheel: the record is a side panel named by the row, opened from its title's link; its moves are buttons
  // under the title (the step's button, "Admit"), made at once, and the step reads beside the title.
  await page.getByRole("cell", { name: "Aarav Sharma", exact: true }).getByRole("link").click();
  const panel = recordPanel(page, "Aarav Sharma");
  await panel.getByRole("button", { name: "Admit", exact: true }).click();
  await expect(panel.getByText("Admitted", { exact: true })).toBeVisible();

  await openSheet(page, "Classes and students", /^Students/);
  await expect(await cell(page, "Students", "Aarav Sharma", "Class")).toHaveText("Class 6");
  await expect(await cell(page, "Students", "Aarav Sharma", "Section")).not.toContainText(/6 [AB]/);
  await shot(page, "a-admitted");

  const sunita = await browser.newPage();
  await signIn(sunita, SUB, email("sunita"));
  await openSheet(sunita, "Fees", /^Fee cards/);
  await expect(await cell(sunita, "Fee cards", "Aarav Sharma", "Fee for the year")).toHaveText("₹54,000");
  await expect(await cell(sunita, "Fee cards", "Aarav Sharma", "Owing")).toHaveText("₹54,000");
  await sunita.close();
});

test("Sunita records Riya's payment: owing and overdue fall, and the entry is in the ledger", async ({ page }) => {
  await signIn(page, SUB, email("sunita"));
  await openSheet(page, "Fees", /^Fee cards/);
  // Three instalments of ₹13,500 were due by Oct 27; the first is paid.
  await expect(await cell(page, "Fee cards", "Riya Iyer", "Owing")).toHaveText("₹40,500");
  await expect(await cell(page, "Fee cards", "Riya Iyer", "Overdue")).toHaveText("₹27,000");

  await openSheet(page, "Fees", /^Payments/);
  await page.getByRole("button", { name: "Record a payment" }).first().click();
  const form = newRow(page, "payment");
  await form.getByLabel("Receipt number").fill("R-2026-0002");
  await pick(page, form, "Fee card", "Riya Iyer");
  await form.getByLabel("Amount").fill("27000");
  await pick(page, form, "Paid by", "UPI");
  await form.getByLabel("Amount").press("Enter");
  // The table is drawn again, its new row put away.
  await expect(form.getByLabel("Receipt number", { exact: true })).toHaveCount(0);

  await openSheet(page, "Fees", /^Fee cards/);
  await expect(await cell(page, "Fee cards", "Riya Iyer", "Owing")).toHaveText("₹13,500");
  await expect(await cell(page, "Fee cards", "Riya Iyer", "Overdue")).toHaveText("₹0");
  await shot(page, "b-fee-cards");
  await openSheet(page, "Fees", /^Fee entries/);
  await expect(rowIn(page, "Fee entries", "Payment")).toHaveCount(2);
});

test("Kavya marks Riya absent with no reason: it waits on her until she calls the parents; Arjun doesn't see it", async ({ page, browser }) => {
  await signIn(page, SUB, email("kavya"));
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Attendance" }).first().click();
  // Freewheel: an empty sheet has its button in the header (no 5i empty state), and the absence is a new row.
  await page.getByRole("button", { name: "Mark an absence" }).first().click();
  const form = newRow(page, "absence");
  await pick(page, form, "Student", "Riya Iyer");
  await pick(page, form, "Section", "6 A");
  await form.getByLabel("Section", { exact: true }).press("Enter");
  // The table is drawn again, its new row put away.
  await expect(form.getByLabel("Section", { exact: true })).toHaveCount(0);
  await page.goto(host(SUB, "/inbox"));
  await expect(page.getByRole("region", { name: "Attendance" }).getByRole("link", { name: /Riya Iyer · Call the parents/ })).toBeVisible();
  await shot(page, "c-call-the-parents");

  const arjun = await browser.newPage();
  await signIn(arjun, SUB, email("arjun"));
  await arjun.goto(host(SUB, "/home"));
  await arjun.getByRole("link", { name: "Attendance" }).first().click();
  const table = arjun.getByRole("table", { name: "Absences" });
  await expect(table).toBeVisible();
  await expect(table.getByText("Riya Iyer")).toHaveCount(0);
  await arjun.close();
});

test("Kavya fills Riya's report card from its Marks tab, graded on CBSE's scale, and sends it to Meera", async ({ page, browser }) => {
  await signIn(page, SUB, email("kavya"));
  // Nothing in the app yet, so it opens on its first sheet, Report cards (5i).
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Exams and report cards" }).first().click();
  await page.getByRole("button", { name: "New report card" }).first().click();
  // Freewheel: the report card is a new row in the table (plan §9j F9, decided default 5), opened from its title.
  const form = newRow(page, "report card");
  await pick(page, form, "Student", "Riya Iyer");
  await pick(page, form, "Section", "6 A");
  await form.getByLabel("Year").fill("2026–27");
  await pick(page, form, "Term", "Term 1");
  await form.getByLabel("Year").press("Enter");
  // The table is drawn again, its new row put away.
  await expect(form.getByLabel("Year", { exact: true })).toHaveCount(0);
  await page.getByRole("cell", { name: "Riya Iyer", exact: true }).getByRole("link").click();
  let panel = recordPanel(page, "Riya Iyer");
  await expect(panel).toBeVisible();
  const reportCardAt = page.url();

  // Freewheel: a subject is added on Marks with Riya's report card picked (as record.spec adds a renewal), rather
  // than from an Add a subject link in the record.
  for (const [subject, internal, exam] of [["English", "18", "74"], ["Mathematics", "15", "52"]] as const) {
    await page.goto(reportCardAt.replace(/\?.*$/, "?sheet=marks"));
    await page.getByRole("button", { name: "Add a subject" }).first().click();
    const add = page.getByRole("row").filter({ has: page.getByLabel("Exam (80)") });
    await pick(page, add, "Report card", "Riya Iyer");
    await pick(page, add, "Subject", subject);
    await add.getByLabel("Internal assessment (20)").fill(internal);
    await add.getByLabel("Exam (80)").fill(exam);
    await add.getByLabel("Exam (80)").press("Enter");
    await expect(add.getByLabel("Exam (80)")).toHaveCount(0);
  }
  await page.goto(reportCardAt);
  panel = recordPanel(page, "Riya Iyer");
  await panel.getByRole("navigation", { name: "Record" }).getByRole("button", { name: /^Marks/ }).click();
  const marks = panel.getByRole("table", { name: "Marks" });
  await expect(marks.getByRole("row", { name: /English 18 74/ })).toBeVisible();
  await expect(marks.getByRole("row", { name: /Mathematics 15 52/ })).toBeVisible();
  await shot(page, "d-report-card");

  // Each subject's total and its grade on CBSE's scale.
  await page.goto(reportCardAt.replace(/\?.*$/, "?sheet=marks"));
  await expect(await cell(page, "Marks", "English", "Total")).toHaveText("92");
  await expect(await cell(page, "Marks", "English", "Grade")).toHaveText("A1");
  await expect(await cell(page, "Marks", "Mathematics", "Total")).toHaveText("67");
  await expect(await cell(page, "Marks", "Mathematics", "Grade")).toHaveText("B2");
  await shot(page, "e-marks");
  await page.goto(reportCardAt);
  panel = recordPanel(page, "Riya Iyer");

  // Freewheel: the move is the step's button under the title ("Send to the principal").
  await panel.getByRole("button", { name: "Send to the principal" }).click();
  await expect(panel.getByText("Ready to check", { exact: true })).toBeVisible();
  // Kavya can't move it on from here; the row reads 159 of 200, waiting on the principal.
  await expect(panel.getByRole("button", { name: "Issue" })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Riya Iyer.*159 200.*Ready to check/ })).toBeVisible();

  const meera = await browser.newPage();
  await signIn(meera, SUB, email("meera"));
  await meera.goto(host(SUB, "/inbox"));
  await expect(meera.getByRole("region", { name: "Exams and report cards" }).getByRole("link", { name: /Riya Iyer · Check and issue/ })).toBeVisible();
  await meera.close();
});
