import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { SYSTEM_COLORS } from "../src/lib/system-colors.ts";
import { host, signIn } from "./helpers.ts";

// The look (0.5, L1) on fernwood-shots, which no flow changes: white with straight lines, a 56 px top bar (T1) on every
// signed-in page, full-height panels, Bike's blue; each capability's icon keeps its own colour. Screenshots for
// approval in tmp/screens/l1-*.
// Freewheel: fernwood-shots is seeded in e2e/seeds/record.ts; the screenshots go to the system's temp folder.
const SUB = "fernwood-shots";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/l1-${name}.png` });
const WHITE = "rgb(255, 255, 255)";
const BLUE = "rgb(30, 144, 255)";

// Fernwood's capabilities were added in sidebar order, so they take the set in order.
const COLOURS: [string, string][] = [
  ["Hiring", "#6D4AFF"],
  ["Onboarding", "#0284C7"],
  ["Time off", "#059669"],
  ["Spend", "#C27803"],
  ["Tools and budgets", "#EC4899"],
  ["Customer contracts", "#0D9488"],
];

// Freewheel's page panel is the <main> beside the sidebar.
async function topBar(page: Page, last: string) {
  const bar = page.locator("aside ~ main div.h-14.border-b").first();
  await expect(bar).toContainText(last);
  expect((await bar.boundingBox())?.height).toBe(56);
  expect((await bar.boundingBox())?.y).toBe(0);
}

test("each capability's icon keeps its colour, on white with a top bar on every page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  const sidebar = page.getByRole("complementary");
  for (const [name, hex] of COLOURS) await expect(sidebar.getByRole("link", { name, exact: true }).locator("svg")).toHaveAttribute("stroke", hex);
  // Bike's own pages keep their fixed colours (T1).
  await expect(sidebar.getByRole("link", { name: "Home" }).locator("svg")).toHaveAttribute("stroke", SYSTEM_COLORS.home);

  // White, and the line between the sidebar and the main panel runs the window's full height.
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(WHITE);
  const main = sidebar.locator("xpath=following-sibling::main");
  expect(await main.evaluate((e) => getComputedStyle(e).borderLeftWidth)).toBe("1px");
  expect(await main.evaluate((e) => getComputedStyle(e).borderRadius)).toBe("0px");
  expect((await main.boundingBox())?.height).toBe(900);
  expect((await sidebar.boundingBox())?.width).toBe(236);
  await topBar(page, "Home");
  await shot(page, "d-home");

  for (const [link, name] of [["People", "g-people"], ["Audit log", "f-audit-log"], ["Ontology", "ontology"], ["Settings", "settings"], ["Chats", "chats"]] as const) {
    await sidebar.getByRole("link", { name: link }).click();
    await topBar(page, link);
    await shot(page, name);
  }

  await sidebar.getByRole("link", { name: "Customer contracts" }).click();
  await expect(page.getByText(/Count 12$/)).toBeVisible();
  await topBar(page, "Customer contracts");
  // The top bar is the capability's header: its icon in its colour, no breadcrumb, Data quiet, ⋯ for admins.
  // Freewheel has no Help yet: it opens an app's tutorial, which comes with G6. Data and Customize are links in a
  // segmented control (src/web/pages/customize.tsx), the one showing marked as the current page.
  await expect(page.getByRole("button", { name: "More", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 }).locator("..").locator("svg").first()).toHaveAttribute("stroke", "#0D9488");
  await expect(page.getByText("owned by Wade Wilson")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Data", exact: true })).toHaveCSS("color", "rgb(15, 23, 43)");
  // Every table control on one line at this width (T1: the New button is in the top bar), Filter with no border.
  // Freewheel: no Sort word: sort stays on the column headers (plan §9j F10, decided default 3).
  const tops = await Promise.all([page.getByRole("button", { name: "Views" }), page.getByRole("link", { name: /^Renewals/ }), page.getByRole("link", { name: "Add a sheet" }), page.getByRole("button", { name: "Filter" }), page.getByRole("button", { name: "Options" })].map(async (l) => { const b = (await l.boundingBox())!; return b.y + b.height / 2; }));
  for (const t of tops) expect(Math.abs(t - tops[0]!)).toBeLessThanOrEqual(1);
  await expect(page.getByRole("button", { name: "Filter" })).toHaveCSS("border-top-width", "0px");
  await page.getByRole("button", { name: "Filter" }).hover();
  await expect(page.getByRole("button", { name: "Filter" })).toHaveCSS("background-color", "rgb(238, 242, 247)");
  await page.getByRole("button", { name: "Options" }).click();
  // Freewheel's Options shows Layout (Table | Board) and Group at once, as links.
  await expect(page.getByRole("link", { name: "Table", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "No grouping" })).toBeVisible();
  await shot(page, "options-menu");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await shot(page, "a-contracts");
  // For the open question on white text (plan §6): the same page with the darker blue on buttons.
  const darker = await page.addStyleTag({ content: "a.bg-primary, button.bg-primary { background-color: #1673D1 !important; }" });
  await shot(page, "a-contracts-darker-buttons");
  await darker.evaluate((e) => (e as Element).remove());

  // The record panel: 560 px, the window's full height, no shadow, nothing dimmed behind it.
  // Freewheel's panel is #panel, named by its row.
  await page.getByRole("row", { name: /Northwind/ }).first().getByText("Northwind", { exact: true }).click();
  const panel = page.locator("#panel[aria-label='Northwind']");
  await expect(panel).toBeVisible();
  expect(await panel.boundingBox()).toMatchObject({ y: 0, width: 560, height: 900 });
  expect(await panel.evaluate((e) => getComputedStyle(e).boxShadow)).toBe("none");
  expect(await panel.locator("xpath=preceding-sibling::div[1]").evaluate((e) => getComputedStyle(e).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
  await shot(page, "h-record");
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);

  const add = page.getByRole("link", { name: /New contract/ }).or(page.getByRole("button", { name: /New contract/ })).first();
  expect(await add.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(BLUE);
  await add.click();
  await shot(page, "i-new");
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Customize", exact: true }).click();
  await expect(page.getByText("How Customer contracts works")).toBeVisible();
  await topBar(page, "Customer contracts");
  await shot(page, "e-customize");

  // A short window: tables start lower than they did.
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.getByRole("link", { name: "Data", exact: true }).click();
  await expect(page.getByText(/Count 12$/)).toBeVisible();
  await shot(page, "a-contracts-short");
});

test("an employee's pages have the same frame", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await topBar(page, "Home");
  await page.getByRole("complementary").getByRole("link", { name: "Time off" }).click();
  await topBar(page, "Time off");
  // An employee has no Data or Customize. (Freewheel has no Help button yet; no §9j line.)
  await expect(page.getByRole("link", { name: "Customize", exact: true })).toHaveCount(0);
  await shot(page, "b-time-off");
  // Freewheel asks a new row's questions in the table (plan §9j F9, decided default 5), not in a 560 px panel.
  await page.getByRole("button", { name: "Request time off" }).first().click();
  await expect(page.locator("tr#new-row input, tr#new-row select").first()).toBeVisible();
  await shot(page, "j-request");
  await page.keyboard.press("Escape");
  await page.getByRole("complementary").getByRole("link", { name: "People" }).click();
  await topBar(page, "People");
});

test("the sign-in page is a box on white, with no shadow", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(host(SUB, "/login"));
  const main = page.getByRole("main");
  expect(await main.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(WHITE);
  expect(await main.locator("section").evaluate((e) => getComputedStyle(e).boxShadow)).toBe("none");
  await shot(page, "l-log-in");
});
