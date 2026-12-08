import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// 7c: a new contract started from its signed PDF. An AI step (prompt 5's form mode, a recorded answer) fills
// the fields; Wade checks them. Nothing is saved: he cancels, so the later flows find Fernwood's 12 contracts.
const shot = (page: Page, code: string) => page.screenshot({ path: `tmp/screens/${code}.png` });

// Skipped: file uploads on rows are built, but a new row is added in the table (plan §9j F9, decided default 5), with
// no 7c form and no "Drop the signed contract" box; the reading itself is in src/ai-step/read-into-form.ts, not yet on
// a screen (no §9j line found).
test.skip("dropping the signed contract fills the new contract's fields to check (7c)", async ({ page }) => {
  await signIn(page, "fernwood", "wade@fernwood.dev");
  await page.goto(host("fernwood", "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await page.getByRole("button", { name: "New contract" }).first().click();
  await expect(page.getByText("Drop the signed contract")).toBeVisible();
  await expect(page.getByText("An AI step fills the fields below. You check them before creating.")).toBeVisible();
  await shot(page, "7c");

  await page.getByLabel("Drop the signed contract").setInputFiles("test/files/Juniper Health signed contract.pdf");
  await expect(page.getByLabel("Customer")).toHaveValue("Juniper Health", { timeout: 15_000 });
  await expect(page.getByLabel("Value a year")).toHaveValue(/42,000/);
  await expect(page.getByLabel("Start")).toHaveValue(/Nov 1, 2026/);
  await expect(page.getByText("Juniper Health signed contract.pdf")).toBeVisible();
  await shot(page, "7c-filled");

  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("cell", { name: "Juniper Health" })).toHaveCount(0);
});
