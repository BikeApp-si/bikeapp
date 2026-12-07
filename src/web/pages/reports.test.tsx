import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BY_TEAM, ID, NEXT_DAY, REPORT_ASKED, seedReportHistory, STEP11 } from "../../../test/report-history.ts";
import { useProvider } from "../../ai/gateway.ts";
import { createApp } from "../../app.tsx";
import { answerReport } from "../../chat/report.ts";
import { connect } from "../../db.ts";
import { addMessage, readChat, startChat } from "../../kernel/chats.ts";
import { toDraft } from "../../kernel/report/draft.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// Reports and a report's own parts through the service (11d, 11h, 11i, 12c, m33-a, m33-b, m33-d), as Bike 1's
// tests/e2e/reports.spec.ts and saved-reports.spec.ts describe them: Wade's report opens in its panel, which says its
// rows have changed since; he saves it and has it emailed every Monday, and finds it on Reports; CSV and PDF download;
// Run again queues Bike's new reply. Lena, another admin, sees none of it; Maya, an employee, has no Reports.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-report-pages";
const app = createApp({ ...asApp(sql), rootHost: ROOT, now: () => NEXT_DAY });
const host = hostOf(C);
let reportId = "";
let chatId = "";

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-opus-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await seedReportHistory(sql, C);
  useProvider({
    call: async (req) => {
      const answer =
        req.prompt === "report-writer@3"
          ? { title: "Spend by team, Q4", query: toDraft(BY_TEAM), chart: { kind: "bar", series: [{ column: "Budget", role: "comparison" }, { column: "Spent", role: "measure" }] }, how: ["Spent: purchases in Spend at Approved, Ordered or Received, dated Oct 1–26, 2026, added up by team."], missing: null }
          : { sentence: "This quarter so far (Oct 1–26), teams have spent **$95,300 of $140,000**." };
      return { model: "claude-opus-5-5", text: JSON.stringify(answer), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
  const w = { company: C, person: ID.wade, now: REPORT_ASKED };
  const asked = await sql.begin(async (tx) => {
    const chat = (await startChat(tx, w, "capability", { text: STEP11.byTeam })).chatId;
    return { chat, reply: await addMessage(tx, w, chat, { from: "bike", text: "", status: "working" }) };
  });
  await answerReport(sql, w, asked.chat, asked.reply, STEP11.byTeam);
  chatId = asked.chat;
  const reply = (await sql.begin((tx) => readChat(tx, w, chatId))).messages.at(-1)!;
  reportId = (reply.parts.find((p) => p.kind === "report") as { reportId: string }).reportId;
}, 120_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("Reports and a report's panel", () => {
  it("opens Wade's report in its panel: as of when, rows changed since, how it was worked out; he saves it and has it emailed every Monday", async () => {
    const b = new Browser(app, "10.41.0.1");
    await b.signIn(C, "wade@fernwood.dev");
    const none = await b.go(host, "/reports");
    expect(none.html).toContain("No reports yet");
    expect(none.html).toContain("Ask a question about your data on Home, then click Save on its report to keep it here.");
    expect(none.html).toContain('href="/home"');

    const panel = await b.part(C, `/reports/${reportId}/panel`);
    expect(panel.status).toBe(200);
    expect(panel.html).toContain('aria-label="Report: Spend by team, Q4"');
    expect(panel.html).toContain("As of Oct 26, 10:02. Rows have changed since.");
    expect(panel.html).toContain("Run again");
    expect(panel.html).toContain("How it was worked out");
    expect(panel.html).toContain("Oct 1–26, 2026 · from Spend and Tools and budgets");
    expect(panel.html).not.toContain("Email it to me");

    const saved = await b.part(C, `/reports/${reportId}/save`, {});
    expect(saved.html).toContain('aria-pressed="true"');
    expect(saved.html).toContain("Email it to me");
    const weekly = await b.part(C, `/reports/${reportId}/schedule`, { unit: "week", weekday: "1" });
    expect(weekly.html).toContain("At 07:00 Bike runs it again with that day&#39;s numbers and emails you the PDF. Only you get it. Next: Mon, Nov 2.");
    // Kept: opened again, it's still saved and emailed every Monday.
    expect((await b.part(C, `/reports/${reportId}/panel`)).html).toMatch(/<option value="week" selected/);

    const list = await b.go(host, "/reports");
    expect(list.html).toContain("Spend by team, Q4");
    expect(list.html).toContain("Spend, Tools and budgets");
    expect(list.html).toContain("Every Monday");
    expect(list.html).toContain("Oct 26, 10:02");
    expect(list.html).toContain(`href="/home?chat=${chatId}&amp;report=${reportId}"`);
  });

  it("downloads the CSV with plain numbers and the total, and the PDF", async () => {
    const b = new Browser(app, "10.41.0.2");
    await b.signIn(C, "wade@fernwood.dev");
    const csv = await b.go(host, `/reports/${reportId}/csv`);
    expect(csv.res.headers.get("content-disposition")).toContain('filename="Spend by team, Q4.csv"');
    expect(csv.html).toContain("Team,Budget,Spent,Left,Used");
    expect(csv.html).toContain("Engineering,60000,49200,10800,82%");
    expect(csv.html).toContain("Total,140000,95300,44700,68%");
    const pdf = await b.go(host, `/reports/${reportId}/pdf`);
    expect(pdf.res.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.res.headers.get("content-disposition")).toContain('filename="Spend by team, Q4.pdf"');
    expect(pdf.html.startsWith("%PDF")).toBe(true);
    const downloads = await sql.unsafe(`select details from "${schemaFor(C)}".events where event = 'report.downloaded' order by seq`);
    expect(downloads.map((e) => e.details.as)).toEqual(["CSV", "PDF"]);
  });

  it("runs it again from the panel: Bike's new reply waits in its chat, which opens", async () => {
    const b = new Browser(app, "10.41.0.3");
    await b.signIn(C, "wade@fernwood.dev");
    const again = await b.part(C, `/reports/${reportId}/again`, {});
    expect(again.status).toBe(204);
    expect(again.res.headers.get("hx-redirect")).toBe(`/home?chat=${chatId}`);
    const [job] = await sql.unsafe(`select kind, payload from "${schemaFor(C)}".jobs where kind = 'report' order by seq desc limit 1`);
    expect(job).toMatchObject({ kind: "report", payload: { chatId, again: { reportId }, text: "" } });
  });

  it("Lena, another admin, sees none of Wade's saved reports, nor his report's parts", async () => {
    const b = new Browser(app, "10.41.0.4");
    await b.signIn(C, "lena@fernwood.dev");
    expect((await b.go(host, "/reports")).html).toContain("No reports yet");
    expect((await b.part(C, `/reports/${reportId}/panel`)).status).toBe(404);
    expect((await b.go(host, `/reports/${reportId}/csv`)).status).toBe(404);
    expect((await b.part(C, `/reports/${reportId}/save`, {})).status).toBe(404);
  });

  it("Maya, an employee, has no Reports", async () => {
    const b = new Browser(app, "10.41.0.5");
    await b.signIn(C, "maya@fernwood.dev");
    expect((await b.go(host, "/home")).html).not.toContain('href="/reports"');
    expect((await b.go(host, "/reports")).status).toBe(404);
    expect((await b.go(host, `/reports/${reportId}/pdf`)).status).toBe(404);
  });
});
