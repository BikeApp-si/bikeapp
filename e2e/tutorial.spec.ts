import { expect, test, type Page } from "@playwright/test";
import { db, host, signIn } from "./helpers.ts";

// A tutorial for each capability (0.4, M24) on fernwood-24, where Customer contracts and Spend count as just created,
// with tutorial-writer@3's recorded answers: the card above the table until Got it, the Tutorial panel, each written
// for the reader's access (Maya nothing to approve, Lena approving and paying), and the card back after a change.
test.describe.configure({ mode: "serial" });

// Built in G6 (src/web/pages/help.tsx; its page tests in help.test.tsx). Still skipped: these flows haven't been run in
// a browser here yet, and fernwood-24 needs Customer contracts and Spend marked as just created first.

const SUB = "fernwood-24";
const shot = (page: Page, name: string) => page.screenshot({ path: `tmp/screens/m24-${name}.png` });

async function open(page: Page, capability: string) {
  await page.goto(host(SUB, "/home"));
  // The name, then the bubble when something waits ("Spend 1 waiting on you").
  await page.getByRole("complementary").getByRole("link", { name: new RegExp(`^${capability}( \\d+ waiting on you)?$`) }).click();
}

test.skip("Wade's card on a new capability, Read all, and Got it for good", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Customer contracts");
  const card = page.getByRole("region", { name: "Help: Customer contracts" });
  await expect(card).toBeVisible();
  await expect(card.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText(/Count 12$/)).toBeVisible();
  await shot(page, "c-card-new");

  await card.getByRole("button", { name: "Read all" }).click();
  const panel = page.getByRole("dialog", { name: "Customer contracts · Help" });
  await expect(panel.getByRole("listitem").first()).toContainText(/Add a (new )?contract/);
  await panel.getByRole("button", { name: "Close" }).click();

  await card.getByRole("button", { name: "Got it" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/Count 12$/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Help: Customer contracts" })).toHaveCount(0);

  // A long sheet: the card sits above the table, so it's the first thing on Spend's 23 expenses.
  await open(page, "Spend");
  await page.getByRole("link", { name: /^Expenses/ }).click();
  await expect(page.getByRole("cell", { name: "Keyboard" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Help: Spend" })).toBeVisible();
  await shot(page, "e-card-long-sheet");

  // The panel from the header, for an admin.
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Spend · Help" }).getByText("Approve purchases and expenses")).toBeVisible();
  await shot(page, "a-panel-wade");
});

test.skip("the card comes back after a change to Wade's steps, named by it, the new steps marked", async ({ page }) => {
  // As a Customize change leaves it: a newer tutorial for Wade, and the change's title.
  const sql = db();
  const [ws] = await sql`select id from workspaces where subdomain = ${SUB}`;
  const [cap] = await sql`select id from capabilities where workspace_id = ${ws!.id} and name = 'Customer contracts'`;
  const [read] = await sql`select page from tutorials where capability_id = ${cap!.id} limit 1`;
  const page0 = read!.page as { steps: unknown[] };
  const [older] = await sql`insert into tutorials (workspace_id, capability_id, version, access_hash, page, steps_hash) values (${ws!.id}, ${cap!.id}, 0, 'before', ${sql.json({ ...page0, steps: page0.steps.slice(0, 1) } as never)}, 'before') returning id`;
  await sql`update tutorial_seen set tutorial_id = ${older!.id}, steps_hash = 'before' where capability_id = ${cap!.id}`;
  await sql`update capabilities set change_title = 'Legal review step' where id = ${cap!.id}`;
  await sql.end();

  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  await open(page, "Customer contracts");
  const card = page.getByRole("region", { name: "Customer contracts has changed" });
  await expect(card).toContainText("Legal review step");
  await expect(card.getByText("New").first()).toBeVisible();
  await shot(page, "c2-card-changed");
});

test.skip("Maya's Spend tutorial has nothing to approve or pay; Lena's moves submitted expenses on", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "maya@fernwood.dev");
  await open(page, "Spend");
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const maya = page.getByRole("dialog", { name: "Spend · Help" });
  await expect(maya.getByText("Add an expense", { exact: true }).first()).toBeVisible();
  await expect(maya.getByText(/^Approve\b/)).toHaveCount(0); // a step to approve, not a row at Approved
  await shot(page, "b-panel-maya");

  const lena = await browser.newPage();
  await signIn(lena, SUB, "lena@fernwood.dev");
  await lena.goto(host(SUB, "/home"));
  await lena.getByRole("complementary").getByRole("link", { name: /^Spend( \d+ waiting on you)?$/ }).click();
  await lena.getByRole("button", { name: "Help", exact: true }).click();
  const panel = lena.getByRole("dialog", { name: "Spend · Help" });
  await expect(panel.getByText("Approve purchases and expenses")).toBeVisible();
  await lena.close();
});
