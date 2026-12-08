import type postgres from "postgres";
import { isRef, type Expr } from "../appfile/expr.ts";
import type { Every, Rule, Sheet } from "../appfile/file.ts";
import { addToDate, evaluate } from "../expr/evaluate.ts";
import { renderExpr } from "../expr/render.ts";
import { dayIn, formatDate, formatDay, formatMoney, US, type Formats } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { notRunning, SYSTEM_ID, titleOf, tryLoad, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { sendDigest } from "./digest.ts";
import { savedOn } from "./dates.ts";
import { loadSetup, type LoadedApp } from "./setup.ts";
import { record, WRITERS } from "./write.ts";

// Rows that repeat, from Bike 1's repeats.ts (M32): a rule with no row ("every month on the 1st, add the office rent
// to Expenses"), run each morning. Each date of its schedule from the day it was saved (or its start date, if later)
// up to today adds its rows once (repeat_runs), so a missed day catches up, one row per date, and nothing is added
// twice. A row's values are the rule's own: literals, people, and today, which reads as the date it was due. What it
// adds is added by nobody, unless the rule fills the sheet's creator column. A rule that sends a digest runs on today
// only, at its hour (digest.ts).

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const DAY = 86_400_000;

const toTime = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1–12
const pad = (n: number) => String(n).padStart(2, "0");

export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;

// Is `day` (YYYY-MM-DD) a date of the schedule?
export function isDue(every: Every, day: string): boolean {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  switch (every.unit) {
    case "day":
      return true;
    case "week":
      return ((new Date(toTime(day)).getUTCDay() + 6) % 7) + 1 === every.weekday;
    case "month":
      return d === Math.min(every.day ?? 1, lastDay(y, m));
    case "year":
      return m === every.month && d === Math.min(every.day ?? 1, lastDay(y, m));
  }
}

// The schedule's dates from `from` to `to`, both included, oldest first.
export function datesFor(every: Every, from: string, to: string): string[] {
  const out: string[] = [];
  for (let t = toTime(from); t <= toTime(to); t += DAY) if (isDue(every, iso(t))) out.push(iso(t));
  return out;
}

// The first date of the schedule on or after `day` (a year ahead at most: every schedule has one by then).
export function nextDate(every: Every, day: string, ends?: string): string | null {
  for (let t = toTime(day), stop = t + 366 * DAY; t <= stop; t += DAY) {
    const d = iso(t);
    if (ends && d > ends) return null;
    if (isDue(every, d)) return d;
  }
  return null;
}

// "Every month on the 1st", "Every week on Monday", "Every year on Mar 1" ("1 Mar" day first).
export function everyWords(every: Every, fmt: Formats = US): string {
  switch (every.unit) {
    case "day":
      return "Every day";
    case "week":
      return `Every week on ${WEEKDAYS[(every.weekday ?? 1) - 1]}`;
    case "month":
      return `Every month on the ${ordinal(every.day ?? 1)}`;
    case "year":
      return `Every year on ${formatDay(`2000-${pad(every.month ?? 1)}-${pad(every.day ?? 1)}`, fmt)}`;
  }
}

// The schedule with its start and end, as Customize's When reads it: "Every month on the 1st, from Nov 8, 2026".
export function scheduleWords(rule: Rule, since: string, fmt: Formats = US): string {
  const t = rule.trigger;
  const from = t.starts && t.starts > since ? t.starts : since;
  return `${everyWords(t.every!, fmt)}, from ${formatDate(from, fmt)}${t.ends ? ` until ${formatDate(t.ends, fmt)}` : ""}`;
}

export const isRepeat = (rule: Rule) => rule.trigger.kind === "repeats" && !!rule.trigger.every;

// The first day a repeating rule may add on: the later of the day it was saved and its start date.
export const firstDay = (rule: Rule, saved: string) => (rule.trigger.starts && rule.trigger.starts > saved ? rule.trigger.starts : saved);

// The values one date's row gets: the rule's own, with today read as that date.
export function valuesOn(map: Record<string, unknown>, on: string): Record<string, unknown> {
  const env = { today: on, value: () => null };
  return Object.fromEntries(Object.entries(map).map(([col, e]) => [col, evaluate(e as never, env)]));
}

const hourIn = (at: Date, timeZone: string) => Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(at));

// Every repeating rule due by `at` (its day in the company's time zone): apps in order, rules in file order, dates
// oldest first, so the same days give the same rows. One change set for the morning.
export async function runRepeats(sql: postgres.Sql, company: string, at: Date, opts: { app?: string } = {}): Promise<{ added: number }> {
  const schema = q(schemaFor(company));
  return sql.begin(async (tx) => {
    const [settings] = await tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${schema}.company`);
    const timeZone = settings?.time_zone ?? "UTC";
    const today = dayIn(at, timeZone);
    const setup = await loadSetup(tx, company, today);
    const call: Call = { tx, setup, ctx: { company, person: SYSTEM_ID, way: "rule", today, now: at }, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
    let added = 0;
    for (const app of setup.apps) {
      if (opts.app && app.id !== opts.app && app.key !== opts.app) continue;
      // Only an app's own rules repeat, as in Bike 1.
      for (const rule of app.file.rules ?? []) {
        if (!rule.enabled || !isRepeat(rule)) continue;
        const saved = await savedOn(call, app, rule.id, timeZone);
        if (!saved) continue;
        const to = rule.trigger.ends && rule.trigger.ends < today ? rule.trigger.ends : today;
        // A rule with an hour waits for it today; a digest is about today only, so a missed day isn't sent late.
        const digest = rule.actions.some((a) => a.kind === "digest");
        const dates = datesFor(rule.trigger.every!, firstDay(rule, saved), to).filter(
          (d) => (!digest || d === today) && !(d === today && rule.trigger.hour !== undefined && hourIn(at, timeZone) < rule.trigger.hour),
        );
        const already = new Set((await tx.unsafe<{ on_date: string }[]>(`select on_date from ${schema}.repeat_runs where app = $1 and rule = $2`, [app.id, rule.id])).map((r) => r.on_date));
        for (const on of dates) {
          if (already.has(on)) continue;
          const done = await tx.unsafe(`insert into ${schema}.repeat_runs (app, rule, on_date, ran_at) values ($1, $2, $3, $4) on conflict do nothing returning 1`, [app.id, rule.id, on, at.toISOString()]);
          if (!done.length) continue;
          if (digest) {
            const sheet = app.file.sheets.find((x) => x.id === rule.trigger.sheet);
            const did: string[] = [];
            for (const a of rule.actions) if (a.kind === "digest") did.push(sheet ? await sendDigest(call, app, sheet, rule, a, on) : "skipped: its sheet no longer exists");
            call.runs.push({ app: app.id, rule: rule.id, row: null, on, did, stopped: null });
            added++;
          } else if (await addOn(call, app, rule, on)) added++;
        }
      }
    }
    if (call.changes.length || call.runs.length) await record(call, null);
    return { added };
  });
}

// One date's rows for a repeating rule, through the kernel's own write at the second level of rules, so the sheet's
// rules run on them as on any added row. A row the kernel refuses (a value that no longer fits the sheet) isn't
// added: the run says why, the date stays done, and the other rules and dates go on.
async function addOn(call: Call, app: LoadedApp, rule: Rule, on: string): Promise<boolean> {
  const run = { app: app.id, rule: rule.id, row: null as string | null, on, did: [] as string[], stopped: null as string | null };
  const kept = { changes: call.changes.length, runs: call.runs.length };
  const outer = call.tx;
  const was = { level: call.level, asRule: call.asRule };
  call.runs.push(run);
  try {
    await outer.savepoint(async (sp) => {
      call.tx = sp;
      call.level = 2;
      call.asRule = true;
      for (const a of rule.actions) {
        if (a.kind !== "create_row_in") continue;
        const target = app.file.sheets.find((s) => s.id === a.target.sheet);
        if (!target) {
          run.did.push(`skipped: ${a.target.sheet} no longer exists`);
          continue;
        }
        const id = await WRITERS.add(call, app, target, valuesOn(a.map, on));
        run.row ??= id;
        run.did.push(`added ${target.name}/${await titleOf(call, app, target, (await tryLoad(call, app, target, id))!.data)}`);
      }
    });
    return true;
  } catch (err) {
    if (!(err instanceof KernelError)) throw err;
    call.changes.length = kept.changes;
    call.runs.length = kept.runs;
    call.runs.push({ app: app.id, rule: rule.id, row: null, on, did: ["nothing added"], stopped: err.message });
    return false;
  } finally {
    call.tx = outer;
    call.level = was.level;
    call.asRule = was.asRule;
  }
}

// Customize's preview of one repeating rule (Bike 1's previewRepeat, m32-a): its schedule, the next date, the row it
// adds and the dates it would have added in the last `days` days. Read only: nothing is added for the past dates.
export type RepeatPreview = {
  schedule: string; // "Every month on the 1st, from Nov 8, 2026"
  next: string | null; // "Dec 1, 2026"; null when it ends first
  columns: string[]; // the row it adds, in the sheet's column order
  values: { text: string; person?: boolean }[];
  past: number; // dates in the last `days` days, before today
  pastWords: string; // "Sep 1, Oct 1 and Nov 1, 2026"
};

export function previewRepeat(sheet: Sheet, rule: Rule, today: string, days: number, opts: { personName(id: string): string | undefined; formats?: Formats }): RepeatPreview {
  const t = rule.trigger;
  const every = t.every!;
  const fmt = opts.formats ?? US;
  const map = (rule.actions.find((a) => a.kind === "create_row_in") as { map: Record<string, Expr> } | undefined)?.map ?? {};
  const cols = sheet.columns.filter((c) => c.id in map);
  const past = datesFor(every, addToDate(today, -days, "days"), addToDate(today, -1, "days"));
  const sameYear = past.length > 0 && past[0]!.slice(0, 4) === past.at(-1)!.slice(0, 4);
  const pastWords = sameYear ? `${listWords(past.map((d) => formatDay(d, fmt)))}, ${past[0]!.slice(0, 4)}` : listWords(past.map((d) => formatDate(d, fmt)));
  const next = nextDate(every, firstDay(rule, today), t.ends);
  return {
    schedule: scheduleWords(rule, today, fmt),
    next: next && formatDate(next, fmt),
    columns: cols.map((c) => c.name),
    values: cols.map((c) => valueWords(sheet, every, c.id, map[c.id]!, opts.personName, fmt)),
    past: past.length,
    pastWords,
  };
}

// The day of the schedule a row's date reads on ("The 1st", "Monday", "Mar 1").
const scheduleDay = (every: Every, fmt: Formats) =>
  every.unit === "day" ? "Each day" : every.unit === "week" ? WEEKDAYS[(every.weekday ?? 1) - 1]! : every.unit === "month" ? `The ${ordinal(every.day ?? 1)}` : formatDay(`2000-${pad(every.month ?? 1)}-${pad(every.day ?? 1)}`, fmt);

// One value of the row it adds, as a person reads it.
function valueWords(sheet: Sheet, every: Every, col: string, e: Expr, personName: (id: string) => string | undefined, fmt: Formats): { text: string; person?: boolean } {
  const c = sheet.columns.find((x) => x.id === col);
  if (isRef(e) && e.ref === "today") return { text: scheduleDay(every, fmt) };
  if (c?.type === "person" && typeof e === "string") return { text: personName(e) ?? "", person: true };
  if (c?.type === "choice" && typeof e === "string") return { text: c.options?.find((o) => o.id === e)?.name ?? e };
  if (c?.type === "money" && typeof e === "number") return { text: formatMoney(e, fmt) };
  if ((c?.type === "date" || c?.type === "datetime") && typeof e === "string") return { text: formatDate(e, fmt) };
  if (e === null || typeof e !== "object") return { text: e === null ? "—" : String(e) };
  return { text: renderExpr(e, { column: (id) => sheet.columns.find((x) => x.id === id), otherColumn: (sh, column) => ({ sheet: sh, column }), formats: fmt }) };
}

const listWords = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
