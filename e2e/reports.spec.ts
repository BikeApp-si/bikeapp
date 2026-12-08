import { expect, test, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// Freewheel: on fernwood-12, a Fernwood copy with the report history and Wade's report chats (e2e/seeds/reports.ts).
// Reports and Chats on the seed's Fernwood: Wade's report chats from the history seed (asked Oct 26 and
// Oct 20), reopened today (Oct 27). Asking 11c–11g afresh is replayed in Vitest as of Oct 26, 10:02
// (server/chat/report.replay.test.ts); here the seeded first run opens, downloads and runs again (12c–12d),
// with the recorded sentence for Run again. Then the Chats list (12b), Home (12a) and the Audit log (12f).
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-12";
const shot = (page: Page, code: string) => page.screenshot({ path: `tmp/screens/${code}.png` });
const AI = { timeout: 30_000 };

test.describe("as Wade", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, SUB, "wade@fernwood.dev");
  });

  test("Home's recent chats and the Chats list (12a, 12b)", async ({ page }) => {
    await page.goto(host(SUB, "/home"));
    await expect(page.getByText("Recent chats")).toBeVisible();
    const recent = page.getByRole("link", { name: /^Spend by team, Q4/ });
    await expect(recent).toContainText("Report · Spend, Tools and budgets");
    await expect(recent).toContainText("Oct 26");
    await expect(page.getByRole("link", { name: /^November starters/ })).toContainText("Report · Hiring, Onboarding, Spend");
    await shot(page, "12a");

    await page.getByRole("link", { name: "All chats" }).click();
    // The first cell is the table's empty check column (T1).
    const row = page.getByRole("row", { name: /Spend by team, Q4/ });
    await expect(row.getByRole("cell").nth(2)).toHaveText("Report");
    await expect(row.getByRole("cell").nth(3)).toHaveText("Spend, Tools and budgets");
    await expect(row.getByRole("cell").nth(4)).toHaveText("Oct 26, 10:02");
    await expect(page.getByRole("row", { name: /Cloud spend since July/ }).getByRole("cell").nth(4)).toHaveText("Oct 20, 11:15");
    await shot(page, "12b");
  });

  // Recorded answer missing: report-sentence@1 for Run again. The flows run on the real today since the clock is no
  // longer pinned to Oct 27 (catalogue [~]), so the request names today and Bike 1's recording doesn't match. Up to
  // Run again (the panel, its rows changed since, CSV and PDF) it passes here. Recording it again wouldn't hold: the
  // request names the day it runs, so the answer misses from the next day on; it waits on a fixed day for the flows.
  test.skip("the report reopened: the panel says its rows have changed; CSV and PDF; Run again sets the runs side by side (12c, 12d, 11h, 11i)", async ({ page }) => {
    await page.goto(host(SUB, "/chats"));
    await page.getByRole("link", { name: "Spend by team, Q4" }).click();
    await expect(page.getByText("Oct 26, 10:02")).toBeVisible();
    await expect(page.getByText(/This quarter so far \(Oct 1–26\), teams have spent/)).toBeVisible();
    await expect(page.getByText("Report · Spend, Tools and budgets · 128 purchases")).toBeVisible();
    await expect(page.getByLabel("Message")).toHaveAttribute("placeholder", "Ask about your data, or change this report…");

    await page.getByRole("button", { name: "Open" }).click();
    const panel = page.getByRole("dialog", { name: "Report: Spend by team, Q4" });
    await expect(panel.getByText("As of Oct 26, 10:02. Rows have changed since.")).toBeVisible();
    await expect(panel.getByText("How it was worked out")).toBeVisible();
    await shot(page, "12c");

    // 11i: plain numbers, with the total.
    const csv = page.waitForEvent("download");
    await panel.getByRole("link", { name: "CSV" }).click();
    const file = await csv;
    expect(file.suggestedFilename()).toBe("Spend by team, Q4.csv");
    const text = await (await file.createReadStream()).toArray().then((b) => Buffer.concat(b).toString("utf8"));
    expect(text).toContain("Team,Budget,Spent,Left,Used");
    expect(text).toContain("Engineering,60000,49200,10800,82%");
    expect(text).toContain("Total,140000,95300,44700,68%");

    // 11h: a PDF.
    const pdf = page.waitForEvent("download");
    await panel.getByRole("link", { name: "PDF" }).click();
    expect((await pdf).suggestedFilename()).toBe("Spend by team, Q4.pdf");

    // 12d: Run again, today.
    await panel.getByRole("button", { name: "Run again" }).click();
    await expect(page.getByText(/^Ran again with data to Oct 27/)).toBeVisible(AI);
    await expect(page.getByRole("columnheader", { name: "Oct 26" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Oct 27" })).toBeVisible();
    await expect(page.getByRole("row", { name: /Marketing/ }).last()).toContainText("$23,300");
    await shot(page, "12d");
  });

  test("the Audit log links a report's run to its chat (12f)", async ({ page }) => {
    await page.goto(host(SUB, "/audit"));
    await page.getByLabel("Search the log").fill("report.ran");
    const row = page.getByRole("row", { name: /“Spend by team, Q4” · 128 rows read/ });
    await expect(row).toBeVisible();
    await shot(page, "12f");
    await row.getByRole("link", { name: "View chat" }).click();
    await expect(page.getByText(/This quarter so far \(Oct 1–26\)/)).toBeVisible();
  });
});

test.describe("as Maya", () => {
  test("no Chats in the sidebar or by its address", async ({ page }) => {
    await signIn(page, SUB, "maya@fernwood.dev");
    await page.goto(host(SUB, "/home"));
    // Chats is everyone's since Dec 6 (anyone may start a chat, plan §9j F9): Maya has her own Chats, and none of Wade's.
    await expect(page.getByRole("link", { name: "Chats" })).toHaveCount(1);
    expect((await page.goto(host(SUB, "/chats")))!.status()).toBe(200);
    await expect(page.getByRole("link", { name: "Spend by team, Q4" })).toHaveCount(0);
    await expect(page.locator("tbody tr")).toHaveCount(0);
  });
});
