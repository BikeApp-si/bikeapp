import { expect, test } from "@playwright/test";
import { ROOT, host } from "./helpers.ts";

const shot = (name: string) => test.info().outputPath(name);

// Terms and Privacy on the root address, for the pilot: linked from the landing page and from every sign-in
// card, a workspace's too, always to the root's pages.
test("Terms and Privacy, from the landing page and from a workspace's sign in", async ({ page }) => {
  await page.goto(ROOT);
  // The dark home page's footer has only its own words, its links staying on the page (plan §9j F17, default 3):
  // Privacy and Terms are in the inner pages' extra footer row, so the walk starts from the home page's way to the
  // Security page.
  await page.getByRole("link", { name: "All twelve on the Security page →" }).click();
  await page.waitForURL(`${ROOT}/security`);
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await page.waitForURL(`${ROOT}/privacy`);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  // site made true of Freewheel (dea3f40): Privacy rewritten on December 7.
  await expect(page.getByText("Last updated December 7, 2026")).toBeVisible();
  await expect(page.getByRole("heading", { name: "AI" })).toBeVisible();
  await page.screenshot({ path: shot("privacy.png"), fullPage: true });

  await page.getByRole("contentinfo").getByRole("link", { name: "Terms" }).click();
  await page.waitForURL(`${ROOT}/terms`);
  await expect(page.getByRole("heading", { level: 1, name: "Terms" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bike is in a pilot" })).toBeVisible();
  await page.screenshot({ path: shot("terms.png"), fullPage: true });

  // The footer has Security twice (Trust's column and the row of pages); both go to the page.
  await page.getByRole("contentinfo").getByRole("link", { name: "Security" }).first().click();
  await page.waitForURL(`${ROOT}/security`);
  await expect(page.getByRole("heading", { level: 1, name: "Security" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What we don’t have yet" })).toBeVisible();
  await page.screenshot({ path: shot("security.png"), fullPage: true });

  await page.goto(host("fernwood", "/login"));
  await expect(page.getByRole("link", { name: "Security" })).toHaveAttribute("href", `http://${ROOT.replace(/^https?:\/\//, "")}/security`);
  await expect(page.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", `http://${ROOT.replace(/^https?:\/\//, "")}/privacy`);
  await expect(page.getByRole("link", { name: "Terms" })).toHaveAttribute("href", `http://${ROOT.replace(/^https?:\/\//, "")}/terms`);
});
