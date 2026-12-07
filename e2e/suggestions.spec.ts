import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers.ts";

// 8h: Lena's suggested categories in Spend's Waiting on me, from the seed's AI steps (recorded answers).
// Nothing is saved until she confirms or changes one.
const shot = (page: Page, code: string) => page.screenshot({ path: `tmp/screens/${code}.png` });

// Not built: an app's Waiting on me tab with AI steps' suggestions (Confirm, Change, Confirm the sure ones) has no
// screen in Freewheel yet, and the e2e seed runs no AI steps; the suggestions are in the kernel (src/kernel/proposals.ts,
// F16). No §9j line defers the screen.
test.skip("Lena confirms one suggested category and changes another (8h)", async ({ page }) => {
  await signIn(page, "fernwood", "lena@fernwood.dev");
  await page.getByRole("complementary").getByRole("link", { name: /^Spend/ }).click();
  await page.getByRole("link", { name: /^Expenses/ }).click();
  await page.getByRole("tab", { name: /Waiting on me/ }).click();
  await expect(page.getByText(/^18 expenses have no category\. A rule sent each one to an AI step/)).toBeVisible();
  const rows = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Confirm", exact: true }) });
  await expect(rows).toHaveCount(18);
  await expect(page.getByRole("button", { name: /^Confirm the \d+ sure ones?$/ })).toBeVisible();
  await shot(page, "8h");

  // Confirm writes the suggestion; the expense stays waiting on her for Approve or Reject, below.
  const first = rows.first();
  const title = (await first.getByRole("cell").first().textContent())!.trim();
  await first.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(rows).toHaveCount(17);
  await expect(page.getByRole("row", { name: new RegExp(`^.*${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }).first()).toBeVisible();

  // Change picks another category instead.
  const second = rows.first();
  await second.getByRole("button", { name: "Change" }).click();
  await page.getByRole("option", { name: "Other" }).click();
  await expect(rows).toHaveCount(16);
});
