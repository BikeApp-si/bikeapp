// Report runs, kept with their author (and the chat they were asked in, once chats come in F9), from Bike 1's
// server/kernel/report/store.ts: the query, the result, when and as whom. Each run is an event (report.ran), and each
// download another. Only their author reads them.
import type postgres from "postgres";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { KernelError } from "../company.ts";
import { logEvent } from "../events.ts";
import type { ReportQuery, ReportResult } from "./schema.ts";

export type Chart = "bar" | "line" | "none";
export type Series = { column: string; role: "measure" | "comparison" | "target" }[];
export type StoredReport = {
  id: string;
  chatId: string | null;
  messageId: string | null;
  firstId: string | null;
  title: string;
  query: ReportQuery;
  chart: Chart;
  series: Series;
  how: string[];
  missing: string | null;
  sentence: string;
  result: ReportResult;
  ranAt: Date;
  ranAs: string;
};
export type Who = { company: string; person: string; now?: Date };
type Db = postgres.TransactionSql;

type ReportRow = { id: string; author: string; chat: string | null; message: string | null; first_id: string | null; title: string; query: ReportQuery; chart: Chart; series: Series; how: string[]; missing: string | null; sentence: string; result: ReportResult; ran_at: Date };
const asStored = (r: ReportRow): StoredReport => ({
  id: r.id,
  chatId: r.chat,
  messageId: r.message,
  firstId: r.first_id,
  title: r.title,
  query: r.query,
  chart: r.chart,
  series: r.series,
  how: r.how,
  missing: r.missing,
  sentence: r.sentence,
  result: r.result,
  ranAt: r.ran_at,
  ranAs: r.author,
});

// Apps a run read, by name, for the event and the card ("Spend, Tools and budgets").
export const capabilitiesOf = (result: ReportResult) => [...new Set(result.sources.map((s) => s.capability))];

const S = (w: Who) => q(schemaFor(w.company));

export async function mustBeAdmin(tx: Db, w: Who) {
  const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${S(w)}.people where id = $1`, [w.person]);
  if (!p?.admin) throw new KernelError("Only admins can do that.");
}

// The app a report's first source is in, by name, for its events.
export async function appNamed(tx: Db, w: Who, name: string | undefined): Promise<string | null> {
  if (!name) return null;
  const [a] = await tx.unsafe<{ id: string }[]>(`select a.id from ${S(w)}.apps a join ${S(w)}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null and v.file ->> 'name' = $1`, [name]);
  return a?.id ?? null;
}

export async function saveReport(
  tx: Db,
  w: Who,
  r: { chatId?: string | null; messageId?: string | null; firstId?: string | null; title: string; query: ReportQuery; chart: Chart; series?: Series; how: string[]; missing: string | null; sentence: string; result: ReportResult; ranAt?: Date },
): Promise<StoredReport> {
  await mustBeAdmin(tx, w);
  const ranAt = r.ranAt ?? w.now ?? new Date();
  const [row] = await tx.unsafe<ReportRow[]>(
    `insert into ${S(w)}.reports (author, chat, message, first_id, title, query, chart, series, how, missing, sentence, result, ran_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning *`,
    [w.person, r.chatId ?? null, r.messageId ?? null, r.firstId ?? null, r.title, tx.json(r.query as never), r.chart, tx.json((r.series ?? []) as never), tx.json(r.how as never), r.missing, r.sentence, tx.json(r.result as never), ranAt.toISOString()],
  );
  await logEvent(tx, w.company, { at: ranAt, who: w.person, app: await appNamed(tx, w, capabilitiesOf(r.result)[0]), event: "report.ran", details: { report: `“${r.title}”`, rowsRead: r.result.sources[0]?.read ?? 0 }, chat: r.chatId ?? null });
  return asStored(row!);
}

// One of my reports; anyone else's is refused as not there.
export async function getReport(tx: Db, w: Who, id: string): Promise<StoredReport> {
  await mustBeAdmin(tx, w);
  const [r] = await tx.unsafe<ReportRow[]>(`select * from ${S(w)}.reports where id = $1 and author = $2`, [id, w.person]);
  if (!r) throw new KernelError("That report doesn't exist.");
  return asStored(r);
}

// The runs of a chat (or of one report and its Run again's), oldest first.
export async function reportsIn(tx: Db, w: Who, chatId: string): Promise<StoredReport[]> {
  await mustBeAdmin(tx, w);
  return [...(await tx.unsafe<ReportRow[]>(`select * from ${S(w)}.reports where chat = $1 and author = $2 order by ran_at, seq`, [chatId, w.person]))].map(asStored);
}

export async function runsOf(tx: Db, w: Who, firstId: string): Promise<StoredReport[]> {
  await mustBeAdmin(tx, w);
  return [...(await tx.unsafe<ReportRow[]>(`select * from ${S(w)}.reports where (id = $1 or first_id = $1) and author = $2 order by ran_at, seq`, [firstId, w.person]))].map(asStored);
}

export async function recordDownload(tx: Db, w: Who, r: StoredReport, kind: "csv" | "pdf") {
  await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, event: "report.downloaded", details: { report: r.title, as: kind.toUpperCase() }, chat: r.chatId });
}
