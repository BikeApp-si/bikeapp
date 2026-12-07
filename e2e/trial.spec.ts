import { expect, test } from "@playwright/test";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";
import { ROOT, codeFor, db, host, mailSeen, typeCode } from "./helpers.ts";

// A trial link (bikeapp.si/signup?invite=…, listed in SIGNUP_INVITES) lets anyone create a company, with a Gmail
// address too; the company records the link. A link taken off the list says so instead of showing the form.

test("a listed trial link creates a company with any email, and the company records the link", async ({ page }) => {
  const run = Date.now().toString(36);
  const email = `tara-${run}@gmail.com`;
  await page.goto(`${ROOT}/signup?invite=e2e-k7p2qx9m`);
  await page.getByLabel("Your name").fill("Tara Trial");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Company name").fill(`Trial ${run}`);
  const sentAfter = await mailSeen(email);
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible({ timeout: 15_000 });
  await typeCode(page, await codeFor(email, sentAfter));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(async () => {
    await page.getByRole("textbox", { name: "Address" }).fill(`trial${run}`);
    await expect(page.getByText("Available")).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL(host(`trial${run}`, "/setup"));

  // Freewheel keeps a company in its own schema: the trial is on its company row.
  const sql = db();
  const [w] = await sql.unsafe<{ trial: string | null }[]>(`select trial from ${q(schemaFor(`trial${run}`))}.company`);
  await sql.end();
  expect(w!.trial).toBe("e2e");
});

test("a trial link that isn't listed says it's no longer active, with no form", async ({ page }) => {
  await page.goto(`${ROOT}/signup?invite=e2e-oldcode1`);
  await expect(page.getByText("This invite link is no longer active. To join the pilot, write to pilot@bikeapp.si.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Create company" })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("trial-ended.png") });
});
