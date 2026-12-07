import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useProvider } from "../ai/gateway.ts";
import { connect } from "../db.ts";
import { register, runQueued } from "../jobs/run.ts";
import { addMessage, readChat, startChat } from "../kernel/chats.ts";
import { reportsIn } from "../kernel/report/store.ts";
import type { ReportView } from "../kernel/report/view.ts";
import { ID, NEXT_DAY, REPORT_ASKED, seedReportHistory, STEP11 } from "../../test/report-history.ts";
import { answerReport, reportJob, startRunAgain } from "./report.ts";
import { reportsForChat } from "./report-view.tsx";

// Step 11 with Bike 1's recorded answers of prompt 7 (from Bike 1's server/chat/report.replay.test.ts): the questions
// on 11a–11g asked Oct 26 at 10:02 give the screens' numbers, which the kernel works out, whatever the model named the
// columns. Run again on a report chat, on Oct 27, gives 12d's. Maya gets no report.
//
// Freewheel's request text isn't Bike 1's (its Fernwood has only the apps these reports read), so the recorded files
// can't be matched by their key: a stand-in gives back Bike 1's recorded answer for the same question (the writer) and
// for the same rows read and day (the sentence), from test/report-recorded.json. Re-record with a real key later.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-report-replay";
const RECORDED = JSON.parse(readFileSync(path.join(import.meta.dirname, "../../test/report-recorded.json"), "utf8")) as { writer: Record<string, string>; sentence: Record<string, string> };
let now = REPORT_ASKED;
const wade = () => ({ company: C, person: ID.wade, now });

async function ask(chatId: string | null, text: string) {
  const out = await sql.begin(async (tx) => {
    const chat = chatId ?? (await startChat(tx, wade(), "capability", { text })).chatId;
    if (chatId) await addMessage(tx, wade(), chat, { from: "person", text });
    return { chatId: chat, replyId: await addMessage(tx, wade(), chat, { from: "bike", text: "", status: "working" }) };
  });
  await answerReport(sql, wade(), out.chatId, out.replyId, text);
  const reply = (await sql.begin((tx) => readChat(tx, wade(), out.chatId))).messages.at(-1)!;
  expect(reply.status).toBe("done");
  const part = reply.parts.find((p) => p.kind === "report") as { reportId: string };
  return { chatId: out.chatId, text: reply.text, report: (await reportsForChat(sql, wade(), out.chatId)).reports[part.reportId]! };
}
// Every number in the CSV, by row: "the screen's numbers are there", whatever the columns are called.
const numbers = (r: ReportView) => r.csv.rows.map((row) => row.filter((c): c is number => typeof c === "number"));

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-opus-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await seedReportHistory(sql, C);
  register("report", reportJob(sql, () => now));
  useProvider({
    call: async (req) => {
      let text: string | undefined;
      if (req.prompt === "report-writer@3") {
        const latest = req.message.slice(req.message.lastIndexOf(":\n") + 2);
        const which = Object.entries(STEP11).find(([, q]) => q === latest)?.[0];
        text = which ? RECORDED.writer[which] : undefined;
      } else if (req.prompt === "report-sentence@1") {
        const m = JSON.parse(req.message) as { today: string; rows_read: string };
        text = RECORDED.sentence[`${m.rows_read}|${m.today}`];
      }
      if (!text) throw new Error(`No recorded answer for ${req.prompt}: ${req.message.slice(-200)}`);
      return { model: "claude-opus-5-5", text, stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
}, 120_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("Step 11, recorded", () => {
  let byTeam: string;

  it("11c: spend by team this quarter, against budgets", async () => {
    const r = await ask(null, STEP11.byTeam);
    byTeam = r.chatId;
    expect(r.report.card).toBe("Report · Spend, Tools and budgets · 128 purchases");
    const rows = numbers(r.report);
    expect(rows).toContainEqual(expect.arrayContaining([60_000, 49_200]));
    expect(rows).toContainEqual(expect.arrayContaining([25_000, 21_800]));
    expect(rows).toContainEqual(expect.arrayContaining([140_000, 95_300]));
    expect(r.text).toContain("$95,300");
  });

  it("11e: changed by a reply, Engineering month by month since July", async () => {
    const r = await ask(byTeam, STEP11.engineering);
    expect(r.chatId).toBe(byTeam);
    const spent = numbers(r.report).map((row) => row[0]);
    expect(spent.slice(0, 4)).toEqual([18_200, 21_500, 19_800, 49_200]);
    expect(r.report.chart.kind).not.toBe("none");
  });

  it("11f: November starters, across Hiring, Onboarding and Spend", async () => {
    const r = await ask(null, STEP11.starters);
    // The kernel's facts, in whatever words the model chose for an empty one.
    const line = (name: string) => r.report.csv.rows.map((row) => row.join(" ")).find((l) => l.startsWith(name)) ?? "";
    expect(line("Ana Ruiz")).toMatch(/2026-11-02.*4 of 6.*Ordered/);
    expect(line("Leo Grant")).toMatch(/2026-11-10/);
    expect(line("Leo Grant")).not.toMatch(/of 6|Ordered|Submitted/);
    expect(line("Mei Chen")).toMatch(/2026-11-16.*1 of 6.*Submitted/);
    expect(r.report.print.total).toBeNull();
  });

  it("11g: cloud in 2025 isn't there; from July it is $18,400", async () => {
    const r = await ask(null, STEP11.cloud);
    expect(numbers(r.report).flat()).toEqual(expect.arrayContaining([4_100, 4_400, 4_700, 5_200]));
    expect(r.text).toContain("$18,400");
    expect(r.text).not.toMatch(/^Missing:/);
  });

  it("12d: Run again on the seeded chat, today, beside its first run", async () => {
    // Bike 1's seed keeps a report chat asked Oct 26; here it is asked then, as the seed did.
    const seeded = (await ask(null, STEP11.byTeam)).chatId;
    now = NEXT_DAY;
    const first = (await sql.begin((tx) => reportsIn(tx, wade(), seeded)))[0]!;
    await sql.begin((tx) => startRunAgain(tx, wade(), first.id));
    await runQueued(sql, C);
    const view = await reportsForChat(sql, wade(), seeded);
    const again = Object.values(view.reports).find((r) => r.firstId === first.id)!;
    expect(again.table.columns).toEqual(["Team", "Budget", "Oct 26", "Oct 27"]);
    expect(again.table.rows).toContainEqual(["Marketing", "$25,000", "$21,800", "$23,300"]);
    expect(again.card).toMatch(/· 139 purchases$/);
    const reply = (await sql.begin((tx) => readChat(tx, wade(), seeded))).messages.at(-1)!;
    expect(reply.text).toMatch(/^Ran again with data to Oct 27/);
    expect(reply.text).toContain("$101,900");
  });

  it("Maya gets no report", async () => {
    const maya = { company: C, person: ID.maya, now };
    await expect(sql.begin((tx) => startChat(tx, maya, "report", { text: STEP11.byTeam }))).rejects.toThrow();
    const mine = await sql.begin(async (tx) => {
      const chat = (await startChat(tx, maya, "task", { text: STEP11.byTeam })).chatId;
      return { chat, reply: await addMessage(tx, maya, chat, { from: "bike", text: "", status: "working" }) };
    });
    await expect(answerReport(sql, maya, mine.chat, mine.reply, STEP11.byTeam)).rejects.toThrow();
  });
});
