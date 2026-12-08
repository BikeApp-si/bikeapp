import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NoModel, useProvider } from "../ai/gateway.ts";
import type { ProviderRequest } from "../ai/providers/types.ts";
import { connect } from "../db.ts";
import { register, runQueued } from "../jobs/run.ts";
import { addMessage, readChat, startChat } from "../kernel/chats.ts";
import { eventsOf } from "../kernel/events.ts";
import { toDraft } from "../kernel/report/draft.ts";
import { reportsIn } from "../kernel/report/store.ts";
import { BY_TEAM, ID, NEXT_DAY, REPORT_ASKED, seedReportHistory, STEP11 } from "../../test/report-history.ts";
import { RAN_AGAIN, answerReport, reportJob, startRunAgain } from "./report.ts";
import { reportsForChat } from "./report-view.tsx";

// A report from chat (11a–11e, 12d), from Bike 1's server/chat/report.test.ts, with a stand-in for prompt 7: the
// kernel checks the query and runs it, the numbers are the seed's, the run is kept with the chat, Run again sets two
// runs side by side, and a reply changes the report. Only admins ask. In Freewheel the chat dispatcher (another part)
// sends a question about data here, so a chat is started as the dispatcher does and answerReport is called with it.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-chat-report";
const sent: ProviderRequest[] = [];
let noModel = false; // O3: the open Bike with no key
let sentence = "This quarter so far (Oct 1–26), teams have spent **$95,300 of $140,000**. Marketing has used 87% of its budget.";
let now = REPORT_ASKED;

const REPORT = {
  title: "Spend by team, Q4",
  query: toDraft(BY_TEAM),
  chart: { kind: "bar", series: [{ column: "Budget", role: "comparison" }, { column: "Spent", role: "measure" }] },
  how: ["Spent: purchases in Spend at Approved, Ordered or Received, dated from Oct 1, 2026, added up by team.", "Budget: each team's Q4 budget in Tools and budgets."],
  missing: null,
};

const wade = () => ({ company: C, person: ID.wade, now });
// What the chat dispatcher does with a message: the chat (a new one, or this one), the person's words, Bike's
// working reply; then the answer.
async function send(person: string, chatId: string | null, text: string) {
  const w = { company: C, person, now };
  const out = await sql.begin(async (tx) => {
    const chat = chatId ?? (await startChat(tx, w, "capability", { text })).chatId;
    if (chatId) await addMessage(tx, w, chat, { from: "person", text });
    return { chatId: chat, replyId: await addMessage(tx, w, chat, { from: "bike", text: "", status: "working" }) };
  });
  await answerReport(sql, w, out.chatId, out.replyId, text);
  return out;
}
const last = async (chatId: string) => (await sql.begin((tx) => readChat(tx, wade(), chatId))).messages.at(-1)!;
let chatId: string;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-opus-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await seedReportHistory(sql, C);
  register("report", reportJob(sql, () => now));
  useProvider({
    call: async (req) => {
      sent.push(req);
      if (noModel) throw new NoModel();
      const answer = req.prompt === "report-writer@3" ? REPORT : { sentence };
      return { model: "claude-opus-5-5", text: JSON.stringify(answer), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
}, 120_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("a report from chat", () => {
  it("11a–11c: the question becomes a report chat; the kernel's numbers, as of Oct 26 10:02", async () => {
    chatId = (await send(ID.wade, null, STEP11.byTeam)).chatId;
    const reply = await last(chatId);
    expect(reply.status).toBe("done");
    expect(reply.text).toBe(sentence);
    const { chat } = await sql.begin((tx) => readChat(tx, wade(), chatId));
    expect([chat.kind, chat.title]).toEqual(["report", "Spend by team, Q4"]);
    const view = await reportsForChat(sql, wade(), chatId);
    const report = Object.values(view.reports)[0]!;
    // In chat Used rides with Left (11c); the PDF keeps both with a total (11h), the CSV plain numbers (11i).
    expect(report.table.columns).toEqual(["Team", "Budget", "Spent", "Left"]);
    expect(report.table.rows[0]).toEqual(["Engineering", "$60,000", "$49,200", "$10,800 (82% used)"]);
    expect(report.print.total).toEqual(["Total", "$140,000", "$95,300", "$44,700", "68%"]);
    expect(report.csv.rows.at(-1)).toEqual(["Total", 140000, 95300, 44700, "68%"]);
    expect(report.period).toBe("Oct 1–26, 2026");
    expect(report.card).toBe("Report · Spend, Tools and budgets · 128 purchases");
    expect(report.how[0]).toMatch(/128 purchases\.$/);
    expect(report.chart.series.map((s) => [s.name, s.role])).toEqual([["Budget", "comparison"], ["Spent", "measure"]]);
    // The sentence prompt saw only the result table, never rows.
    expect(sent.find((r) => r.prompt === "report-sentence@1")!.message).toContain('"rows_read":"128 purchases"');
    const ran = await eventsOf(sql, C, { event: ["report.ran"], chat: chatId });
    expect(ran).toHaveLength(1);
  });

  it("12c–12d: reopened later its rows have changed; Run again sets the two runs side by side", async () => {
    now = NEXT_DAY;
    const first = (await sql.begin((tx) => reportsIn(tx, wade(), chatId)))[0]!;
    expect((await reportsForChat(sql, wade(), chatId)).changed[first.id]).toBe(true);
    sentence = "Ran again with data to Oct 27: teams have spent **$101,900 of $140,000**, $6,600 more than on Oct 26. Marketing is now at 93%.";
    await sql.begin((tx) => startRunAgain(tx, wade(), first.id));
    await runQueued(sql, C);
    const view = await reportsForChat(sql, wade(), chatId);
    const second = Object.values(view.reports).find((r) => r.firstId === first.id)!;
    expect(second.table.columns).toEqual(["Team", "Budget", "Oct 26", "Oct 27"]);
    expect(second.table.rows[1]).toEqual(["Marketing", "$25,000", "$21,800", "$23,300"]);
    expect(second.card).toMatch(/^Report · Oct 27, \d\d:\d\d · 139 purchases$/);
    const messages = (await sql.begin((tx) => readChat(tx, wade(), chatId))).messages;
    expect(messages.find((m) => m.parts.some((p) => p.kind === "report" && p.reportId === first.id))!.parts.at(-1)).toMatchObject({ kind: "collapsed" });
  });

  it("with no model, Run again gives today's numbers without the sentence", async () => {
    const first = (await sql.begin((tx) => reportsIn(tx, wade(), chatId)))[0]!;
    noModel = true;
    try {
      await sql.begin((tx) => startRunAgain(tx, wade(), first.id));
      await runQueued(sql, C);
    } finally {
      noModel = false;
    }
    const reply = await last(chatId);
    expect(reply).toMatchObject({ text: RAN_AGAIN, status: "done" });
    expect(reply.parts).toEqual([expect.objectContaining({ kind: "report" })]);
  });

  it("refuses a sentence with a number the table doesn't give, once, then the reply says it couldn't", async () => {
    sentence = "Teams spent $99,999.";
    await send(ID.wade, chatId, "Same, but only Engineering.");
    expect(sent.at(-1)!.retry?.problems.join(" ")).toContain("99,999 isn't in the table");
    expect((await last(chatId)).status).toBe("failed");
    // The reply in a report chat went straight to prompt 7, with the report it changes.
    expect(sent.filter((r) => r.prompt === "report-writer@3").at(-1)!.message).toContain("The current report:");
  });

  it("only admins ask: Maya can't start a chat", async () => {
    // In Freewheel anyone may start a chat for their own work (Dec 6), but not one that asks for a report.
    await expect(sql.begin((tx) => startChat(tx, { company: C, person: ID.maya }, "report", { text: STEP11.byTeam }))).rejects.toThrow("Only admins can do that.");
    const mine = await sql.begin(async (tx) => {
      const chat = (await startChat(tx, { company: C, person: ID.maya }, "task", { text: STEP11.byTeam })).chatId;
      return { chat, reply: await addMessage(tx, { company: C, person: ID.maya }, chat, { from: "bike", text: "", status: "working" }) };
    });
    await expect(answerReport(sql, { company: C, person: ID.maya, now }, mine.chat, mine.reply, STEP11.byTeam)).rejects.toThrow("Only admins can do that.");
  });
});
