// A question about data in chat (11a–11g, 12d), from Bike 1's server/chat/report.ts. Prompt 7 writes the query (never
// SQL), the kernel checks it against the apps the asking admin can see and runs it with their access, prompt 7's
// sentence reads only the result table (and the kernel checks every number in it), and the run is kept with the chat.
// The Step / Status list moves as it goes (11b). A reply in a report chat changes the report (11e). Run again runs the
// first run's query now and sets it beside the first run (12d); with no model it still gives today's numbers.
// AI proposes, Bike checks: the AI never computes a number here.
import type postgres from "postgres";
import { AiError, ask, NoModel, TRY_AGAIN, type Who as AiWho } from "../ai/gateway.ts";
import { reportSentence } from "../ai/prompts/report-sentence@1.ts";
import { reportWriter } from "../ai/prompts/report-writer@3.ts";
import { addMessage, readChat, touchChat, turnInto, updateMessage, type Message, type Part } from "../kernel/chats.ts";
import { companyAt } from "../kernel/directory.ts";
import { enqueue } from "../jobs/queue.ts";
import type { Job } from "../jobs/run.ts";
import { describeAll } from "../kernel/plans/structure.ts";
import { appsFor, asPerson } from "../kernel/reads.ts";
import { toDraft, toQuery } from "../kernel/report/draft.ts";
import { reportFacts } from "../kernel/report/facts.ts";
import { checkQuery, mustBeAdmin, outputNames, runReport, visibleFiles } from "../kernel/report/run.ts";
import type { ReportQuery, ReportResult } from "../kernel/report/schema.ts";
import { capabilitiesOf, getReport, mustBeAdmin as mustBeAdminHere, reportsIn, saveReport, type StoredReport } from "../kernel/report/store.ts";
import { allowedNumbers, checkSentence, tidyBold } from "../kernel/report/view.ts";
import { companyFormats } from "../kernel/settings.ts";
import { dayIn, formatDay, type Formats } from "../lib/format.ts";

// Who asks: the company, the admin, and the clock (tests and replays).
export type ReportWho = { company: string; person: string; now?: Date };

export const RAN_AGAIN = "Today’s numbers, beside the first run.";

type Words = (sheet: string) => { one: string; many: string };
type Asked = { chatId: string; replyId: string };

const nowOf = (w: ReportWho) => w.now ?? new Date();

const readLabel = (r: ReportResult, words: Words) => {
  const s = r.sources[0];
  if (!s) return "";
  const w = words(s.sheet);
  return `${s.read.toLocaleString("en-US")} ${s.read === 1 ? w.one : w.many}`;
};

// What the sentence prompt sees: the result table only, at most 50 cells, with the columns' totals.
const table = (r: ReportResult) => ({
  columns: r.columns.map((c) => c.name),
  rows: r.rows.slice(0, Math.max(1, Math.floor(50 / Math.max(1, r.columns.length)))),
  totals: Object.fromEntries(r.columns.flatMap((c, i) => (c.format === "money" || c.format === "number" ? [[c.name, r.rows.reduce((n, row) => n + (typeof row[i] === "number" ? (row[i] as number) : 0), 0)]] : []))),
});

// Everything the report writer (and the dashboard designer) is told, read as the admin: the apps they can see (structure only, by name), the
// rows and date ranges in each sheet (counts, never rows), People's names, and the company. The same read gives the
// names the kernel checks the query against, so the AI can't name an app the admin can't see.
export async function contextFor(sql: postgres.Sql, w: ReportWho) {
  const now = nowOf(w);
  const read = await asPerson(sql, w.company, w.person, now, async (call) => {
    mustBeAdmin(call);
    const apps = await appsFor(call);
    const files = new Map(call.setup.apps.map((a) => [a.id, a.file]));
    const personName = (id: string) => call.setup.people.get(id)?.name;
    return {
      today: call.setup.today,
      user: call.setup.people.get(w.person)!.name,
      capabilities: describeAll(
        apps.map((a) => a.id),
        files,
        personName,
      ),
      facts: await reportFacts(call, now),
      people: [...call.setup.people.values()].map((p) => p.name).sort((a, b) => a.localeCompare(b)),
      visible: await visibleFiles(call),
      apps: apps.map((a) => ({ key: a.key, name: a.file.name })),
      words: wordsOf(apps.flatMap((a) => a.file.sheets)),
    };
  });
  const co = await companyAt(sql, w.company);
  return { ...read, company: { name: co?.name ?? w.company, timeZone: co?.timeZone ?? "UTC" }, formats: await companyFormats(sql, w.company) };
}

const wordsOf =
  (sheets: { name: string; row?: { one: string; many: string } }[]): Words =>
  (sheet) =>
    sheets.find((s) => s.name === sheet)?.row ?? { one: "row", many: "rows" };

// Earlier report replies shrink to their first sentence once a newer one follows (11e, 12d).
async function shrinkEarlier(sql: postgres.Sql, w: ReportWho, a: Asked) {
  const { messages } = await sql.begin((tx) => readChat(tx, w, a.chatId));
  for (const m of messages) {
    if (m.id === a.replyId || m.from !== "bike" || !m.parts.some((p) => p.kind === "report") || m.parts.some((p) => p.kind === "collapsed")) continue;
    const first = /^.*?[.!?](\s|$)/.exec(m.text)?.[0]?.trim() ?? m.text;
    await sql.begin((tx) => updateMessage(tx, w, m.id, { parts: [...m.parts, { kind: "collapsed", text: `${first.replace(/\*\*/g, "")} …` }] }));
  }
}

const aiWho = (sql: postgres.Sql, w: ReportWho, chatId: string): AiWho => ({ sql, company: w.company, person: w.person, chat: chatId, ...(w.now ? { now: () => w.now! } : {}) });

// A failure the reply says in plain words; anything else is logged and said as "try again".
async function failWith(sql: postgres.Sql, w: ReportWho, replyId: string, e: unknown) {
  if (!(e instanceof AiError)) console.error(e);
  await sql.begin((tx) => updateMessage(tx, w, replyId, { text: e instanceof AiError ? e.message : TRY_AGAIN, parts: [], status: "failed" }));
}

// The answer to a question about data (11a–11e): the chat dispatcher calls it for a message in a report chat, or for a
// new admin chat the designer took as a question about data (that chat becomes a report chat here). replyId: Bike's
// reply, already written as working; it is filled in, or says why it failed. Only admins ask: anyone else's call
// throws, and nothing is written.
export async function answerReport(sql: postgres.Sql, w: ReportWho, chatId: string, replyId: string, text: string): Promise<void> {
  const labels = ["Understand the question", "Find the data", "Add up the rows", "Draw the chart"];
  const progress = (upTo: number): Part => ({ kind: "status", head: "Step", rows: labels.map((label, i) => ({ label, state: i < upTo ? "done" : i === upTo ? "doing" : "next" })) });
  const say = (parts: Part[]) => sql.begin((tx) => updateMessage(tx, w, replyId, { parts, text: "Working on it." }));
  // Only admins ask: anyone else is refused before anything is asked or written.
  await sql.begin((tx) => mustBeAdminHere(tx, w));
  try {
    await sql.begin(async (tx) => {
      const { chat } = await readChat(tx, w, chatId);
      if (chat.kind !== "report") await turnInto(tx, w, chatId, "report");
    });
    await say([progress(0)]);
    const now = nowOf(w);
    const cx = await contextFor(sql, w);
    const { messages } = await sql.begin((tx) => readChat(tx, w, chatId));
    const before = messages.filter((m) => m.id !== replyId && m.status !== "working").slice(0, -1);
    const conversation = before.map((m: Message) => ({ from: m.from, text: m.text })).filter((m) => m.text);
    const runs = await sql.begin((tx) => reportsIn(tx, w, chatId));
    const current = runs.filter((r) => !r.firstId).at(-1) ?? null;

    let query: ReportQuery | null = null;
    const out = await ask(
      reportWriter,
      {
        company: cx.company,
        today: cx.today,
        user: cx.user,
        capabilities: cx.capabilities,
        facts: cx.facts,
        people: cx.people,
        conversation,
        currentReport: current ? { title: current.title, query: toDraft(current.query), chart: { kind: current.chart, series: current.series } } : null,
        latestMessage: text,
        formats: cx.formats,
      },
      aiWho(sql, w, chatId),
      {
        check: (o) => {
          const t = toQuery(o.query);
          if (!t.query) return t.problems;
          const problems = checkQuery(t.query, cx.visible);
          const names = new Set(outputNames(t.query).map((n) => n.toLowerCase()));
          for (const s of o.chart.series) if (!names.has(s.column.toLowerCase())) problems.push(`The chart draws “${s.column}”, which isn't a column of the report.`);
          query = t.query;
          return problems;
        },
      },
    );
    const q = query as ReportQuery | null;
    if (!q) throw new AiError(TRY_AGAIN);
    labels[1] = `Find the data in ${[...new Set(q.from.map((f) => f.capability))].join(" and ")}`;
    await say([progress(2)]);

    const result = await asPerson(sql, w.company, w.person, now, (call) => runReport(call, q, { asOf: now }));
    const read = readLabel(result, cx.words);
    const group = q.groupBy[0] ? ("month" in q.groupBy[0] ? "month" : q.groupBy[0].column.split(".")[1]!.toLowerCase()) : null;
    labels[2] = `Add up ${read}${group ? ` by ${group}` : ""}`;
    await say([progress(3)]);

    const how = out.how.map((line, i) => (i === 0 && read ? `${line.replace(/\s*$/, "")} ${read}.` : line));
    const sentence = await ask(
      reportSentence,
      { question: text, title: out.title, today: cx.today, how, missing: out.missing, table: table(result), rowsRead: read, previous: null, formats: cx.formats },
      aiWho(sql, w, chatId),
      { check: (o) => checkSentence(o.sentence, allowedNumbers(result, [text, ...how, out.missing ?? "", cx.today])), building: false },
    );
    const apps = [...new Set(capabilitiesOf(result))].flatMap((n) => cx.apps.filter((a) => a.name === n).map((a) => a.key));
    await sql.begin(async (tx) => {
      const saved = await saveReport(tx, { ...w, now }, { chatId, messageId: replyId, title: out.title, query: q, chart: out.chart.kind, series: out.chart.series, how, missing: out.missing, sentence: tidyBold(sentence.sentence), result, ranAt: now });
      await updateMessage(tx, w, replyId, { text: tidyBold(sentence.sentence), parts: [{ kind: "report", reportId: saved.id }], status: "done" });
      await touchChat(tx, w, chatId, { title: out.title, apps });
    });
    await shrinkEarlier(sql, w, { chatId, replyId });
  } catch (e) {
    await failWith(sql, w, replyId, e);
  }
}

// Run again (12c–12d), from the report's panel: the click isn't a message; Bike's new reply, written now as working,
// runs the report again. Returns the reply's id for the job (reportJob) that fills it in.
export async function startRunAgain(tx: postgres.TransactionSql, w: ReportWho, reportId: string): Promise<{ chatId: string; replyId: string }> {
  const r = await getReport(tx, w, reportId);
  if (!r.chatId) throw new AiError("This report has no chat to run it again in.");
  const replyId = await addMessage(tx, w, r.chatId, { from: "bike", text: "", status: "working" });
  await enqueue(tx, w.company, w.person, "report", { chatId: r.chatId, replyId, text: "", again: { reportId } } satisfies ReportJob, { message: replyId, ...(w.now ? { at: w.now } : {}) });
  return { chatId: r.chatId, replyId };
}

// The first run's query, now, beside the first run (12d). With no model (O3) the numbers are run again all the same,
// without the sentence the model writes.
export async function runReportAgain(sql: postgres.Sql, w: ReportWho, chatId: string, replyId: string, reportId: string): Promise<void> {
  try {
    const now = nowOf(w);
    const asked = await sql.begin((tx) => getReport(tx, w, reportId));
    const first: StoredReport = asked.firstId ? await sql.begin((tx) => getReport(tx, w, asked.firstId!)) : asked;
    const co = await companyAt(sql, w.company);
    const timeZone = co?.timeZone ?? "UTC";
    const formats: Formats = await companyFormats(sql, w.company);
    const { result, words, today } = await asPerson(sql, w.company, w.person, now, async (call) => ({
      result: await runReport(call, first.query, { asOf: now }),
      words: wordsOf((await appsFor(call)).flatMap((a) => a.file.sheets)),
      today: call.setup.today,
    }));
    const read = readLabel(result, words);
    const day = (d: Date) => formatDay(dayIn(d, timeZone), formats);
    const sentence = await ask(
      reportSentence,
      { question: first.title, title: first.title, today, how: first.how, missing: first.missing, table: table(result), rowsRead: read, previous: { ranOn: day(first.ranAt), table: table(first.result) }, formats },
      aiWho(sql, w, chatId),
      { check: (o) => checkSentence(o.sentence, allowedNumbers(result, [first.title, ...first.how, first.missing ?? "", today, day(first.ranAt)], first.result)), building: false },
    ).catch((e) => {
      if (e instanceof NoModel) return { sentence: RAN_AGAIN };
      throw e;
    });
    await sql.begin(async (tx) => {
      const saved = await saveReport(tx, { ...w, now }, { chatId, messageId: replyId, firstId: first.id, title: first.title, query: first.query, chart: first.chart, series: first.series, how: first.how, missing: first.missing, sentence: tidyBold(sentence.sentence), result, ranAt: now });
      await updateMessage(tx, w, replyId, { text: tidyBold(sentence.sentence), parts: [{ kind: "report", reportId: saved.id }], status: "done" });
    });
    await shrinkEarlier(sql, w, { chatId, replyId });
  } catch (e) {
    await failWith(sql, w, replyId, e);
  }
}

// The "report" job: a question (or a reply) in a report chat, or Run again. Register it with the worker's runners:
// register("report", reportJob(sql)).
export type ReportJob = { chatId: string; replyId: string; text: string; again: { reportId: string } | null };
export const reportJob =
  (sql: postgres.Sql, now?: () => Date) =>
  async (p: ReportJob, job: Job): Promise<void> => {
    if (!job.person) throw new Error("A report job needs the admin who asked.");
    const w: ReportWho = { company: job.company, person: job.person, ...(now ? { now: now() } : {}) };
    if (p.again) await runReportAgain(sql, w, p.chatId, p.replyId, p.again.reportId);
    else await answerReport(sql, w, p.chatId, p.replyId, p.text);
  };
