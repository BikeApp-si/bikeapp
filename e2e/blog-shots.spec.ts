import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { host, signIn, choose } from "./helpers.ts";
import { openCustomize } from "./lib/customize.ts";
import { filterBy, pickLayout, views } from "./lib/table.ts";

// The blog's screenshots (BLOG_SHOTS=1 npx playwright test e2e/blog-shots.spec.ts), taken in a 2× window straight
// into the site's files as JPEGs: the trading company (malabar-shots, e2e/seeds/trading.ts), the CBSE school
// (school-g3) and Fernwood (fernwood-shots). Skipped in the everyday runs, so the site's pictures change only on purpose.
const ON = process.env.BLOG_SHOTS === "1";
test.skip(!ON, "Blog screenshots are taken only with BLOG_SHOTS=1.");
test.use({ deviceScaleFactor: 2 });

const FILES = fileURLToPath(new URL("../src/hosted/site/files/", import.meta.url));
const shoot = async (page: Page, name: string) => {
  await page.mouse.move(0, 0);
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: `${FILES}app-${name}.jpg`, type: "jpeg", quality: 84 });
};
const openApp = async (page: Page, sub: string, app: RegExp) => {
  await page.goto(host(sub, "/home"));
  await page.getByRole("complementary").getByRole("link", { name: app }).first().click();
  await page.waitForLoadState("networkidle");
};
const sheet = async (page: Page, name: RegExp) => {
  const link = page.getByRole("main").getByRole("link", { name });
  if (await link.count()) await link.first().click();
  await page.waitForLoadState("networkidle");
};

// The trading company.
const M = "malabar-shots";
const anil = "anil@malabar.test";

test("trading: Home", async ({ page }) => {
  await signIn(page, M, anil);
  await page.goto(host(M, "/home"));
  await shoot(page, "trading-home");
});

test("trading: orders as a table and a board", async ({ page }) => {
  await signIn(page, M, anil);
  await openApp(page, M, /^Sales orders/);
  await expect(page.getByRole("cell", { name: "SO-1047", exact: true })).toBeVisible();
  await shoot(page, "trading-orders");
  await pickLayout(page, "Board");
  await shoot(page, "trading-board");
  await pickLayout(page, "Table");
});

test("trading: items with what's on hand, and the stock moves", async ({ page }) => {
  await signIn(page, M, anil);
  await openApp(page, M, /^Stock/);
  await expect(page.getByRole("cell", { name: "Wall mixer", exact: true })).toBeVisible();
  await shoot(page, "trading-items");
  await sheet(page, /^Stock moves/);
  await shoot(page, "trading-moves");
});

test("trading: a stock move that would go below zero is refused", async ({ page }) => {
  await signIn(page, M, "fathima@malabar.test");
  await openApp(page, M, /^Stock/);
  await sheet(page, /^Stock moves/);
  await page.getByRole("button", { name: "Record a stock move" }).first().click();
  const form = page.getByRole("row", { name: "New stock move" });
  await form.getByLabel("Entry", { exact: true }).fill("Out for SO-1051");
  await choose(form.getByLabel("Item", { exact: true }), "Wall mixer");
  await form.getByLabel("Quantity", { exact: true }).fill("-20");
  await form.getByLabel("Quantity", { exact: true }).press("Enter");
  await page.waitForTimeout(800);
  await shoot(page, "trading-below-zero");
});

test("trading: the Sales dashboard", async ({ page }) => {
  await signIn(page, M, anil);
  await page.goto(host(M, "/dashboards"));
  await page.getByRole("link", { name: "Sales", exact: true }).first().click();
  await expect(page.getByText("Open orders by status")).toBeVisible();
  await shoot(page, "trading-dashboard");
});

test("trading: Suresh's own orders only", async ({ page }) => {
  await signIn(page, M, "suresh@malabar.test");
  await openApp(page, M, /^Sales orders/);
  await expect(page.getByRole("cell", { name: "SO-1047", exact: true })).toHaveCount(0);
  await shoot(page, "trading-suresh");
});

test("trading: Fathima's Inbox", async ({ page }) => {
  await signIn(page, M, "fathima@malabar.test");
  await page.goto(host(M, "/inbox"));
  await shoot(page, "trading-fathima-inbox");
});

test("trading: Deepa's Inbox with the draft invoice", async ({ page }) => {
  await signIn(page, M, "deepa@malabar.test");
  await page.goto(host(M, "/inbox"));
  await expect(page.getByText(/Invoice to Coimbatore Kitchen World/).first()).toBeVisible();
  await shoot(page, "trading-draft");
});

test("trading: sales, an invoice with IGST, and November's GST figures", async ({ page }) => {
  await signIn(page, M, "deepa@malabar.test");
  await page.goto(host(M, "/accounts/sales"));
  await shoot(page, "trading-sales");
  await page.getByText("INV/26-27/0002").first().click();
  await expect(page.getByText(/IGST/).first()).toBeVisible();
  await shoot(page, "trading-invoice");
  await page.goto(host(M, "/accounts/statements/tax?from=2026-11-01&to=2026-11-30"));
  await expect(page.getByText(/GSTR-3B/).first()).toBeVisible();
  await shoot(page, "trading-gst");
});

test("trading: Customize beside Sales orders", async ({ page }) => {
  await signIn(page, M, anil);
  await openCustomize(page, M, "Sales orders");
  await shoot(page, "trading-customize");
});

// The school.
const G = "school-g3";

test("school: Home for the principal", async ({ page }) => {
  await signIn(page, G, "meera@greenfield.test");
  await page.goto(host(G, "/home"));
  await shoot(page, "school-home");
});

test("school: fee cards for the accountant", async ({ page }) => {
  await signIn(page, G, "sunita@greenfield.test");
  await openApp(page, G, /^Fees/);
  await sheet(page, /^Fee cards/);
  await expect(page.getByRole("cell", { name: "Riya Iyer" }).first()).toBeVisible();
  await shoot(page, "school-fees");
});

test("school: admissions for the office", async ({ page }) => {
  await signIn(page, G, "rahul@greenfield.test");
  await openApp(page, G, /^Admissions/);
  await sheet(page, /^Applications/);
  await page.getByRole("cell", { name: "Aarav Sharma", exact: true }).getByRole("link").click();
  await expect(page.locator("aside#panel")).toBeVisible();
  await shoot(page, "school-admission");
});

test("school: students for the office", async ({ page }) => {
  await signIn(page, G, "rahul@greenfield.test");
  await openApp(page, G, /^Classes and students/);
  await sheet(page, /^Students/);
  await shoot(page, "school-students");
});

test("school: an absence waits on the class teacher", async ({ page }) => {
  await signIn(page, G, "kavya@greenfield.test");
  await page.goto(host(G, "/home"));
  await page.getByRole("link", { name: "Attendance" }).first().click();
  await page.getByRole("button", { name: "Mark an absence" }).first().click();
  const form = page.getByRole("row", { name: "New absence" });
  await choose(form.getByLabel("Student", { exact: true }), "Riya Iyer");
  await choose(form.getByLabel("Section", { exact: true }), "6 A");
  await form.getByLabel("Section", { exact: true }).press("Enter");
  await expect(form.getByLabel("Section", { exact: true })).toHaveCount(0);
  await page.goto(host(G, "/inbox"));
  await expect(page.getByRole("link", { name: /Riya Iyer · Call the parents/ })).toBeVisible();
  await shoot(page, "school-inbox");
});

test("school: Customize beside Fees", async ({ page }) => {
  await signIn(page, G, "meera@greenfield.test");
  await openCustomize(page, G, "Fees");
  await shoot(page, "school-customize");
});

// Fernwood, for the feature posts.
const F = "fernwood-shots";
const wade = "wade@fernwood.dev";

test("fernwood: the Inbox, its three tabs", async ({ page }) => {
  await signIn(page, F, "lena@fernwood.dev");
  await page.goto(host(F, "/inbox"));
  await shoot(page, "inbox-todo");
  await page.getByRole("link", { name: /^Updates/ }).first().click();
  await page.waitForLoadState("networkidle");
  await shoot(page, "inbox-updates");
});

test("fernwood: Waiting on others, for Maya", async ({ page }) => {
  await signIn(page, F, "maya@fernwood.dev");
  await page.goto(host(F, "/inbox"));
  await page.getByRole("link", { name: /^Waiting on others/ }).first().click();
  await page.waitForLoadState("networkidle");
  await shoot(page, "inbox-others");
});

test("fernwood: the Filter menu, grouping and a saved view", async ({ page }) => {
  await signIn(page, F, wade);
  await page.goto(host(F, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await page.getByRole("button", { name: "Filter" }).click();
  await expect(page.getByRole("menu").filter({ visible: true })).toBeVisible();
  await shoot(page, "filter-menu");
  await page.keyboard.press("Escape");
  await filterBy(page, "Status", "Active");
  await views(page).click();
  await page.getByRole("button", { name: "Save view…" }).click();
  await page.getByLabel("Name of the view").fill("Active contracts");
  await shoot(page, "save-view");
  await page.keyboard.press("Escape");
});

test("fernwood: grouped by owner, with subtotals", async ({ page }) => {
  await signIn(page, F, wade);
  await page.goto(host(F, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await page.getByRole("button", { name: "Options" }).click();
  const menu = page.getByRole("menu").filter({ visible: true });
  await menu.getByRole("link", { name: /Owner/ }).first().click();
  await page.waitForLoadState("networkidle");
  await shoot(page, "grouped");
});

test("fernwood: Settings › Practice", async ({ page }) => {
  await signIn(page, F, wade);
  await page.goto(host(F, "/settings"));
  await page.getByRole("link", { name: "Practice", exact: true }).first().click();
  await page.waitForLoadState("networkidle");
  await shoot(page, "practice");
});

test("fernwood: a practice copy, made", async ({ page }) => {
  await signIn(page, F, wade);
  await page.goto(host(F, "/settings"));
  await page.getByRole("link", { name: "Practice", exact: true }).first().click();
  await page.getByRole("button", { name: "Make a practice copy" }).click();
  await page.waitForURL(/practice/, { timeout: 60_000 });
  await page.waitForLoadState("networkidle");
  // The copy's own Settings say what it is and when it goes.
  await page.goto(new URL("/settings", page.url()).toString());
  await page.getByRole("link", { name: "Practice", exact: true }).first().click();
  await page.waitForLoadState("networkidle");
  await shoot(page, "practice-copy");
  // And the company's own Settings list it.
  await page.goto(host(F, "/settings"));
  await page.getByRole("link", { name: "Practice", exact: true }).first().click();
  await page.waitForLoadState("networkidle");
  await shoot(page, "practice-listed");
});

test("fernwood: the Ontology's versions", async ({ page }) => {
  await signIn(page, F, wade);
  await page.goto(host(F, "/ontology"));
  await page.waitForLoadState("networkidle");
  await page.mouse.wheel(0, 1400);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${FILES}app-ontology-lower.jpg`, type: "jpeg", quality: 84 });
});

test("fernwood: Customize's who can see and do what", async ({ page }) => {
  await signIn(page, F, wade);
  await openCustomize(page, F, "Time off");
  await shoot(page, "customize-timeoff");
});

test("fernwood: dashboards list", async ({ page }) => {
  await signIn(page, M, anil);
  await page.goto(host(M, "/dashboards/new"));
  await page.waitForLoadState("networkidle");
  await shoot(page, "dashboard-new");
});

