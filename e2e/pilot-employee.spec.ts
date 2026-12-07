import { expect, test, type Page } from "@playwright/test";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";
import { db, host, signIn } from "./helpers.ts";

// The employee's pilot day, on its own copy of Fernwood (fernwood-pilot): Maya signs in by email code and
// asks for time off; Priya signs in, finds it waiting on her with its bubble, and approves; Maya sees it
// approved, and the Audit log has every step. Maya can't reach admins' pages or a capability hidden from her.
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-pilot";
const bubble = (page: Page, cap: string) => page.getByRole("link", { name: new RegExp(`^${cap}`) }).getByLabel(/waiting on you/);
let contracts = "";

test.beforeAll(async () => {
  // Freewheel keeps a company's apps in its own schema, each app file naming the app.
  const sql = db();
  const [c] = await sql.unsafe<{ id: string }[]>(`select a.id from ${q(schemaFor(SUB))}.apps a join ${q(schemaFor(SUB))}.app_versions v on v.app = a.id and v.version = a.version where v.file ->> 'name' = 'Customer contracts'`);
  contracts = String(c!.id);
  await sql.end();
});

test("Maya asks for time off, Priya approves it, Maya sees it approved", async ({ page, browser }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  // An employee's Home: her own work. Anyone may start a chat since Dec 6 (plan §9j F9, "tasks through chat for every
  // person"), so Maya's Home has the message box too.
  await expect(page.getByLabel("Message to Bike")).toBeVisible();
  await page.getByRole("link", { name: /^Time off/ }).click();
  // Freewheel adds a row in the table (plan §9j F9: "a new row added in the table"): its required questions (Type, From,
  // To) are asked in the row and Enter adds it, so there is no note and no "It goes to Priya Nair, your manager" line.
  await page.getByRole("button", { name: "Request time off" }).first().click();
  const form = page.getByRole("row", { name: "New request" });
  if (await form.getByLabel("Who").count()) await form.getByLabel("Who").selectOption({ label: "Maya Chen" });
  await form.getByLabel("Type").selectOption({ label: "Vacation" });
  await form.getByLabel("From").fill("Dec 7, 2026");
  await form.getByLabel("To").fill("Dec 9, 2026");
  await form.getByLabel("To").press("Enter");
  await expect(page.getByRole("row", { name: /Dec 7.*Dec 9, 2026.*3.*Submitted/ })).toBeVisible();

  const priya = await browser.newPage();
  await signIn(priya, SUB, "priya@fernwood.dev");
  await expect(bubble(priya, "Time off")).toHaveText("2");
  // An app has no Waiting on me tab in Freewheel (no §9j line found): Priya opens Maya's request from the table.
  await priya.getByRole("link", { name: /^Time off/ }).click();
  // The record panel is a side panel named by its row (an aside), not a dialog.
  const panel = priya.locator("aside#panel").and(priya.getByRole("complementary", { name: "Maya Chen", exact: true }));
  await expect(async () => {
    if (!(await panel.isVisible())) await priya.getByRole("row", { name: /Dec 7.*Dec 9, 2026/ }).getByRole("link").first().click();
    await expect(panel).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await panel.getByRole("button", { name: "Approve" }).click();
  await expect(panel.getByText("Approved", { exact: true })).toBeVisible();
  // Freewheel's sidebar isn't redrawn by live updates, so its bubble counts again on the next page (Bike 1: at once).
  await priya.reload();
  await expect(bubble(priya, "Time off")).toHaveText("1");
  await priya.close();

  await page.reload();
  await expect(page.getByRole("row", { name: /Dec 7.*Dec 9, 2026.*Approved/ })).toBeVisible();
});

test("the Audit log has the request, the wait and Priya's approval", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/audit"));
  await page.getByLabel("Search the log").fill("priya@fernwood.dev");
  await expect(page.getByRole("row", { name: /priya@fernwood\.dev.*Time off/ }).first()).toBeVisible();
  await page.getByLabel("Search the log").fill("maya@fernwood.dev");
  await expect(page.getByRole("row", { name: /maya@fernwood\.dev.*Time off.*row\.created/ }).first()).toBeVisible();
});

test("Maya can't reach admins' pages or a capability hidden from her", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  // Chats is everyone's since Dec 6 (anyone may start a chat, plan §9j F9 decision 2), so it isn't refused here.
  // An app is at /a/<id> in Freewheel (Bike 1: /c/<id>).
  for (const path of ["/audit", "/ontology", "/settings", `/a/${contracts}`]) {
    const res = await page.goto(host(SUB, path));
    expect(res!.status(), path).toBe(404);
  }
  await expect(page.getByRole("link", { name: /^Customer contracts/ })).toHaveCount(0);
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: /^Time off/ }).click();
  await expect(page.getByRole("tab", { name: "Customize" })).toHaveCount(0);
});
