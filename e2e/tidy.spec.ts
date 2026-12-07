import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// Duplicates and gaps (0.7, S4). On fernwood-s4, Northwind's contract was entered twice, the second time as
// "northwind". Wade finds the pair from the app's ⋯ menu, sees what a merge does before it runs, and merges them;
// Maya can't open the page.

const SUB = "fernwood-s4";
// Skipped: Freewheel's kernel finds duplicates and merges them (src/kernel/tidy.ts), but there is no Duplicates and
// gaps page or ⋯ menu to open it from yet (no §9j line found). The copy with Northwind twice is e2e/lib/fernwood-extras.ts's
// duplicateContract, to seed as fernwood-s4 once the page exists.

test.skip("Wade finds Northwind twice in Customer contracts and merges them", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: /^Customer contracts/ }).first().click();
  await page.getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: /Duplicates and gaps/ }).click();
  const dupes = page.getByRole("region", { name: "Duplicates" });
  await expect(dupes).toContainText("Northwind · northwind");
  await expect(dupes).toContainText("Contracts · the same Customer");
  await dupes.getByRole("button", { name: "Merge northwind" }).click();
  const d = page.getByRole("dialog");
  await expect(d.getByRole("heading", { name: "Merge northwind into Northwind" })).toBeVisible();
  await expect(d).toContainText("Customer stays Northwind (not northwind)");
  await d.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Duplicates" })).toHaveCount(0);
  await page.goto(host(SUB, "/audit"));
  await expect(page.getByText(/merged/i).first()).toBeVisible();
});

// Skipped with it: with no page at all, the 404 here would pass without checking who may open it.
test.skip("Maya can't open Duplicates and gaps", async ({ browser }) => {
  const admin = await browser.newPage();
  await signIn(admin, SUB, "wade@fernwood.dev");
  await admin.goto(host(SUB, "/home"));
  const href = (await admin.getByRole("link", { name: /^Customer contracts/ }).first().getAttribute("href"))!;
  await admin.close();
  const page = await (await browser.newContext()).newPage();
  await signIn(page, SUB, "maya@fernwood.dev");
  const r = await page.goto(host(SUB, `${href.split("?")[0]}/tidy`));
  expect(r?.status()).toBe(404);
});
