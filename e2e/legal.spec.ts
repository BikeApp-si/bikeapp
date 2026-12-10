import { expect, test } from "@playwright/test";
import { ROOT, host } from "./helpers.ts";

const shot = (name: string) => test.info().outputPath(name);

// Terms and Privacy on the root address, for the pilot: linked from the landing page and from every sign-in
// card, a workspace's too, always to the root's pages.
test("Terms and Privacy, from the landing page and from a workspace's sign in", async ({ page }) => {
  await page.goto(ROOT);
  // The home page's safety section leads to Security; Privacy and Terms are in every page's footer.
  await page.getByRole("link", { name: "How Bike keeps your data safe →" }).click();
  await page.waitForURL(`${ROOT}/security`);
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy" }).click();
  await page.waitForURL(`${ROOT}/privacy`);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  await expect(page.getByText("Last updated December 10, 2026")).toBeVisible();
  await expect(page.getByRole("heading", { name: "AI" })).toBeVisible();
  await page.screenshot({ path: shot("privacy.png"), fullPage: true });

  await page.getByRole("contentinfo").getByRole("link", { name: "Terms" }).click();
  await page.waitForURL(`${ROOT}/terms`);
  await expect(page.getByRole("heading", { level: 1, name: "Terms" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bike is in a pilot" })).toBeVisible();
  await page.screenshot({ path: shot("terms.png"), fullPage: true });

  await page.getByRole("contentinfo").getByRole("link", { name: "Security" }).click();
  await page.waitForURL(`${ROOT}/security`);
  await expect(page.getByRole("heading", { level: 1, name: "Security" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What we don’t have yet" })).toBeVisible();
  await page.screenshot({ path: shot("security.png"), fullPage: true });

  await page.goto(host("fernwood", "/login"));
  await expect(page.getByRole("link", { name: "Security" })).toHaveAttribute("href", `http://${ROOT.replace(/^https?:\/\//, "")}/security`);
  await expect(page.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", `http://${ROOT.replace(/^https?:\/\//, "")}/privacy`);
  await expect(page.getByRole("link", { name: "Terms" })).toHaveAttribute("href", `http://${ROOT.replace(/^https?:\/\//, "")}/terms`);
});
