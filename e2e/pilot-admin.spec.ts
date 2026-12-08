import { expect, test } from "@playwright/test";
import { STEP4 } from "../test/step4.ts";
import { host, signUp } from "./helpers.ts";

// The admin's pilot, end to end on a company that doesn't exist yet: sign up on the root, set up (2a–2f),
// build from the synthetic pack (Build all and its one question), change how a built capability works in
// Customize, ask for a report on the imported data and download it, and find all of it in the Audit log.
// Replays recorded answers (Bike 1's tests/pilot.ts and tests/setup.ts give the words, so the requests match).
test.use({ timezoneId: "America/Chicago" });

const SETUP = {
  organization:
    "Fernwood Labs, 210 Congress Ave, Austin TX. fernwood.dev. We build developer tools: Fernwood CI for build pipelines and Fernwood Trace for debugging in production. Sold as monthly subscriptions to engineering teams.",
  team: "I'm the founder. Priya leads engineering, Dev leads growth, Krishna runs ops, Lena is our part-time accountant.",
};
const PILOT = {
  who: { name: "Wade Wilson", email: "wade@fernwood.dev", company: "Fernwood Labs", sub: "pilot" },
  customize: "Remind owners 90 days before the notice date instead of 60.",
  report: "Show expenses by category for October.",
};

const AI = { timeout: 60_000 };
const cell = (page: import("@playwright/test").Page, row: string) => page.getByRole("row").filter({ has: page.getByRole("cell", { name: row, exact: true }) }).last();

// Setup replays its recordings now (Dec 7). Not recorded: the build here (it differs from build.spec's, with 14 people
// in People) and the report at its end (report-writer@3, report-sentence@1), whose request names the day it runs, so a
// recording misses from the next day on. It waits on a fixed day for the flows, as reports.spec's Run again does.
// Ported in full so it runs then.
test.skip("sign up → setup → build from documents → Customize → a report → the Audit log", async ({ page }) => {
  test.setTimeout(600_000);
  const { sub } = PILOT.who;
  await signUp(page, PILOT.who);

  // Setup: the company, then the team from a spreadsheet.
  await page.getByLabel("Your answer").fill(SETUP.organization);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Here’s what I collected. Reply to correct anything.")).toBeVisible(AI);
  await page.getByRole("button", { name: "Continue to your team" }).click();
  // Freewheel's drop zone sends a file the moment it is chosen; to send it with the words, as Bike 1 does, it goes on
  // the message box's paperclip (no "team.xlsx · 14 rows" chip there), as setup.spec.ts does.
  await page.getByRole("textbox", { name: "Your answer" }).locator("xpath=..").locator('input[type="file"]').setInputFiles("test/files/team.xlsx");
  await page.getByLabel("Your answer").fill(SETUP.team);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/I found 14 people in team\.xlsx/)).toBeVisible(AI);
  await page.getByRole("button", { name: "Finish setup" }).click();
  await expect(cell(page, "Team")).toContainText("14 people");
  await page.getByRole("link", { name: "Go to Home" }).click();
  await page.waitForURL(host(sub, "/home"));

  // Build from the pack: the plan, Build all, the one question, done.
  await page.locator('input[type="file"]').setInputFiles(STEP4.files);
  for (const f of STEP4.files) await expect(page.getByRole("button", { name: `Remove ${f.split("/").pop()}` })).toBeVisible();
  await page.getByLabel(/Ask about your data|Describe a process|Message to Bike/).fill(STEP4.message);
  await page.getByRole("button", { name: "Send" }).click();
  await page.waitForURL(/\/home\?chat=/);
  await expect(page.getByText("Nothing goes live until you say so.")).toBeVisible(AI);
  await page.getByRole("button", { name: "Build all" }).click();
  const done = page.getByText(/^Done\. Fernwood Labs now runs on Bike/);
  // The one question's first choice (it waits on Lena), however the model worded it.
  const question = page.getByRole("button", { name: /Lena/ });
  await expect(done.or(question)).toBeVisible({ timeout: 180_000 });
  if (await question.isVisible()) await question.first().click();
  await expect(done).toBeVisible({ timeout: 180_000 });
  await expect(page.getByRole("complementary").getByRole("link", { name: /^Customer contracts/ })).toBeVisible();

  // Customize a built capability: earlier renewal reminders, previewed, then applied.
  await page.getByRole("complementary").getByRole("link", { name: /^Customer contracts/ }).click();
  await page.getByRole("tab", { name: "Customize" }).click();
  await expect(page.getByText("How Customer contracts works")).toBeVisible();
  await page.getByLabel("Message").fill(PILOT.customize);
  await page.getByRole("button", { name: "Send" }).click();
  const apply = page.getByRole("button", { name: /^(Apply|Add this rule)/ });
  await expect(apply).toBeVisible(AI);
  await apply.click();
  await expect(page.getByText(/^Done\. Customer contracts is at version \d+\.$/)).toBeVisible(AI);

  // A report on the imported expenses, opened and downloaded.
  await page.goto(host(sub, "/home"));
  await page.getByLabel(/Ask about your data|Message to Bike/).fill(PILOT.report);
  await page.getByRole("button", { name: "Send" }).click();
  await page.waitForURL(/\/home\?chat=/);
  await expect(page.getByText(/^Report · Spend/)).toBeVisible(AI);
  await page.getByRole("button", { name: "Open" }).click();
  await expect(page.getByText("How it was worked out")).toBeVisible();
  const csv = page.waitForEvent("download");
  await page.getByRole("dialog").getByRole("link", { name: "CSV" }).click();
  expect((await csv).suggestedFilename()).toMatch(/\.csv$/);

  // All of it, as recorded.
  await page.goto(host(sub, "/audit"));
  for (const event of ["workspace.created", "people.imported", "capability.created", "customize.saved", "report.ran", "report.downloaded"]) {
    await page.getByLabel("Search the log").fill(event);
    await expect(page.getByRole("row", { name: new RegExp(event.replace(".", "\\.")) }).first(), event).toBeVisible();
  }
});
