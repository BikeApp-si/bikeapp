import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";
import { customizeTab, message, openCustomize as open, panel, say } from "./lib/customize.ts";

// Step 6 on its own copy of Fernwood (fernwood-6), replaying recorded AI answers in the order
// scripts/ai-record.ts recorded them (each Customize chat is one conversation):
//   Customer contracts: 6b → 6c → Apply (6d, 6e) → 6f → Add this rule → 6l → 6k
//   Hiring: 6g → 6h → Apply with these fixes (6i, 6j)
test.describe.configure({ mode: "serial" });

// Bike 1's tests/step6.ts, customize-c1.ts, customize-c2.ts and customize-c3.ts: the messages typed.
const STEP6 = {
  legal: "Contracts over $50,000 need a legal review by Lena before they’re Active. Also remind owners 90 days before the notice date.",
  draftRule: "If a contract is still in Draft 14 days after it was added, remind its owner.",
  vague: "Make sure big contracts are handled properly.",
  leo: "Add Leo Grant as a contract owner for the Northwind account.",
  hired: "Remove the Hired step. Offers should end at Offer accepted.",
};
const C1 = { salesLeads: ["Add a Companies sheet"] };
const C2 = { steps: "How can I add a company sheet? Tell me the steps.", why: "Why can't lead owners see companies?" };
const C3 = { income: "what other sheets can be added here to improve this capability?" };

const shot = (page: Page, code: string) => page.screenshot({ path: `tmp/screens/${code}.png` });
// Recorded answers come in a second.
const AI = { timeout: 30_000 };
const openCustomize = (page: Page, capability: string) => open(page, "fernwood-6", capability);

test.describe("as Wade", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, "fernwood-6", "wade@fernwood.dev");
  });

  test("Customer contracts: Legal review and the 90-day reminder, previewed then applied (6b–6e)", async ({ page }) => {
    await openCustomize(page, "Customer contracts");
    // 6b: the chat opens straight beside the text, with its chips; nothing to edit.
    await expect(page.getByText("What should change in Customer contracts?")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a legal review for big contracts" })).toBeVisible();
    // Freewheel numbers an app's versions by its own saves: the replayed seed leaves Customer contracts at version 3
    // where Bike 1's was at 4 (as F16's src/chat/customize.test.ts checks, one more than before), so each is one less.
    await expect(panel(page).getByText("Version 3 · Oct 21 by Wade")).toBeVisible();
    await expect(panel(page).getByText("Draft → Signed → Active → Renewal due → Renewed or Ended")).toBeVisible();
    await shot(page, "6b");

    // 6c: the preview, and the text as it will read.
    await say(page, STEP6.legal);
    const apply = page.getByRole("button", { name: /^Apply \d+ changes$/ });
    await expect(apply).toBeVisible(AI);
    await expect(page.getByRole("columnheader", { name: "Where" })).toBeVisible();
    await expect(panel(page).getByText("Preview of version 4")).toBeVisible();
    await expect(message(page)).toHaveAttribute("placeholder", "Reply to change the preview…");
    // V1: pictured first. What the preview changes, said once and marked where it is.
    await expect(panel(page).getByText(/^This preview adds \d new and 1 changed ?\. Nothing is live until you apply it\.$/)).toBeVisible();
    const legal = panel(page).getByRole("listitem", { name: "Legal review" });
    await expect(legal).toContainText("New");
    await expect(legal).toContainText("only for contracts over $50,000");
    await expect(legal).toContainText("waits on Lena Ortiz");
    await expect(panel(page).getByRole("row", { name: /^Contract managers/ })).toContainText("Lena Ortiz");
    await expect(panel(page).getByRole("listitem", { name: "Renewal due" })).toContainText("Changed");
    await shot(page, "v1-a-6c-picture");
    // The plain text, as it will read; the choice is kept.
    await panel(page).getByRole("radio", { name: "Text" }).click();
    await expect(panel(page).getByText(/Draft → Signed → Legal review, for contracts over \$50,000 → Active/)).toBeVisible();
    await expect(panel(page).getByText(/^90 days before a contract’s notice date/)).toBeVisible();
    await shot(page, "6c");
    await page.reload();
    await expect(panel(page).getByRole("radio", { name: "Text" })).toBeChecked();
    await panel(page).getByRole("radio", { name: "Picture" }).click();

    // 6d → 6e: Part / Status, then done at version 5.
    await apply.click();
    await expect(page.getByText("Applying the changes to Customer contracts. This takes a few seconds.")).toBeVisible();
    await expect(page.getByText("Done. Customer contracts is at version 4.")).toBeVisible(AI);
    await expect(page.getByRole("cell", { name: "Check every connection still points at something" })).toBeVisible();
    await expect(panel(page).getByText(/^Version 4 · just now by Wade$/)).toBeVisible();
    await expect(page.getByText(/… \d+ changes$/)).toBeVisible();
    await shot(page, "6e");
    // Applied: nothing marked any more, and Legal review is an ordinary step.
    await expect(panel(page).getByText(/^This preview adds/)).toHaveCount(0);
    await expect(panel(page).getByRole("listitem", { name: "Legal review" })).not.toContainText("New");
    await shot(page, "v1-b-6e-picture");
  });

  test("Customer contracts: a rule in words, its 90 days, then added at version 6 (6f)", async ({ page }) => {
    await openCustomize(page, "Customer contracts");
    await say(page, STEP6.draftRule);
    await expect(page.getByRole("button", { name: "Add this rule" })).toBeVisible(AI);
    await expect(page.getByRole("columnheader", { name: "When" })).toBeVisible();
    // The clock isn't pinned to Oct 27 any more (catalogue [~]): on the real today, the last 90 days may hold a
    // contract left in Draft (Quill Media), so it may say it would have run.
    await expect(page.getByText(/^Checked once a day, once per contract\. On your last 90 days it (wouldn't have run\.|would have run \d+ times?:)$/)).toBeVisible();
    await expect(panel(page).getByText("Preview of version 5")).toBeVisible();
    await shot(page, "6f");
    await page.getByRole("button", { name: "Add this rule" }).click();
    await expect(page.getByText("Done. Customer contracts is at version 5.")).toBeVisible(AI);
  });

  test("Customer contracts: a vague request asks which, and who owns one contract is a Data tab edit (6l, 6k)", async ({ page }) => {
    await openCustomize(page, "Customer contracts");
    const before = await page.getByRole("button").count();
    await say(page, STEP6.vague);
    // It asks back with at least two choices (its words are the AI's), and nothing changes.
    await expect.poll(() => page.getByRole("button").count(), AI).toBeGreaterThanOrEqual(before + 2);
    await expect(message(page)).toHaveAttribute("placeholder", "Reply…");
    await expect(panel(page).getByText(/^Version 5 · /)).toBeVisible();
    await shot(page, "6l");

    await say(page, STEP6.leo);
    await expect(page.getByRole("link", { name: "Open Contracts" })).toBeVisible(AI);
    await expect(panel(page).getByText(/^Version 5 · /)).toBeVisible();
    await shot(page, "6k");
  });

  test("Hiring: Hired, with its 5 candidates, becomes Offer accepted with its connection and rule (6g–6j)", async ({ page }) => {
    await openCustomize(page, "Hiring");
    await expect(panel(page).getByText("Steps: Applied → Screen → Interview → Offer → Hired or Rejected.")).toBeVisible();
    await expect(panel(page).getByText(/Offer \(money\)/)).toBeVisible();
    await expect(panel(page).getByText("Version 3 · Oct 20 by Wade")).toBeVisible();
    await shot(page, "6g");

    await say(page, STEP6.hired);
    await expect(page.getByRole("button", { name: "Apply with these fixes" })).toBeVisible(AI);
    await expect(page.getByText(/This also affects 1 connection and 1 rule/)).toBeVisible();
    await expect(page.getByText("The 5 candidates already Hired stay as they are and become Offer accepted.")).toBeVisible();
    await expect(panel(page).getByText("Steps: Applied → Screen → Interview → Offer → Offer accepted or Rejected.")).toBeVisible();
    await shot(page, "6h");

    await page.getByRole("button", { name: "Apply with these fixes" }).click();
    await expect(page.getByText("Done. Hiring is at version 4.")).toBeVisible(AI);
    await expect(page.getByText("… 1 connection and 1 rule moved to Offer accepted")).toBeVisible();
    await shot(page, "6j");
  });

});

test("Maya has no Customize tab, even by address", async ({ page }) => {
  await signIn(page, "fernwood-6", "maya@fernwood.dev");
  await page.goto(host("fernwood-6", "/home"));
  await page.getByRole("link", { name: "Hiring" }).first().click();
  await expect(customizeTab(page)).toHaveCount(0);
  // Freewheel's Customize has its own address (/a/<app>/customize) where Bike 1 had ?tab=customize.
  await page.goto(`${page.url().split("?")[0]}/customize`);
  await expect(page.getByText("How Hiring works")).toHaveCount(0);
});

// C1 on its own copy (fernwood-c1): Sales leads, where Lead owners see only their own leads, gets a Companies sheet
// from one plain message; the preview says who will see it; Rita, a lead owner, then has it beside her one lead.
test("Sales leads: a Companies sheet under a role that sees its own rows applies, and a lead owner gets it (C1)", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "fernwood-c1", "wade@fernwood.dev");
  await open(page, "fernwood-c1", "Sales leads");
  await say(page, C1.salesLeads[0]!);
  const apply = page.getByRole("button", { name: /^Apply/ });
  await expect(apply).toBeVisible(AI);
  await expect(page.getByText(/Lead owners see their own companies, by Owner\./)).toBeVisible();
  await expect(page.getByText(/needs a person column/)).toHaveCount(0);
  await shot(page, "c1-preview");
  await apply.click();
  await expect(page.getByText("Done. Sales leads is at version 2.")).toBeVisible(AI);

  // Rita, in her own browser.
  const rita = await (await page.context().browser()!.newContext()).newPage();
  await signIn(rita, "fernwood-c1", "rita@fernwood.dev");
  await rita.goto(host("fernwood-c1", "/home"));
  await rita.getByRole("link", { name: "Sales leads" }).first().click();
  await expect(rita.getByRole("link", { name: "Companies 0" })).toBeVisible();
  await expect(rita.getByRole("cell", { name: "Northwind", exact: true })).toBeVisible();
  await expect(rita.getByRole("cell", { name: "Kova", exact: true })).toHaveCount(0);
  await rita.context().close();
});

// C2 on its own copy (fernwood-c2): a question is explained and changes nothing; its suggestion, pressed, is a
// preview that applies; "why" lights the part of the text it's about.
test("Sales leads: a question is explained, its suggestion applies, and why points at the text (C2)", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "fernwood-c2", "wade@fernwood.dev");
  await open(page, "fernwood-c2", "Sales leads");

  await say(page, C2.steps);
  await expect(page.getByText("Explaining · nothing changed")).toBeVisible(AI);
  await expect(page.getByText(/^1\. /).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Apply/ })).toHaveCount(0);
  await expect(panel(page).getByText(/^Version 1 · /)).toBeVisible();
  await shot(page, "c2-steps");

  // The suggestion goes straight to the planner: a preview, then Apply.
  const suggestion = page.getByRole("button", { name: /Compan/ }).last();
  await suggestion.click();
  const apply = page.getByRole("button", { name: /^Apply/ });
  await expect(apply).toBeVisible(AI);
  await apply.click();
  await expect(page.getByText("Done. Sales leads is at version 2.")).toBeVisible(AI);

  await say(page, C2.why);
  await expect(page.getByText("Explaining · nothing changed")).toHaveCount(2, AI);
  await expect(panel(page).locator('section[aria-current="true"]')).toBeVisible();
  await shot(page, "c2-why");
});

// C3 on its own copy (fernwood-c3): Income and expenses asked what to add gets advice; its first button goes through
// to Apply; a link for what is its own capability or a report opens Home with the request filled in, unsent.
test("Income and expenses: advice, a button applied, and a request filled in on Home (C3)", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "fernwood-c3", "wade@fernwood.dev");
  await open(page, "fernwood-c3", "Income and expenses");

  await say(page, C3.income);
  await expect(page.getByText("Advice · nothing changed")).toBeVisible(AI);
  await expect(page.getByText("Where to start:")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Apply/ })).toHaveCount(0);
  await shot(page, "c3-advice");

  const ask = page.getByRole("link", { name: /in Home$/ }).first();
  const href = await ask.getAttribute("href");
  // The first change it offers, pressed: a preview, then Apply.
  // Freewheel draws a reply's buttons in a row, each in its own form (Bike 1's were a column).
  await page.getByRole("region", { name: "Income and expenses's chat" }).locator("div.flex.flex-wrap.gap-2 > form > button").first().click();
  const apply = page.getByRole("button", { name: /^Apply/ });
  await expect(apply).toBeVisible({ timeout: 90_000 });
  await apply.click();
  await expect(page.getByText("Done. Income and expenses is at version 2.")).toBeVisible(AI);

  await page.goto(host("fernwood-c3", href!));
  // Freewheel's Home box is "Message to Bike" (Bike 1's "Ask about your data").
  await expect(page.getByLabel("Message to Bike")).toHaveValue(decodeURIComponent(href!.slice("/home?ask=".length)));
});
