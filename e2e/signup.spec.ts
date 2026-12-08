import { expect, test } from "@playwright/test";
import { ROOT, codeFor, host, mailSeen, typeCode } from "./helpers.ts";

test("1b → 1c → 2a → setup on the new address, both steps skipped → Home", async ({ page }) => {
  const id = Date.now().toString(36);
  const email = `founder-${id}@e2e.dev`;
  const sub = `e2e-${id}`;

  // At its address: the landing page no longer links to it.
  await page.goto(`${ROOT}/signup`);
  await page.getByLabel("Your name").fill("Erin Test");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Company name").fill(`E2E ${id} Labs`);
  const sentAfter = await mailSeen(email);
  await page.getByRole("button", { name: "Create company" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible({ timeout: 15_000 });
  await typeCode(page, await codeFor(email, sentAfter));
  await page.getByRole("button", { name: "Verify" }).click();

  await expect(page.getByRole("heading", { name: "Pick your company’s address" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Address" })).toHaveValue(`e2e-${id}`);
  await page.getByRole("textbox", { name: "Address" }).fill("www");
  await expect(page.getByText("That address is reserved.")).toBeVisible();
  await page.getByRole("textbox", { name: "Address" }).fill("fernwood");
  await expect(page.getByText("That address is taken.")).toBeVisible();
  await page.getByRole("textbox", { name: "Address" }).fill(sub);
  await expect(page.getByText("Available")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.waitForURL(host(sub, "/setup"));
  await expect(page.getByRole("heading", { name: "Tell us about your organization" })).toBeVisible();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByRole("heading", { name: "Tell us about your team" })).toBeVisible();
  await page.getByRole("button", { name: "Skip this step, I’ll add people later" }).click();
  await expect(page.getByText(`E2E ${id} Labs is set up.`)).toBeVisible();
  await expect(page.getByText("You are in People.", { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Go to Home" }).click();
  await page.waitForURL(host(sub, "/home"));
  await expect(page.getByRole("heading", { name: "What should Bike run for you next, Erin?" })).toBeVisible();
  await expect(page.getByText(`E2E ${id} Labs`)).toBeVisible();
  // "bike" in lower case beside the logo (freewheel/CLAUDE.md, product words).
  await expect(page.getByText("bike · 1 person")).toBeVisible();
});
