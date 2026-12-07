// What the tree, ledger, dated and repeats flows share: a row of a sheet's table by its text, a cell by its column's
// header, and waiting for Customize's suggestion chips (Bike 1's suggestionsWritten), read from the flows' database.
import { expect, type Page } from "@playwright/test";
import { db } from "../helpers.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";

export const rowIn = (page: Page, table: string, name: string | RegExp) => page.getByRole("table", { name: table }).locator("tbody tr[data-row]").filter({ hasText: name });

export async function cell(page: Page, table: string, name: string | RegExp, column: string) {
  await expect(rowIn(page, table, name).first()).toBeVisible();
  const heads = await page.getByRole("table", { name: table }).locator("thead th").allInnerTexts();
  return rowIn(page, table, name).first().locator("td").nth(heads.findIndex((h) => h.trim() === column));
}

// The three chips written once after a version is saved, for the app's version now.
export async function suggestionsWritten(sub: string, app: string) {
  const sql = db();
  const S = q(schemaFor(sub));
  try {
    await expect
      .poll(
        async () =>
          (
            await sql.unsafe<{ n: number }[]>(
              `select count(*)::int as n from ${S}.customize_suggestions s join ${S}.apps a on a.id = s.app and s.version = a.version
               join ${S}.app_versions v on v.app = a.id and v.version = a.version where v.file->>'name' = $1`,
              [app],
            )
          )[0]!.n,
        { timeout: 60_000 },
      )
      .toBe(1);
  } finally {
    await sql.end();
  }
}
