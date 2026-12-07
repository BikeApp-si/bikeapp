import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// Add one for every row of … (0.7, S2), on fernwood-s1. Wade picks three contracts and adds a renewal for each: the
// sheets that link to Contracts come first; Contacts asks for a Name it hasn't got, so every one is listed with why
// and nothing can be added; Renewals links each to its contract and takes one Notes for all; Add adds the three.
// The button is for admins; the kernel refuses anyone else (server/kernel/for-each.test.ts).

// Its own copy here (fernwood-s2): the record flows use fernwood-s1.
const SUB = "fernwood-s2";
// Skipped: Freewheel's kernel adds one row for each picked row (src/kernel/for-each.ts), but the table has no Add one
// for each button or its dialog yet (no §9j line found). fernwood-s2 is seeded once it does.
const shot = (page: Page, name: string) => page.screenshot({ path: `tmp/screens/s2-${name}.png` });

test.describe.configure({ mode: "serial" });

async function pickContracts(page: Page, n: number) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: /^Customer contracts/ }).first().click();
  const rows = page.getByRole("table", { name: "Contracts" }).locator("tbody tr[data-row]");
  await expect(rows.first()).toBeVisible();
  const titles: string[] = [];
  for (let i = 0; i < n; i++) {
    await rows.nth(i).getByRole("checkbox").check();
    titles.push((await rows.nth(i).locator("td").nth(1).innerText()).trim());
  }
  return titles;
}

test.skip("Wade adds a renewal for each of three contracts, after seeing why Contacts can't take them", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  const titles = await pickContracts(page, 3);
  await page.getByRole("button", { name: "Add one for each" }).click();
  const dialog = page.getByRole("dialog", { name: "Add one for each of 3 contracts" });
  await expect(dialog).toBeVisible();

  // Contacts links to Contracts too, and comes first by name; it needs a Name for each.
  await expect(dialog.getByRole("button", { name: "Add to" })).toContainText("Contacts · Customer contracts");
  await expect(dialog.getByLabel("Can't be added")).toContainText("Name is required.");
  await expect(dialog.getByRole("button", { name: "Add 3 contacts" })).toBeDisabled();

  await dialog.getByRole("button", { name: "Add to" }).click();
  await page.getByRole("option", { name: "Renewals · Customer contracts" }).click();
  await expect(dialog.getByText("The contract itself")).toBeVisible();
  await dialog.getByLabel("Notes").fill("Check the new price");
  await expect(dialog.getByText("3 renewals to add to Renewals, one for each contract.", { exact: false })).toBeVisible();
  await shot(page, "a-renewal-for-each");
  await dialog.getByRole("button", { name: "Add 3 renewals" }).click();
  await expect(page.getByRole("status").filter({ hasText: "3 renewals added." })).toBeVisible();

  // Each contract now has its renewal.
  await page.getByRole("link", { name: /^Renewals/ }).click();
  const renewals = page.getByRole("table", { name: "Renewals" });
  for (const t of titles) await expect(renewals.getByText(t, { exact: true }).first()).toBeVisible();
  await shot(page, "b-renewals-added");
});
