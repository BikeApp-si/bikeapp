import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// A practice copy (0.7, S5). Wade makes one of fernwood-s4 from Settings and lands in it, signed in, at its own
// address; his apps are there, and the copy offers no copy of itself. The company's Settings lists it; Wade removes
// it from the copy's Settings (S5b) and is back in the company, with the copy gone.

const SUB = "fernwood-s4";

// Built in G6 (src/kernel/practice.ts; its page tests in src/web/pages/settings-practice.test.tsx). Still skipped:
// this flow hasn't been run in a browser here yet.
test.skip("Wade makes a practice copy and lands in it", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/settings/practice"));
  await page.getByRole("button", { name: "Make a practice copy" }).click();
  await page.waitForURL((u) => u.hostname.startsWith(`${SUB}-practice.`) && u.pathname === "/home", { timeout: 60_000 });
  await expect(page.getByText(/\(practice\)/).first()).toBeVisible();
  await expect(page.getByRole("link", { name: /^Customer contracts/ }).first()).toBeVisible();
  await page.goto(host(SUB, "/settings/practice"));
  await expect(page.getByRole("link", { name: "Open" })).toHaveAttribute("href", new RegExp(`${SUB}-practice\\.`));
  await page.goto(host(`${SUB}-practice`, "/settings/practice"));
  await expect(page.getByRole("button", { name: "Make a practice copy" })).toHaveCount(0);
  await expect(page.getByText(/A practice copy of .+, removed on/)).toBeVisible();
  await page.getByRole("button", { name: "Remove it now" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.waitForURL((u) => u.hostname.startsWith(`${SUB}.`) && u.pathname === "/home");
  await page.goto(host(SUB, "/settings/practice"));
  await expect(page.getByRole("link", { name: "Open" })).toHaveCount(0);
  await page.goto(host(SUB, "/audit"));
  await expect(page.getByText(/practice/i).first()).toBeVisible();
});
