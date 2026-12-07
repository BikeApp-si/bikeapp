import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";
import { customizeTab, panel as customizePanel } from "./lib/customize.ts";

// Bike 1's tests/company.ts: the message typed.
const COMPANY = { policy: "Expenses and contracts over $10,000 need Lena's approval" };

// The Company rules tab (0.2, M14) on its own copy of Fernwood (fernwood-14), replaying the answer recorded for the
// policy (scripts/ai-record.ts): written in the tab, previewed with where it applies and a warning, applied, then
// listed on the right and, read-only, in Spend's Customize text. Changing and removing it are replayed in
// server/chat/company-rules.test.ts (the recorded conversation goes on from here). Maya gets no Ontology page.

const AI = { timeout: 30_000 };
// Freewheel: the rules beside the chat are a side panel named Company rules; Spend's Customize text is its own panel.
const panel = (page: Page) => page.getByRole("complementary", { name: "Company rules" });

test("Wade writes a company rule, sees where it applies and the warning, and applies it", async ({ page }) => {
  await signIn(page, "fernwood-14", "wade@fernwood.dev");
  // Straight to the tab: the Ontology tab itself would start writing the Ontology again.
  await page.goto(host("fernwood-14", "/ontology?tab=rules"));
  // Freewheel: Ontology | Company rules is a segmented control of links (the open one aria-current), not tabs.
  await expect(page.getByRole("navigation", { name: "Ontology or Company rules" }).getByRole("link", { name: "Company rules" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("What should every app follow?")).toBeVisible();
  await expect(panel(page).getByText("No company rules yet")).toBeVisible();

  await page.getByLabel("Message").fill(COMPANY.policy);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("cell", { name: "Spend · Expenses" })).toBeVisible(AI);
  await expect(page.getByRole("cell", { name: "Customer contracts · Contracts" })).toBeVisible();
  await expect(page.getByText(/Lena can't see Customer contracts/)).toBeVisible();
  await expect(panel(page).getByText("Preview · not live yet")).toBeVisible();
  await page.screenshot({ path: "tmp/screens/company-rules-preview-live.png" });

  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("Done. Company rules are at version 1.")).toBeVisible(AI);
  await expect(panel(page).getByText(/Applies to: Spend · Expenses, Customer contracts · Contracts/)).toBeVisible();
  await expect(panel(page).getByText(/^Version 1 · /)).toBeVisible();

  // Spend's Customize text lists it, read-only.
  await page.goto(host("fernwood-14", "/home"));
  await page.getByRole("link", { name: "Spend" }).first().click();
  await customizeTab(page).click();
  // Freewheel: Customize opens on the picture, which doesn't list company rules; the text does.
  await customizePanel(page).getByRole("radio", { name: "Text" }).click();
  await expect(customizePanel(page).getByText("Company rules that apply here")).toBeVisible();
  await expect(customizePanel(page).getByText("Changed in Ontology › Company rules.")).toBeVisible();
});

test("Maya has no Ontology page, so no Company rules tab", async ({ page }) => {
  await signIn(page, "fernwood-14", "maya@fernwood.dev");
  const res = await page.goto(host("fernwood-14", "/ontology?tab=rules"));
  expect(res?.status()).toBe(404);
});
