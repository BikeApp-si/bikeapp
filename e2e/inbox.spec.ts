import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// The Inbox (0.5, M31; m31-a to m31-e): To do, Waiting on others and Updates, on its own copy of Fernwood.
test.describe.configure({ mode: "serial" });

const WS = "fernwood-31";
const inboxLink = (page: Page) => page.getByRole("link", { name: /^Inbox/ });
// Freewheel: To do | Waiting on others | Updates is a segmented control of links (the open one aria-current), not
// tabs; an item opens its row's record panel, a side panel named by the row (as in record.spec.ts), not a dialog.
const tab = (page: Page, name: string | RegExp) => page.getByRole("navigation", { name: "Inbox" }).getByRole("link", { name });
const recordPanel = (page: Page, name: string) => page.locator("aside#panel").and(page.getByRole("complementary", { name, exact: true }));
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m31-${name}.png` });

test("Priya's To do lists her 3 items, and one opens its row (m31-a)", async ({ page }) => {
  await signIn(page, WS, "priya@fernwood.dev");
  await expect(inboxLink(page).getByLabel(/waiting on you/)).toHaveText("3");
  await inboxLink(page).click();
  await expect(page.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();
  await expect(tab(page, "To do 3")).toHaveAttribute("aria-current", "page");
  const hiring = page.getByRole("region", { name: "Hiring" });
  await expect(hiring.getByRole("link")).toHaveCount(2);
  await expect(hiring.getByRole("link", { name: /Tom Weiss · Your scorecard/ })).toBeVisible();
  await expect(hiring.getByRole("link", { name: /Sam Okafor · Send the offer/ })).toBeVisible();
  await shot(page, "built-a-todo");
  await page.getByRole("region", { name: "Time off" }).getByRole("link", { name: /Maya Chen · Approve or decline/ }).click();
  await expect(recordPanel(page, "Maya Chen")).toBeVisible();
});

test("Maya's request waits on Priya; once Priya approves, Maya's Updates say so as new, then not (m31-b, m31-d)", async ({ page, browser }) => {
  await signIn(page, WS, "maya@fernwood.dev");
  await page.goto(host(WS, "/inbox?tab=waiting"));
  await expect(tab(page, "Waiting on others 1")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: /Maya Chen · Time off.*Waits on Priya Nair · Approve or decline/ })).toBeVisible();
  await shot(page, "built-d-waiting");

  // Priya approves from her To do.
  const priya = await browser.newPage();
  await signIn(priya, WS, "priya@fernwood.dev");
  await inboxLink(priya).click();
  await priya.getByRole("link", { name: /Maya Chen · Approve or decline/ }).click();
  const panel = recordPanel(priya, "Maya Chen");
  await panel.getByRole("button", { name: "Approve" }).click();
  await expect(panel.getByText("Approved", { exact: true })).toBeVisible();
  await priya.close();

  await tab(page, /^Waiting on others/).click();
  await expect(page.getByText("Nothing you sent waits on anyone.")).toBeVisible();
  await shot(page, "built-e-empty");
  await tab(page, /^Updates/).click();
  const approved = page.getByRole("link", { name: /Maya Chen · Time off.*Priya Nair · Moved from Submitted to Approved/ });
  await expect(approved).toBeVisible();
  await expect(approved.getByLabel("New")).toBeVisible();
  await shot(page, "built-b-updates");
  // Never her own changes.
  await expect(page.getByRole("link", { name: /Maya Chen · (Created|Moved)/ })).toHaveCount(0);
  // Seen once: next time nothing is new.
  await expect(async () => {
    await page.reload();
    await expect(page.getByLabel("New")).toHaveCount(0, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(tab(page, "Updates")).toBeVisible();
});

test("Wade's Updates read a rule's own sentence, as admins read it (m31-c)", async ({ page }) => {
  await signIn(page, WS, "wade@fernwood.dev");
  await page.goto(host(WS, "/inbox?tab=updates"));
  await expect(page.getByRole("link", { name: /A rule · “/ }).first()).toBeVisible();
  await shot(page, "built-c-updates-admin");
});
