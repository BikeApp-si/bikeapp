import { expect, test, type Page } from "@playwright/test";
import { nextSend } from "../src/kernel/report/saved.ts";
import { sendScheduledReports } from "../src/kernel/report/scheduled.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { db, host, mailAfter, mailSeen, signIn, type Mail } from "./helpers.ts";

// M33 · Saved and scheduled reports, chat search, on fernwood-33 (a Fernwood copy with Wade's report chats; today is
// Oct 27). Wade saves Spend by team, has it emailed every Monday and finds it on Reports; the hourly job's send on
// Mon Nov 2 at 07:30 puts the email with its PDF in his inbox and a short reply in the chat. He searches his chats.
// Lena, another admin, sees none of it; Maya has no Reports at all.
// Freewheel: fernwood-33 is seeded by e2e/seeds/reports.ts. The flows run on the real today, not Oct 27 (the clock is no
// longer pinned, catalogue [~]), so the first Monday is whichever comes next, and the send runs then.
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-33";
const shot = (page: Page, code: string) => page.screenshot({ path: `tmp/screens/${code}.png` });
const dayWords = (day: string) => new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

// The first Monday the schedule sends on (the day after today once 07:00 has gone, in Chicago), at 07:30 there.
async function firstMonday(): Promise<{ day: string; at: Date }> {
  const sql = db();
  try {
    const [r] = await sql.unsafe<{ since: string }[]>(`select every_since::text as since from "${schemaFor(SUB)}".saved_reports where every is not null`);
    const day = nextSend({ unit: "week", weekday: 1 }, r!.since);
    const hour = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Chicago", hour: "2-digit", hourCycle: "h23" }).format(d));
    const at = [12, 13].map((h) => new Date(`${day}T${h}:30:00Z`)).find((d) => hour(d) === 7)!;
    return { day, at };
  } finally {
    await sql.end();
  }
}

async function openReport(page: Page) {
  await page.goto(host(SUB, "/chats"));
  await page.getByRole("link", { name: "Spend by team, Q4" }).click();
  await page.getByRole("button", { name: "Open" }).first().click();
  return page.getByRole("dialog", { name: "Report: Spend by team, Q4" });
}

test("Wade saves a report, has it emailed every Monday and finds it on Reports (m33-a, m33-b, m33-d)", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  let panel = await openReport(page);
  await expect(panel.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await expect(panel.getByText("Email it to me")).toHaveCount(0);
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("button", { name: "Saved" })).toHaveAttribute("aria-pressed", "true");
  // Freewheel's How often and Day of the week are the page's own drop-downs (select), not Bike 1's popover buttons.
  // Chosen again until the panel answers: chosen while Save's answer is still being put in, the change isn't sent.
  const often = panel.getByRole("combobox", { name: "How often" });
  await expect(async () => {
    if ((await often.inputValue()) !== "off") await often.selectOption({ label: "Off" });
    await expect(often).toHaveValue("off");
    const sent = page.waitForResponse((r) => r.url().endsWith("/schedule"), { timeout: 2_000 });
    await often.selectOption({ label: "Every week" });
    await sent;
    await expect(panel.getByRole("combobox", { name: "Day of the week" })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(panel.getByRole("combobox", { name: "Day of the week" }).locator("option:checked")).toHaveText("Monday");
  // The next Monday from today (the real today, not Oct 27's Nov 2).
  await expect(panel.getByText(/^At 07:00 Bike runs it again with that day's numbers and emails you the PDF\. Only you get it\. Next: Mon, \w{3} \d{1,2}\.$/)).toBeVisible();
  await shot(page, "m33-b2");

  // Kept: opened again, it's still saved and emailed every Monday.
  panel = await openReport(page);
  await expect(panel.getByRole("combobox", { name: "How often" }).locator("option:checked")).toHaveText("Every week");

  await page.getByRole("link", { name: "Reports" }).click();
  const row = page.getByRole("row", { name: /Spend by team, Q4/ });
  await expect(row.getByRole("cell").nth(2)).toHaveText("Spend, Tools and budgets");
  await expect(row.getByRole("cell").nth(3)).toHaveText("Every Monday");
  await expect(row.getByRole("cell").nth(4)).toHaveText("Oct 26, 10:02");
  await shot(page, "m33-d");
  await row.getByRole("link").click();
  await expect(page.getByRole("dialog", { name: "Report: Spend by team, Q4" })).toBeVisible();
});

test("on Monday at 07:30 the email comes with its PDF, and the chat says so (m33-c, m33-e)", async ({ page }) => {
  test.setTimeout(150_000); // the outbox is sent once a minute
  const seen = await mailSeen("wade@fernwood.dev");
  // The hourly job's send (Bike 1's tests/e2e/send-reports.ts), on the first Monday at 07:30; the outbox job sends it.
  const monday = await firstMonday();
  const sql = db();
  try {
    expect((await sendScheduledReports(sql, SUB, monday.at)).sent).toBe(1);
  } finally {
    await sql.end();
  }
  // Wade is at other Fernwood copies too: his newest email whose subject is this report's (the outbox goes every minute).
  const mail: Mail = await mailAfter("wade@fernwood.dev", seen, /^Spend by team, Q4/, 90_000);
  expect(mail.subject).toBe(`Spend by team, Q4 · as of ${dayWords(monday.day)}`);
  // The outbox gives each attachment's name (its type isn't kept).
  expect(mail.attachments).toEqual(["Spend by team, Q4.pdf"]);
  expect(mail.text).toContain("You get this every Monday because you scheduled it.");
  expect(mail.to).toBe("wade@fernwood.dev");

  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/chats"));
  await page.getByRole("link", { name: "Spend by team, Q4" }).click();
  await expect(page.getByText(`Emailed to you: as of ${dayWords((await firstMonday()).day)}, 07:30.`)).toBeVisible();
  await shot(page, "m33-c");
});

test("Wade searches his chats: the line that matched, the word in bold (m33-f)", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/chats"));
  await page.getByLabel("Search chats").fill("engineering");
  await expect(page).toHaveURL(/\?q=engineering/);
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Spend by team, Q4");
  await expect(rows.first().locator("b")).toHaveText("Engineering");
  await shot(page, "m33-f");
  await page.getByLabel("Search chats").fill("payroll");
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Clear the search" }).click();
  await expect(page).not.toHaveURL(/\?q=/);
  await expect(rows).toHaveCount(3);
});

test("Lena, another admin, sees none of Wade's saved reports or chats", async ({ page }) => {
  await signIn(page, SUB, "lena@fernwood.dev");
  await page.goto(host(SUB, "/reports"));
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  // None of her own: how one is made, and the way to Home.
  await expect(page.getByText("No reports yet")).toBeVisible();
  await expect(page.getByText("Ask a question about your data on Home, then click Save on its report to keep it here.")).toBeVisible();
  await page.getByRole("link", { name: "Ask on Home" }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.goto(host(SUB, "/chats?q=engineering"));
  await expect(page.locator("tbody tr")).toHaveCount(0);
});

test("Maya, an employee, has no Reports", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await expect(page.getByRole("link", { name: "Reports" })).toHaveCount(0);
  expect((await page.goto(host(SUB, "/reports")))!.status()).toBe(404);
  // Chats is everyone's since Dec 6 (anyone may start a chat, plan §9j F9): her search opens, and finds none of Wade's.
  expect((await page.goto(host(SUB, "/chats?q=engineering")))!.status()).toBe(200);
  await expect(page.locator("tbody tr")).toHaveCount(0);
});
