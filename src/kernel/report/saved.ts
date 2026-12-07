// Saved and scheduled reports (F7), from Bike 1's server/kernel/report/saved.ts. An admin saves a report they asked
// for (by its first run, so Run again's runs stay with it) and lists it on Reports. A saved report can be emailed to
// its author every day, every week on a weekday or every month on a day, at 07:00 in the company's time zone. Only
// the author reads, changes or gets it. Each change is an event.
import type postgres from "postgres";
import { dayIn, formatDay, US } from "../../lib/format.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { KernelError } from "../company.ts";
import { logEvent } from "../events.ts";
import { isDue, ordinal } from "../repeats.ts";
import { appNamed, capabilitiesOf, getReport, mustBeAdmin, type StoredReport, type Who } from "./store.ts";
import { when } from "./view.ts";

export type ReportEvery = { unit: "day" } | { unit: "week"; weekday: number } | { unit: "month"; day: number };

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY = 86_400_000;
const shift = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

// A schedule as it may be saved, or a plain reason it can't.
export function checkEvery(e: unknown): ReportEvery {
  const x = (e ?? {}) as { unit?: unknown; weekday?: unknown; day?: unknown };
  const whole = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
  if (x.unit === "day") return { unit: "day" };
  if (x.unit === "week" && whole(x.weekday, 1, 7)) return { unit: "week", weekday: x.weekday as number };
  if (x.unit === "month" && whole(x.day, 1, 31)) return { unit: "month", day: x.day as number };
  if (x.unit === "week") throw new KernelError("Choose a day of the week.");
  if (x.unit === "month") throw new KernelError("Choose a day of the month, from the 1st to the 31st.");
  throw new KernelError("Choose every day, every week or every month.");
}

// Is `day` one of the schedule's dates? A month without the day (the 31st in November) sends on its last day.
export const dueOn = (e: ReportEvery, day: string) => e.unit === "day" || isDue(e, day);

// "Every day", "Every Monday", "Every month on the 1st".
export const everyWords = (e: ReportEvery) => (e.unit === "day" ? "Every day" : e.unit === "week" ? `Every ${WEEKDAYS[e.weekday - 1]}` : `Every month on the ${ordinal(e.day)}`);

// The first date on or after `day` it is sent.
export function nextSend(e: ReportEvery, day: string): string {
  for (let i = 0; i < 31; i++) if (dueOn(e, shift(day, i))) return shift(day, i);
  return day;
}

// The date a send is owed for on `today`: the latest of the schedule's dates in the last week, not before the day the
// schedule was set. A day Bike was down is sent late, once; older ones are skipped.
export function owedOn(e: ReportEvery, since: string, today: string): string | null {
  for (let i = 0; i <= 7; i++) {
    const d = shift(today, -i);
    if (d < since) return null;
    if (dueOn(e, d)) return d;
  }
  return null;
}

const hourIn = (timeZone: string, at: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(at));

// The first day a send can go out: today until its 07:00 has gone, then tomorrow.
function firstSendDay(timeZone: string, now: Date): string {
  const today = dayIn(now, timeZone);
  return hourIn(timeZone, now) >= 7 ? shift(today, 1) : today;
}

type Db = postgres.TransactionSql;
type SavedRow = { id: string; author: string; first_id: string; saved_at: Date; unsaved_at: Date | null; every: ReportEvery | null; every_since: string | null; stopped_why: string | null };
const S = (w: Who) => q(schemaFor(w.company));
const at = (w: Who) => w.now ?? new Date();
const timeZoneOf = async (tx: Db, w: Who) => ((await tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${S(w)}.company`))[0]?.time_zone ?? "UTC");

// The saved report for a run of mine, by its first run; refused for anyone else's report.
async function firstOf(tx: Db, w: Who, reportId: string): Promise<{ first: StoredReport; saved: SavedRow | null }> {
  const r = await getReport(tx, w, reportId);
  const first = r.firstId ? await getReport(tx, w, r.firstId) : r;
  const [saved] = await tx.unsafe<SavedRow[]>(`select * from ${S(w)}.saved_reports where first_id = $1 and author = $2 for update`, [first.id, w.person]);
  return { first, saved: saved ?? null };
}

async function log(tx: Db, w: Who, first: StoredReport, event: string, details: Record<string, unknown> = {}) {
  await logEvent(tx, w.company, { at: at(w), who: w.person, app: await appNamed(tx, w, capabilitiesOf(first.result)[0]), event, details: { report: `“${first.title}”`, ...details }, chat: first.chatId });
}

export async function saveForLater(sql: postgres.Sql, w: Who, reportId: string): Promise<void> {
  await sql.begin(async (tx) => {
    const { first, saved } = await firstOf(tx, w, reportId);
    if (saved && !saved.unsaved_at) return;
    if (saved) await tx.unsafe(`update ${S(w)}.saved_reports set saved_at = $2, unsaved_at = null where id = $1`, [saved.id, at(w).toISOString()]);
    else await tx.unsafe(`insert into ${S(w)}.saved_reports (author, first_id, saved_at) values ($1, $2, $3)`, [w.person, first.id, at(w).toISOString()]);
    await log(tx, w, first, "report.saved");
  });
}

// Unsaving stops its emails too.
export async function unsave(sql: postgres.Sql, w: Who, reportId: string): Promise<void> {
  await sql.begin(async (tx) => {
    const { first, saved } = await firstOf(tx, w, reportId);
    if (!saved || saved.unsaved_at) return;
    await tx.unsafe(`update ${S(w)}.saved_reports set unsaved_at = $2, every = null, every_since = null, stopped_why = null where id = $1`, [saved.id, at(w).toISOString()]);
    await log(tx, w, first, "report.unsaved");
  });
}

// every: null stops the emails.
export async function setSchedule(sql: postgres.Sql, w: Who, reportId: string, every: unknown | null): Promise<void> {
  await sql.begin(async (tx) => {
    const { first, saved } = await firstOf(tx, w, reportId);
    if (!saved || saved.unsaved_at) throw new KernelError("Save the report first.");
    if (every === null) {
      if (!saved.every) return;
      await tx.unsafe(`update ${S(w)}.saved_reports set every = null, every_since = null, stopped_why = null where id = $1`, [saved.id]);
      return log(tx, w, first, "report.unscheduled");
    }
    const e = checkEvery(every);
    await tx.unsafe(`update ${S(w)}.saved_reports set every = $2, every_since = $3, stopped_why = null where id = $1`, [saved.id, tx.json(e as never), firstSendDay(await timeZoneOf(tx, w), at(w))]);
    await log(tx, w, first, "report.scheduled", { every: everyWords(e) });
  });
}

export type SavedState = { saved: boolean; every: ReportEvery | null; next: string | null };

// The panel's Save and schedule: saved or not, how often it's emailed, and the next date.
export async function savedState(sql: postgres.Sql, w: Who, reportId: string): Promise<SavedState> {
  return sql.begin(async (tx) => {
    const { saved } = await firstOf(tx, w, reportId);
    if (!saved || saved.unsaved_at) return { saved: false, every: null, next: null };
    const every = saved.stopped_why ? null : saved.every;
    if (!every) return { saved: true, every: null, next: null };
    const next = nextSend(every, firstSendDay(await timeZoneOf(tx, w), at(w)));
    const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(`${next}T00:00:00Z`));
    return { saved: true, every, next: `${weekday}, ${formatDay(next, US)}` };
  });
}

export type SavedListRow = { reportId: string; title: string; chatId: string | null; apps: string; emailed: string; lastRun: string; at: Date };

// Reports: my saved reports, the one run most recently first, with its apps, how often it's emailed and its last run.
export async function listSaved(sql: postgres.Sql, w: Who): Promise<SavedListRow[]> {
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, w);
    const saved = await tx.unsafe<SavedRow[]>(`select * from ${S(w)}.saved_reports where author = $1 and unsaved_at is null`, [w.person]);
    const timeZone = await timeZoneOf(tx, w);
    const out: SavedListRow[] = [];
    for (const s of saved) {
      const runs = await tx.unsafe<{ id: string; title: string; chat: string | null; result: never; ran_at: Date; first_id: string | null }[]>(
        `select id, title, chat, result, ran_at, first_id from ${S(w)}.reports where (id = $1 or first_id = $1) and author = $2 order by ran_at desc, seq desc`,
        [s.first_id, w.person],
      );
      const last = runs[0];
      const first = runs.find((r) => r.id === s.first_id);
      if (!last || !first) continue;
      const every = s.stopped_why ? null : s.every;
      out.push({ reportId: last.id, title: first.title, chatId: first.chat, apps: capabilitiesOf(last.result).join(", "), emailed: every ? everyWords(every) : "", lastRun: when(last.ran_at, timeZone), at: last.ran_at });
    }
    return out.sort((a, b) => b.at.getTime() - a.at.getTime());
  });
}
