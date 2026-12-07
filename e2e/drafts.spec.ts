import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// What the admin types (Bike 1's tests/drafts.ts), kept apart so its recorded answer is found again.
const DRAFTS = {
  customize: "When a purchase is received, raise a draft bill from its supplier for its total, to Office expenses, at 18% GST.",
};

// Apps post to the books (0.7, A6). On fernwood-a6, with the books started, Customize on Spend writes "when a purchase
// is received, raise a draft bill" from the admin's words: the AI proposes which columns become the supplier, the line
// and the account, the kernel checks the account against the chart, and Apply saves it. On fernwood-a6r, the same rule
// has raised a draft bill for Ana's laptop: it waits in Wade's Inbox under Accounts, he puts in the supplier's number
// and posts it; Maya sees nothing of it.

// Freewheel: fernwood-a6 and fernwood-a6r are seeded by e2e/seeds/drafts.ts.
// Long enough for a live answer while recording (E2E_RECORD=1); replayed, it takes a second.
const AI = { timeout: 90_000 };

test.describe("from Customize, on fernwood-a6", () => {
  test.describe.configure({ mode: "serial", timeout: 180_000 });
  const SUB = "fernwood-a6";

  // Recorded answer missing: customize-planner@17 for this message (Freewheel's request differs from Bike 1's, whose
  // Fernwood in India carried the report history). The draft that rule raises is checked on fernwood-a6r below.
  test.skip("Wade has received purchases raise draft bills, checked against the chart, and applies it", async ({ page }) => {
    await signIn(page, SUB, "wade@fernwood.dev");
    await page.goto(host(SUB, "/home"));
    await page.getByRole("link", { name: /^Spend/ }).first().click();
    // Freewheel's Data and Customize are links (each its own address), not tabs.
    await page.getByRole("link", { name: "Customize", exact: true }).click();
    // Freewheel's Customize box is labelled "Tell Bike what to change in Spend".
    await page.getByRole("textbox", { name: /^Tell Bike what to change/ }).fill(DRAFTS.customize);
    await page.getByRole("button", { name: "Send" }).click();
    const apply = page.getByRole("button", { name: /^(Apply|Add this rule)/ });
    await expect(apply).toBeVisible(AI);
    await expect(page.getByText(/draft bill/i).first()).toBeVisible();
    await apply.click();
    await expect(page.getByText(/Done\. Spend is at version \d+\./)).toBeVisible(AI);
    // Bike 1 waited for Customize's suggestion chips here, only so a recording run kept that answer too.
  });
});

test.describe("a draft the rule raised, on fernwood-a6r", () => {
  const SUB = "fernwood-a6r";

  test("Wade finds the draft bill in his Inbox, puts in the supplier's number and posts it", async ({ page }) => {
    await signIn(page, SUB, "wade@fernwood.dev");
    await page.goto(host(SUB, "/inbox"));
    const accounts = page.getByRole("region", { name: "Accounts" });
    await expect(accounts.getByRole("link", { name: /Bill from Apple.*Check and post/ })).toContainText("₹2,832 · Spend · Laptop for Ana Ruiz");
    await accounts.getByRole("link", { name: /Bill from Apple/ }).click();
    // Freewheel opens the draft as it reads; its fields are behind Change, whose panel posts it too.
    await page.getByRole("link", { name: "Change", exact: true }).click();
    await page.getByLabel("Supplier's number").fill("AP-5521");
    await page.getByRole("button", { name: "Post" }).last().click();
    await expect(page.getByText("BILL/26-27/0001", { exact: true })).toBeVisible();
    await page.goto(host(SUB, "/inbox"));
    await expect(page.getByRole("region", { name: "Accounts" })).toHaveCount(0);
  });

  test("Maya sees no draft and no Accounts", async ({ page }) => {
    await signIn(page, SUB, "maya@fernwood.dev");
    await page.goto(host(SUB, "/inbox"));
    await expect(page.getByRole("heading", { name: "Inbox" }).or(page.getByText("To do")).first()).toBeVisible();
    await expect(page.getByRole("region", { name: "Accounts" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Accounts" })).toHaveCount(0);
  });
});
