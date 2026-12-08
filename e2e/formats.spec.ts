import { tmpdir } from "node:os";
import { expect, test, type Download, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// A company in India (0.5, M26) on fernwood-in: Fernwood's data in rupees with Indian grouping (12,34,567), dates as
// "14 Nov 2026", the year April to March. Fernwood itself is unchanged: every other flow checks that.
// Screenshots for approval in tmp/screens/m26-*.
const SUB = "fernwood-in";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m26-${name}.png`, fullPage: true });
const AI = { timeout: 30_000 };
const text = async (d: Download) => Buffer.concat(await (await d.createReadStream()).toArray()).toString("utf8");
// Indian grouping: the last three digits, then twos ("₹1,40,000", "₹12,34,567").
const RUPEES = /₹\d{1,2}(,\d{2})*,\d{3}/;

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("Settings shows the company's website, address, currency, numbers, dates and year", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/settings"));
  // One tab for each group (Dec 6). Freewheel: the tabs are links in the top bar, the open one marked as the page;
  // there is no Practice tab (the practice copy is deferred, plan §9j F18), and AI is every company's (F16).
  const tabs = page.getByRole("main").getByRole("navigation").getByRole("link");
  await expect(tabs).toHaveText(["Company", "Money and dates", "Admins", "MCP", "AI"]);
  await expect(tabs.filter({ hasText: "Company" })).toHaveAttribute("aria-current", "page");
  // Freewheel's choices are the browser's own lists (selects); the picked one is checked.
  const picked = (label: string) => page.getByLabel(label, { exact: true }).locator("option:checked");
  await expect(picked("Country")).toHaveText("India");
  await expect(page.getByLabel("City")).toHaveValue("Bengaluru");
  await tabs.filter({ hasText: "Money and dates" }).click();
  await page.waitForURL(host(SUB, "/settings/money"));
  await expect(picked("Currency")).toHaveText(/INR · Indian Rupee/);
  await expect(picked("Numbers")).toHaveText("12,34,567");
  await expect(picked("Dates")).toHaveText("14 Nov 2026");
  await expect(picked("Financial year")).toHaveText("April to March");
  await shot(page, "settings");

  // The website is saved when it's left, as Name is.
  await page.goto(host(SUB, "/settings"));
  await page.getByLabel("Website").fill("fernwood.in");
  const saved = page.waitForResponse((r) => r.url().includes("/settings/save") && r.request().method() === "POST");
  await page.getByLabel("Website").press("Tab");
  await saved;
  await page.goto(host(SUB, "/audit"));
  await expect(page.getByText("website — → fernwood.in").or(page.getByText(/website\s+→ fernwood\.in/)).first()).toBeVisible();
});

test("the table, a new contract, the record panel and the CSV export read in rupees and day-first dates", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  const northwind = page.getByRole("row", { name: /Northwind/ });
  await expect(northwind).toContainText("₹38,400");
  await expect(northwind).toContainText("14 Nov 2026");
  await expect(page.getByText(/^Sum ₹\d,\d{2},\d{3}$/).first()).toBeVisible();
  await shot(page, "table");

  // The money input. Freewheel: a new contract is a row of the table (F9), not a form in a dialog; the form's rupee
  // sign before the box and 12,34,567 written as it's typed are not built (no §9j line found). An amount typed in
  // Indian grouping is read as one and shown in rupees.
  await page.getByRole("button", { name: "New contract" }).first().click();
  const form = page.getByRole("row", { name: "New contract" });
  await expect(form.getByLabel("Customer")).toBeFocused();
  await form.getByLabel("Customer").fill("Meridian");
  await form.getByLabel("Value a year").fill("12,34,567");
  await shot(page, "form");
  await form.getByLabel("Value a year").press("Enter");
  await expect(page.getByRole("row", { name: /Meridian/ })).toContainText("₹12,34,567");

  await page.getByRole("cell", { name: "Northwind", exact: true }).getByRole("link").click();
  // Freewheel: the record panel is a side panel (an aside), not a dialog, and Close is a link (F10).
  const panel = page.getByRole("complementary", { name: "Northwind" });
  await expect(panel.getByText("₹38,400").first()).toBeVisible();
  await expect(panel.getByText("15 Nov 2025").first()).toBeVisible();
  await shot(page, "record");
  await panel.getByRole("link", { name: "Close" }).click();

  // Export data as CSV: amounts and dates as the screen shows them. Freewheel: "Export as CSV" is in Options.
  await page.getByRole("button", { name: "Options" }).click();
  const download = page.waitForEvent("download");
  await page.getByText("Export as CSV").click();
  const zip = await download;
  expect(zip.suggestedFilename()).toBe("customer-contracts.zip");
  const { unzipSync, strFromU8 } = await import("fflate");
  const files = unzipSync(new Uint8Array(Buffer.concat(await (await zip.createReadStream()).toArray())));
  const contracts = Object.values(files).map((f) => strFromU8(f)).find((csv) => csv.includes("Northwind"))!;
  const line = contracts.split("\n").find((l) => l.startsWith("Northwind"))!;
  expect(line).toContain('"₹38,400"');
  expect(line).toContain("15 Nov 2025");
});

// Recorded answer missing: report-sentence@1 for Run again, as in reports.spec: the flows run on the real today (the
// clock, [~] in the catalogue), so Run again's request differs from Bike 1's recording. This copy also lacks Wade's
// report chats; e2e/seeds/reports.ts's withReportChats, set in rupees, would give them. Recording it again wouldn't
// hold (the request names the day it runs, and the flow expects a 27 Oct run); it waits on a fixed day for the flows.
test.skip("a report in rupees: the chat list, the panel, CSV, PDF and Run again", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/chats"));
  await expect(page.getByRole("row", { name: /Spend by team, Q4/ }).getByRole("cell").nth(4)).toHaveText("26 Oct, 10:02");
  await page.getByRole("link", { name: "Spend by team, Q4" }).click();
  await expect(page.getByRole("row", { name: /Engineering/ }).first()).toContainText("₹60,000");
  await page.getByRole("button", { name: "Open" }).click();
  const panel = page.getByRole("dialog", { name: "Report: Spend by team, Q4" });
  await expect(panel.getByText("As of 26 Oct, 10:02. Rows have changed since.")).toBeVisible();
  await expect(panel.getByText(/^1–26 Oct 2026 · from Spend and Tools and budgets/)).toBeVisible();
  await expect(panel.getByRole("row", { name: /Engineering/ })).toContainText("₹60,000");
  await shot(page, "report-panel");

  // The CSV keeps plain numbers (11i), as for any company.
  const csv = page.waitForEvent("download");
  await panel.getByRole("link", { name: "CSV" }).click();
  expect(await text(await csv)).toContain("Total,140000,95300,44700,68%");
  const pdf = page.waitForEvent("download");
  await panel.getByRole("link", { name: "PDF" }).click();
  expect((await pdf).suggestedFilename()).toBe("Spend by team, Q4.pdf");

  await panel.getByRole("button", { name: "Run again" }).click();
  await expect(page.getByText(/^Ran again with data to/)).toBeVisible(AI);
  await expect(page.getByRole("columnheader", { name: "26 Oct" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "27 Oct" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Marketing/ }).last()).toContainText(RUPEES);
  await shot(page, "run-again");
});

// Left: the answer is AI-written (report-writer), recorded for Bike 1's Oct 27; asked on the real today the request
// differs, so there is no recorded answer (the clock, [~] in the catalogue). A new recording would miss from the next
// day on, as the request names the day; it waits on a fixed day for the flows.
test.skip("a question about this financial year runs from April", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByLabel(/Ask about your data/).fill("How much have we spent on purchases this financial year, by month?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.waitForURL(/\/home\?chat=/);
  await expect(page.getByText(/^Report · Spend/)).toBeVisible(AI);
  await page.getByRole("button", { name: "Open" }).click();
  const panel = page.getByRole("dialog");
  // The year from April 1; the kernel names the period day first.
  await expect(panel.getByText(/^1 Apr–27 Oct 2026 · from Spend/)).toBeVisible();
  await expect(panel.getByText(/₹/).first()).toBeVisible();
  // The chart's axis in lakhs (decided Nov 6).
  await expect(panel.locator("svg").getByText("₹2L", { exact: true })).toBeVisible();
  await shot(page, "this-year");
});

test("Maya can't open Settings", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  expect((await page.goto(host(SUB, "/settings")))?.status()).toBe(404);
});
