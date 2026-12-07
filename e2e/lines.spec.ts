import { expect, test, type Page } from "@playwright/test";
import { tmpdir } from "node:os";
import { host, signIn } from "./helpers.ts";

// Lines in a record (0.7, S1), on fernwood-s1. Wade requests a purchase with three lines in the record panel: each
// line's Amount and the Sum under them follow as he types, and the purchase's Total is the same once created. He opens
// it again, removes a line, and the Total follows.

const SUB = "fernwood-s1";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/s1-${name}.png` });

test.describe.configure({ mode: "serial" });

async function openPurchases(page: Page) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: /^Spend/ }).first().click();
  // Purchases is Spend's first sheet.
  await expect(page.getByRole("table", { name: "Purchases" })).toBeVisible();
}

const line = (page: Page, n: number) => page.getByRole("dialog").getByRole("row", { name: `Line ${n}`, exact: true });

// Skipped: a document's lines are read only in the record panel and aren't asked when a row is added in the table
// (plan §9j F10, decided default 2; F9, decided default 5); no later §9j line builds them into a form.
test.skip("Wade requests a purchase with three lines; Amount and the Sum follow as he types", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openPurchases(page);
  await page.getByRole("button", { name: "Request a purchase" }).click();
  const form = page.getByRole("dialog", { name: "Request a purchase" });
  await form.getByLabel("What").first().fill("Studio kit");
  await form.getByRole("button", { name: "Show all questions" }).click().catch(() => {});

  const lines = form.getByRole("table", { name: "Purchase lines" });
  await expect(lines).toBeVisible();
  const items = [
    ["Camera", "2", "1200"],
    ["Tripod", "1", "150"],
    ["Microphone", "3", "80"],
  ] as const;
  for (const [i, [item, qty, price]] of items.entries()) {
    if (i > 0) await form.getByRole("button", { name: "Add a line" }).click();
    await line(page, i + 1).getByLabel("Item").fill(item);
    await line(page, i + 1).getByLabel("Quantity").fill(qty);
    await line(page, i + 1).getByLabel("Unit price").fill(price);
  }
  await expect(line(page, 1)).toContainText("$2,400");
  await expect(lines.locator("tfoot")).toContainText("$2,790");
  await shot(page, "a-new-purchase-lines");

  await form.getByRole("button", { name: "Create purchase" }).click();
  // The new purchase opens, its Total the Sum the form showed.
  const made = page.getByRole("dialog", { name: "Studio kit" });
  await expect(made.getByRole("status")).toHaveText("Purchase created.");
  await expect(made.getByText("$2,790").first()).toBeVisible();
});

// Skipped: needs the purchase the flow above adds, and lines aren't changed in Edit (plan §9j F10, decided default 2).
test.skip("the purchase reads its lines and Total; removing a line in Edit changes the Total", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openPurchases(page);
  await page.getByRole("table").first().getByText("Studio kit").click();
  const panel = page.getByRole("dialog", { name: "Studio kit" });
  await expect(panel.getByText("$2,790").first()).toBeVisible();
  await panel.getByRole("tab", { name: /^Purchase lines/ }).click();
  await expect(panel.getByRole("table", { name: "Purchase lines" }).locator("tbody tr")).toHaveCount(3);
  await shot(page, "b-purchase-lines-tab");

  await panel.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove line 2" }).click();
  await expect(page.getByRole("dialog").getByText("1 change")).toBeVisible();
  await shot(page, "c-edit-remove-line");
  await page.getByRole("dialog").getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog", { name: "Studio kit" }).getByText("$2,640").first()).toBeVisible();
});

// Skipped: lines aren't asked when a row is added (plan §9j F10, decided default 2; F9, decided default 5).
test.skip("a line missing its Item is named before anything is saved", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openPurchases(page);
  await page.getByRole("button", { name: "Request a purchase" }).click();
  const form = page.getByRole("dialog", { name: "Request a purchase" });
  await form.getByLabel("What").first().fill("Half done");
  await line(page, 1).getByLabel("Quantity").fill("1");
  await form.getByRole("button", { name: "Create purchase" }).click();
  await expect(form.getByText("Line 1: Item is needed.")).toBeVisible();
});
