import { expect, test } from "@playwright/test";
import { codeFor, host, mailSeen, signIn, typeCode } from "./helpers.ts";

test("1a → 1c → 1d → Home: Wade signs in at fernwood with an email code", async ({ page }) => {
  await page.goto(host("fernwood", "/"));
  await page.waitForURL(host("fernwood", "/login"));
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

  const sentAfter = await mailSeen("wade@fernwood.dev");
  await page.getByLabel("Work email").fill("wade@fernwood.dev");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await expect(page.getByText("We sent a 6-character code to wade@fernwood.dev. It expires in 10 minutes.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Didn’t get it\? Resend in 0:\d\d/)).toBeVisible();
  const code = await codeFor("wade@fernwood.dev", sentAfter);

  // 1d: a wrong code.
  await typeCode(page, code.startsWith("A") ? "BBBBBB" : "AAAAAA");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByText("That code doesn’t match. 4 tries left before we send a new one.")).toBeVisible();
  await expect(page.getByText("Code sent to wade@fernwood.dev")).toBeVisible();

  await typeCode(page, code.toLowerCase());
  await page.getByRole("button", { name: "Verify" }).click();
  await page.waitForURL(host("fernwood", "/home"));
  // Fernwood has capabilities, so Home has the day's heading (developer notes §3).
  // Freewheel: the top bar's title is the page's h1 ("Home"); the day's heading is the one below it.
  await expect(page.getByRole("heading", { level: 2 }).first()).toHaveText(/^(What’s on the agenda today, Wade\?|What should Fernwood get done today\?|Anything to plan, approve or set up today\?|What are we building for Fernwood today\?|Where should we start today, Wade\?|What’s next for Fernwood\?)$/);
  // "bike" in lower case beside the logo (freewheel/CLAUDE.md, product words).
  await expect(page.getByText("bike · 14 people")).toBeVisible();
  await expect(page.getByText("Founder · Admin")).toBeVisible();
});

test("3a1: an employee gets the greeting and no admin items", async ({ page }) => {
  await signIn(page, "fernwood", "maya@fernwood.dev");
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening), Maya$/ })).toBeVisible();
  // Chats is everyone's since Dec 6 (anyone may start a chat, plan §9j F9), so it isn't an admin item here.
  for (const item of ["Add app", "Audit log", "Ontology", "Settings"]) {
    await expect(page.getByRole("link", { name: item })).toHaveCount(0);
  }
  // Admin pages are refused in the server, not only hidden in the sidebar.
  const res = await page.goto(host("fernwood", "/settings"));
  expect(res?.status()).toBe(404);
});

test("1d when no code is waiting: expired, with Send a new code", async ({ page }) => {
  // Someone not in People sees the same screens and never gets a code.
  await page.goto(host("fernwood", "/login"));
  await page.getByLabel("Work email").fill("stranger@elsewhere.dev");
  await page.getByRole("button", { name: "Continue with email" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await typeCode(page, "K7Q4W9");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByText("That code has expired. Send a new code.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send a new code" })).toHaveCount(1);
});
