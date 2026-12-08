import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { STEP5 } from "../test/step5.ts";
import { host, signIn } from "./helpers.ts";

const FILES = path.join(import.meta.dirname, "..", "test", "files");

// Freewheel: fernwood-new is seeded by e2e/seeds/step5.ts.
// Step 5 on Fernwood before Step 5 (fernwood-new), replaying recorded AI answers (scripts/ai-record.ts records
// them in this same order, since each request carries the capabilities that exist then):
//   A. Customer contracts planned, then tweaked with the contract policy (5a–5f); not created.
//   B. Customer contracts planned again, its CSV checked, created with the 12 rows (5c, 5d, 5g, 5h).
//   C. Supplier bills with its Also changes, previewed and created (5j, 5k); empty, it is 5i.
//   D. Customers, whose second change needs a data move: Go ahead without it (5l).
test.describe.configure({ mode: "serial" });

const shot = (page: Page, code: string) => page.screenshot({ path: `tmp/screens/${code}.png` });
// Longer while recording live (E2E_RECORD=1); replayed, an answer takes a second.
const AI = { timeout: process.env.E2E_RECORD ? 90_000 : 30_000 };
// Freewheel shows a plan whole in the chat (F16), not as a card whose Preview opens a side panel: a version's card is
// found by its "vN of M" line, and the panel's checks are made on it (no §9j line found for the difference).
const planCard = (page: Page, version: RegExp) => page.getByText(version).locator("xpath=ancestor::div[contains(@class,'rounded-[10px]')][1]");

async function newChat(page: Page, text: string, files: string[] = []) {
  await page.goto(host("fernwood-new", "/home"));
  if (files.length) {
    await page.locator('input[type="file"]').setInputFiles(files);
    for (const f of files) await expect(page.getByRole("button", { name: `Remove ${f.split("/").pop()}` })).toBeVisible();
  }
  // Freewheel's box is labelled "Message to Bike" (Bike 1's was its placeholder).
  await page.getByLabel("Message to Bike").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await page.waitForURL(/\/home\?chat=/);
}

async function reply(page: Page, text: string, files: string[] = []) {
  if (files.length) {
    await page.locator('input[type="file"]').setInputFiles(files);
    for (const f of files) await expect(page.getByRole("button", { name: `Remove ${f.split("/").pop()}` })).toBeVisible();
  }
  await page.getByLabel("Message").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

test.beforeEach(async ({ page }) => {
  await signIn(page, "fernwood-new", "wade@fernwood.dev");
});

test("A: a plan, tweaked with a reply and the contract policy (5a–5f)", async ({ page }) => {
  await page.getByLabel("Message to Bike").fill(STEP5.contracts);
  await shot(page, "5a");
  await page.getByRole("button", { name: "Send" }).click();
  await page.waitForURL(/\/home\?chat=/);
  await expect(page.getByText("Working on it.").or(page.getByText(/^None of your 5 apps/)).first()).toBeVisible();
  await expect(page.getByText(/^None of your 5 apps track (customer )?contracts/)).toBeVisible(AI);

  await reply(page, STEP5.tweak, [`${FILES}/Fernwood-contract-policy.pdf`]);
  // Bike 1's "Replaced by v2" on the first card: here the first plan is kept as "v1 of 2".
  await expect(page.getByText(/^v1 of 2 · /)).toBeVisible(AI);
  await expect(page.getByText(/\b3 pages\b/).first()).toBeVisible();
  await shot(page, "5e");
  const panel = planCard(page, /^v2 of 2 · /);
  await expect(panel.getByText(/^v2 of 2 · 1 sheet/)).toBeVisible();
  await expect(panel.getByText(/Notice \(days: 90 (for|if Tier is) Enterprise/)).toBeVisible();
  await expect(panel.getByText(/Legal review/).first()).toBeVisible(); // the policy's legal review is in v2
  await shot(page, "5f");
});

test("B: Customer contracts, previewed, its CSV checked, created with 12 rows (5c, 5d, 5g, 5h)", async ({ page }) => {
  await newChat(page, STEP5.contracts);
  await expect(page.getByText(/^None of your 5 apps track (customer )?contracts/)).toBeVisible(AI);
  await shot(page, "5c");
  // The plan is in the chat (planCard above): not created yet, so it waits on Create.
  const panel = planCard(page, /1 sheet, 5 steps/);
  await expect(page.getByRole("button", { name: "Create Customer contracts", exact: true })).toBeVisible();
  await expect(panel.getByText("Draft → Signed → Active → Renewal due → Renewed or Ended")).toBeVisible();
  await shot(page, "5d");

  await reply(page, STEP5.importNote, [`${FILES}/contracts.csv`]);
  await expect(page.getByText("I checked contracts.csv.")).toBeVisible(AI);
  await expect(page.getByText("CSV · 12 rows · 9 columns")).toBeVisible();
  // Freewheel lists the rows that need a check as lines of the import card, not as a table's rows.
  const check = (row: RegExp) => page.locator("div.flex").filter({ hasText: row }).last();
  await expect(check(/^Brightline.*J\. Bell.*Set the owner to you$/)).toBeVisible();
  await expect(check(/^Sable Analytics.*No renewal date.*Set Renews on to Start \+ 1 year$/)).toBeVisible();
  await shot(page, "5g");

  await page.getByRole("button", { name: "Create and import 12 contracts" }).click();
  await expect(page.getByText("Creating Customer contracts.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open Customer contracts" })).toBeVisible(AI);
  await shot(page, "5h");
  await page.getByRole("link", { name: "Open Customer contracts" }).click();
  await expect(page.getByRole("heading", { level: 1 }).filter({ hasText: "Customer contracts" })).toBeVisible();
  await expect(page.getByRole("row", { name: "Count 12 Sum $296,400" })).toBeVisible();
});

test("C: Supplier bills with its Also changes, previewed and created; Budgets gets Spent; empty, it is 5i (5j, 5k, 5i)", async ({ page }) => {
  if (process.env.E2E_RECORD) test.setTimeout(240_000); // a live plan and Create take minutes
  await newChat(page, STEP5.bills, [`${FILES}/Purchasing policy.pdf`]);
  await expect(page.getByText("None of your 6 apps track supplier bills")).toBeVisible(AI);
  await expect(page.getByText(/To work, it needs \d+ changes? in what you already have:/)).toBeVisible();
  await shot(page, "5j");
  // The plan is in the chat (planCard above), with what Bike 1's panel showed.
  const panel = planCard(page, /^2 sheets, /);
  await expect(page.getByText("Also changes.", { exact: true })).toBeVisible();
  await expect(panel.getByText(/^Tools and budgets › Budgets: a new Spent column\.$/)).toBeVisible();
  await shot(page, "5k");

  await page.getByRole("button", { name: /^Create Supplier bills and the \d+ changes?$/ }).click();
  await expect(page.getByRole("link", { name: "Open Supplier bills" })).toBeVisible(AI);
  await page.getByRole("link", { name: "Open Supplier bills" }).click();
  // 5i's empty page ("Supplier bills is ready", "No bills yet.") isn't built in Freewheel (plan §9j F18's list of screen
  // parts not built names 5i's header line; no line for its empty state): the app opens on its empty sheet instead.
  await expect(page.getByRole("heading", { level: 1 }).filter({ hasText: "Supplier bills" })).toBeVisible();
  await expect(page.getByRole("row", { name: "Count 0" })).toBeVisible();
  await shot(page, "5i");
  // Budgets now has Spent, and each capability changed has its Audit entry.
  const tools = await page.getByRole("link", { name: /^Tools and budgets/ }).getAttribute("href");
  await page.goto(host("fernwood-new", `${tools}?sheet=budgets`));
  await expect(page.getByRole("columnheader", { name: "Spent" })).toBeVisible();
  await page.goto(host("fernwood-new", "/audit"));
  await expect(page.getByRole("row", { name: /changeset\.applied.*Spend|Spend.*changeset\.applied/ }).first()).toBeVisible();
  await expect(page.getByRole("row", { name: /changeset\.applied.*Tools and budgets|Tools and budgets.*changeset\.applied/ }).first()).toBeVisible();
});

test("D: Customers is made from the names typed on contracts, and each contract is linked to it (5l, M27: m27-c)", async ({ page }) => {
  // A live plan takes minutes; replayed, two 30 s waits need more than the default 30 s on a slow runner (Deploy, Nov 7).
  test.setTimeout(process.env.E2E_RECORD ? 240_000 : 90_000);
  await newChat(page, STEP5.customers);
  await expect(page.getByText("This moves data.")).toBeVisible(AI);
  await expect(page.getByText(/Customers starts with one row for each customer typed on your 12 contracts/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Go ahead without it" })).toHaveCount(0);
  await shot(page, "5l");
  await page.getByRole("button", { name: /^Create Customers and the/ }).click();
  await expect(page.getByRole("link", { name: "Open Customers" })).toBeVisible(AI);
  await page.getByRole("link", { name: "Open Customers" }).click();
  await expect(page.getByRole("row", { name: /Northwind/ }).first()).toBeVisible();
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await expect(page.getByRole("columnheader", { name: "Customer, as typed" })).toBeVisible();
});

test("Maya, not an admin, has no chat on Home and can't open one", async ({ page, browser }) => {
  const chatUrl = page.url();
  const maya = await browser.newPage();
  await signIn(maya, "fernwood-new", "maya@fernwood.dev");
  // Anyone may start a chat since Dec 6 (plan §9j F9; catalogue [~]): Maya has the box on Home, but not Wade's chats.
  await expect(maya.getByLabel("Message to Bike")).toHaveCount(1);
  // A chat that isn't hers is answered as not found (Freewheel opens only the person's own chats on Home).
  expect((await maya.goto(host("fernwood-new", "/home?chat=00000000-0000-4000-8000-000000000000")))!.status()).toBe(404);
  await maya.goto(host("fernwood-new", "/home"));
  await expect(maya.getByText(/Good (morning|afternoon|evening), Maya/)).toBeVisible();
  expect(chatUrl).toContain("/home");
});
