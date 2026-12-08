import { expect, test, type Page } from "@playwright/test";
import { STEP4 } from "../test/step4.ts";
import { host, signIn } from "./helpers.ts";

// Freewheel: fernwood-pack is seeded by e2e/seeds/build.ts. The website's 2× pictures (Bike 1's siteShot) aren't taken
// here; the new website (F17) has its own.
// Step 4 on Fernwood with only its founder (fernwood-pack), replaying the answers recorded on the synthetic
// pack (scripts/ai-record.ts): the three files in one message, the plan (4b), Build all (4c), done (4d).
test.describe.configure({ mode: "serial" });

const shot = (page: Page, code: string) => page.screenshot({ path: `tmp/screens/${code}.png` });
const AI = { timeout: 60_000 };

// Recorded in part (Dec 7, E2E_AI=record): the plan and Build all up to Time off replay; Customer contracts' design
// and what follows it (its rules, imports, the Ontology) are still to record. The recording run stopped at its spend cap.
test.skip("the pack becomes a plan, and Build all builds it (4a–4d)", async ({ page }) => {
  test.setTimeout(240_000); // Build all brings in 3,214 rows
  await signIn(page, "fernwood-pack", "wade@fernwood.dev");
  await page.goto(host("fernwood-pack", "/home"));
  await page.locator('input[type="file"]').setInputFiles(STEP4.files);
  for (const f of STEP4.files) await expect(page.getByRole("button", { name: `Remove ${f.split("/").pop()}` })).toBeVisible();
  // Freewheel's box is labelled "Message to Bike" (Bike 1's was its placeholder).
  await page.getByLabel("Message to Bike").fill(STEP4.message);
  await page.getByRole("button", { name: "Send" }).click();
  await page.waitForURL(/\/home\?chat=/);

  // 4a, while the files are read; the replayed answers come quickly, so it may already be the plan.
  await expect(page.getByText(/Reading your 3 files|I read your (.*)?write-up/)).toBeVisible(AI);
  if (await page.getByText("Reading your 3 files").isVisible()) await shot(page, "4a");

  await expect(page.getByText(/I read your (.*)?write-up/)).toBeVisible(AI);
  await expect(page.getByRole("cell", { name: "employees.csv · 14 rows" })).toBeVisible();
  await expect(page.getByText("6 files · 3,214 rows")).toBeVisible();
  await expect(page.getByText("4 pages", { exact: true })).toBeVisible();
  await expect(page.getByText("Nothing goes live until you say so.")).toBeVisible();
  await expect(page.getByPlaceholder("Reply to change the plan…")).toBeVisible();
  await shot(page, "4b");

  await page.getByRole("button", { name: "Build all" }).click();
  // 4c while it builds; replayed answers may already have finished it.
  await expect(page.getByText(/^Building\. Each app|^Done\. Fernwood Labs now runs on Bike/).first()).toBeVisible(AI);
  if (await page.getByText("Building. Each app is checked against your files before the next one starts.").isVisible()) await shot(page, "4c");
  // The one question (4c), answered with its first choice as it was recorded.
  const done = page.getByText(/^Done\. Fernwood Labs now runs on Bike/);
  // Its first choice, whatever the AI called it ("Wait for Lena to add categories", "… to categorize").
  const wait = page.getByText(/One question on /).locator("xpath=following::button[1]");
  await expect(done.or(wait)).toBeVisible({ timeout: 120_000 });
  if (await wait.isVisible()) await wait.click();
  await expect(done).toBeVisible({ timeout: 120_000 });
  await expect(page.getByText("What I couldn’t carry over")).toBeVisible();
  // The plan's reply has shrunk to its first line, and each capability is in the sidebar.
  await expect(page.getByRole("cell", { name: "employees.csv · 14 rows" })).toHaveCount(0);
  for (const name of ["Hiring", "Spend", "Customer contracts"]) await expect(page.getByRole("complementary").getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
  await shot(page, "4d");

  await page.getByRole("link", { name: "Open Customer contracts" }).click();
  await expect(page.getByText("Northwind").first()).toBeVisible();
});

// Needs the first test's build, skipped above.
test.skip("the build wrote the Ontology: how Fernwood runs, every connection, each capability in a sentence (4e)", async ({ page }) => {
  await signIn(page, "fernwood-pack", "wade@fernwood.dev");
  await page.getByRole("complementary").getByRole("link", { name: "Ontology" }).click();
  await expect(page.getByText("How Fernwood Labs runs")).toBeVisible();
  await expect(page.getByText(/^Written by Bike from the setup of your 6 apps · version 1 · regenerated today, /)).toBeVisible();
  await expect(page.getByText("How it all fits together")).toBeVisible();
  await expect(page.getByText("Every connection")).toBeVisible();
  for (const name of ["Hiring", "Spend", "Customer contracts"]) await expect(page.getByText(name, { exact: true }).last()).toBeVisible();
  await expect(page.getByText("Who decides what, from your approval rules")).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 2400 });
  await shot(page, "4e");

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download" }).click();
  expect((await download).suggestedFilename()).toBe("ontology.txt");
});
