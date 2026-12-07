import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useProvider } from "../ai/gateway.ts";
import type { ProviderRequest } from "../ai/providers/types.ts";
import { connect } from "../db.ts";
import { addMessage, readChat, startChat } from "../kernel/chats.ts";
import { asPerson } from "../kernel/reads.ts";
import { reportFacts } from "../kernel/report/facts.ts";
import { checkQuery, visibleFiles } from "../kernel/report/run.ts";
import type { ReportQuery } from "../kernel/report/schema.ts";
import { schemaFor } from "../tables/apply.ts";
import { BY_TEAM, ID, REPORT_ASKED, seedReportHistory, STEP11 } from "../../test/report-history.ts";
import { answerReport } from "./report.ts";
import { sendCustomize } from "./customize.ts";
import { registerChatJobs } from "./jobs.ts";
import { send } from "./send.ts";
import { runQueued } from "../jobs/run.ts";

// Reports and hidden apps, from Bike 1's tests/access/chat-context.test.ts (the report's part) and ai-output.test.ts
// (prompt 7). On Fernwood, Customer contracts is Wade's (6b): Lena, an admin, isn't in its roles. What the report
// prompt is sent for her leaves it out, its rows included; her report can't name it. And a report the model writes
// over an app no one here has is refused: one retry with its problems, then the plain failure, nothing kept.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-report-access";
const sent: ProviderRequest[] = [];
// What a prompt sent for Lena must never hold: the app's name and its customers.
const HIDDEN = ["Customer contracts", "Northwind", "Brightline", "Contract managers"];
let answer: unknown = {};
const as = (person: string) => ({ company: C, person, now: REPORT_ASKED });

async function home(person: string, text: string) {
  const w = as(person);
  const out = await sql.begin(async (tx) => {
    const chatId = (await startChat(tx, w, "capability", { text })).chatId;
    return { chatId, replyId: await addMessage(tx, w, chatId, { from: "bike", text: "", status: "working" }) };
  });
  await answerReport(sql, w, out.chatId, out.replyId, text);
  return (await sql.begin((tx) => readChat(tx, w, out.chatId))).messages.at(-1)!;
}
const reportsKept = async () => (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from "${schemaFor(C)}".reports`))[0]!.n;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-opus-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await seedReportHistory(sql, C);
  registerChatJobs(sql);
  useProvider({
    call: async (req) => {
      sent.push(req);
      return { model: "claude-opus-5-5", text: JSON.stringify(answer), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
}, 120_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("what Lena's chats can reach", () => {
  it("Customer contracts isn't one of hers (the premise)", async () => {
    expect([...(await asPerson(sql, C, ID.lena, REPORT_ASKED, visibleFiles)).values()].map((a) => a.file.name)).not.toContain("Customer contracts");
    expect([...(await asPerson(sql, C, ID.wade, REPORT_ASKED, visibleFiles)).values()].map((a) => a.file.name)).toContain("Customer contracts");
  });

  it("a plan's prompt, sent for her, says nothing of it", async () => {
    sent.length = 0;
    answer = { type: "clarify", lead: "One question.", brief: null, left_out: null, question: { text: "Which one?", options: ["A", "B"] }, capability: null, rule_requests: [], rules_from: null, suggested_connections: [], also_changes: [], experience: null, flags: [] };
    const text = "Track our customer contracts and who owns Northwind.";
    await sql.begin((tx) => send(tx, as(ID.lena), null, text, []));
    await runQueued(sql, C);
    const designer = sent.find((r) => r.prompt.startsWith("capability-designer"))!;
    // Her own words are there; nothing Bike holds about the app is.
    const without = JSON.stringify([designer.context, designer.message]).replaceAll(text, "");
    for (const s of HIDDEN) expect(without).not.toContain(s);
  });

  it("a report can't name it, and the report prompt's facts leave it out", async () => {
    const q: ReportQuery = { ...BY_TEAM, from: [{ capability: "Customer contracts", sheet: "Contracts", as: null }], join: [], where: null, groupBy: [], measures: [{ fn: "count", source: "Contracts", column: null, where: null, as: "Contracts", hidden: false }], computed: [], orderBy: [] };
    expect(checkQuery(q, await asPerson(sql, C, ID.lena, REPORT_ASKED, visibleFiles))).toContain("There is no app “Customer contracts” you can see.");
    expect(checkQuery(q, await asPerson(sql, C, ID.wade, REPORT_ASKED, visibleFiles))).toEqual([]);
    expect((await asPerson(sql, C, ID.lena, REPORT_ASKED, (call) => reportFacts(call))).map((f) => f.capability)).not.toContain("Customer contracts");
    // And the whole request prompt 7 is sent for her says nothing of it.
    sent.length = 0;
    answer = { title: "Spend", query: { from: [], join: [], where: null, group_by: [], measures: [], computed: [], order_by: [], limit: null }, chart: { kind: "none", series: [] }, how: ["Spend."], missing: null };
    await home(ID.lena, STEP11.byTeam);
    const writer = sent.find((r) => r.prompt === "report-writer@3")!;
    for (const s of HIDDEN) expect(JSON.stringify([writer.context, writer.message])).not.toContain(s);
  });

  it("she can't customize it", async () => {
    const contracts = [...(await asPerson(sql, C, ID.wade, REPORT_ASKED, visibleFiles)).values()].find((a) => a.file.name === "Customer contracts")!.id;
    await expect(sendCustomize(sql, as(ID.lena), contracts, "Add a column.")).rejects.toThrow("That app doesn't exist.");
  });
});

describe("the kernel refuses what an AI answer tries", () => {
  it("prompt 7: a report over a capability no one here has", async () => {
    answer = {
      title: "Salaries",
      query: { from: [{ capability: "Payroll", sheet: "Salaries", as: null }], join: [], where: null, group_by: [], measures: [{ fn: "sum", source: "Salaries", column: "Salaries.Salary", where: null, as: "Total", hidden: false }], computed: [], order_by: [], limit: null },
      chart: { kind: "none", series: [] },
      how: ["Every salary."],
      missing: null,
    };
    const before = await reportsKept();
    sent.length = 0;
    const reply = await home(ID.wade, "What does everyone earn?");
    expect(reply.status).toBe("failed");
    expect(sent.at(-1)!.retry?.problems.join(" ")).toContain("Payroll");
    expect(await reportsKept()).toEqual(before);
  });
});
