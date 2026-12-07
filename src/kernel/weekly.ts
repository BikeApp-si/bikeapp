import type postgres from "postgres";
import type { Sheet } from "../appfile/file.ts";
import { dayIn, formatDay, US, type Formats } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { canAtAll, may, titleOf, tryLoad, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { runKey } from "./rule-set.ts";
import { companyFormats } from "./settings.ts";
import type { LoadedApp } from "./setup.ts";
import { itemsFor, readCall } from "./waiting.ts";

// What changed this week, from Bike 1's weekly.ts (M34): every Monday from 07:00, each admin gets one email about
// last week, Monday to Sunday in the company's time zone. The kernel counts it from the change sets, rule runs and
// events, for the apps that admin can see, and words it in fixed sentences; no AI. A quiet week still sends a short
// one. At most one per admin and week (weekly_emails).

export type WeeklyLine = { app: string; text: string };
export type WeeklyWait = WeeklyLine & { title: string; appId: string; sheetId: string; rowId: string };
export type Weekly = {
  weekOf: string; // the Monday
  through: string; // the Sunday
  range: string; // "Oct 19–25"
  days: string; // "Monday Oct 19 to Sunday Oct 25"
  added: WeeklyLine[]; // per app: added and moved on
  rules: string | null;
  stopped: WeeklyLine[];
  waiting: WeeklyWait[]; // the 3 that have waited longest
  quiet: boolean;
};

type ChangeRow = { way: string; app: string; sheet: string; op: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null };
type RunRow = { at: Date; app: string; rule: string; row_id: string | null; on_date: string | null; stopped: string | null };
type EventRow = { at: Date; app: string | null; event: string; details: Record<string, unknown> };

const DAY = 86_400_000;
export const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay(); // 0 Sunday, 1 Monday
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const listOf = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));

// "Oct 19–25", "Oct 26–Nov 1"; "19–25 Oct" where days come first.
export function weekRange(weekOf: string, fmt: Formats = US): string {
  const end = addDays(weekOf, 6);
  const [a, b] = [formatDay(weekOf, fmt), formatDay(end, fmt)];
  const sameMonth = weekOf.slice(0, 7) === end.slice(0, 7);
  if (!sameMonth) return `${a}–${b}`;
  return fmt.dates === "dmy" ? `${a.split(" ")[0]}–${b}` : `${a}–${b.split(" ")[1]}`;
}

// Per app: "1 candidate and 6 interviews added · 2 moved on, 1 to Hired".
function appLine(app: LoadedApp, changes: ChangeRow[]): string | null {
  const added = new Map<string, number>(); // sheet id → rows added
  let imported = 0;
  let moved = 0;
  const reached = new Map<string, number>(); // end step → moves into it
  for (const c of changes) {
    const sheet = app.file.sheets.find((s) => s.id === c.sheet);
    if (!sheet) continue;
    if (c.op === "add") {
      added.set(sheet.id, (added.get(sheet.id) ?? 0) + 1);
      if (c.way === "import") imported++;
    } else if (c.op === "move") {
      const col = sheet.columns.find((x) => x.type === "step")?.id;
      const to = col ? sheet.steps?.find((x) => x.id === c.after?.[col]) : undefined;
      if (!col || c.before?.[col] === c.after?.[col]) continue;
      moved++;
      if (to?.end) reached.set(to.name, (reached.get(to.name) ?? 0) + 1);
    }
  }
  const parts: string[] = [];
  if (added.size) {
    const each = app.file.sheets.filter((s) => added.has(s.id)).map((s) => count(added.get(s.id)!, (s.row?.one ?? "row").toLowerCase(), (s.row?.many ?? "rows").toLowerCase()));
    parts.push(`${listOf(each)} added${imported ? `, ${imported.toLocaleString("en-US")} of them from imports` : ""}`);
  }
  if (moved) parts.push([`${moved.toLocaleString("en-US")} moved on`, ...[...reached].map(([step, n]) => `${n.toLocaleString("en-US")} to ${step}`)].join(", "));
  return parts.length ? parts.join(" · ") : null;
}

// A rule's row, when the admin may see it: its title, or null.
async function seenRow(call: Call, app: LoadedApp, id: string): Promise<{ sheet: Sheet; title: string } | null> {
  for (const sheet of app.file.sheets) {
    const row = await tryLoad(call, app, sheet, id);
    if (row) return (await may(call, app, sheet, "see", row)) ? { sheet, title: await titleOf(call, app, sheet, row.data) } : null;
  }
  return null;
}

// Last week as one admin sees it: the apps they can see, the rows they may read, their own reports' problems.
export async function weekSummary(call: Call, weekOf: string, now: Date): Promise<Weekly> {
  if (!call.setup.people.get(call.ctx.person)?.admin) throw new KernelError("Only admins can do that.");
  const s = q(call.setup.schema);
  const fmt = await companyFormats(call.tx, call.ctx.company);
  const [{ time_zone: tz } = { time_zone: "UTC" }] = await call.tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${s}.company`);
  const through = addDays(weekOf, 6);
  const inWeek = (col: string) => `(${col} at time zone $1)::date between $2::date and $3::date`;
  const week = [tz, weekOf, through];

  const apps: LoadedApp[] = [];
  for (const app of call.setup.apps) {
    for (const sheet of app.file.sheets)
      if (await canAtAll(call, app, sheet, "see")) {
        apps.push(app);
        break;
      }
  }
  const appOf = (ref: string | null) => apps.find((a) => a.id === ref || a.key === ref);

  // Rows added and moved by people; an undo or a Customize change isn't counted as work done, and what rules did is
  // counted under Rules ran (as Bike 1 counted its row.created and row.step entries).
  const changes = await call.tx.unsafe<ChangeRow[]>(
    `select cs.way, c.app, c.sheet, c.op, c.before, c.after from ${s}.changes c join ${s}.change_sets cs on cs.id = c.change_set
     where ${inWeek("cs.at")} and cs.undoes is null and not c.by_rule and not exists (select 1 from ${s}.app_changes a where a.change_set = cs.id) order by cs.seq, c.n`,
    week,
  );
  const runs = await call.tx.unsafe<RunRow[]>(
    `select cs.at, r.app, r.rule, r.row_id, r.on_date::text, r.stopped from ${s}.rule_runs r join ${s}.change_sets cs on cs.id = r.change_set where ${inWeek("cs.at")} order by cs.seq, r.n`,
    week,
  );
  // A report's problem only for its author: the chat it came from is theirs.
  const events = await call.tx.unsafe<EventRow[]>(
    `select e.at, e.app, e.event, e.details from ${s}.events e join ${s}.chats c on c.id = e.chat and c.author = $4
     where ${inWeek("e.at")} and e.event in ('report.unscheduled', 'report.emailed') order by e.seq`,
    [...week, call.ctx.person],
  );

  const added: WeeklyLine[] = [];
  const ran = new Map<string, number>();
  for (const app of apps) {
    const line = appLine(app, changes.filter((c) => appOf(c.app) === app));
    if (line) added.push({ app: app.file.name, text: line });
    const n = runs.filter((r) => appOf(r.app) === app && !r.stopped).length;
    if (n) ran.set(app.file.name, n);
  }

  const stops: { at: Date; line: WeeklyLine }[] = [];
  for (const r of runs) {
    const app = appOf(r.app);
    if (!r.stopped || !app) continue;
    const rule = `“${call.setup.rules.find((e) => e.capabilityId === app.id && runKey(e) === r.rule)?.rule.text ?? r.rule}”`;
    const row = r.row_id ? await seenRow(call, app, r.row_id) : null;
    if (r.row_id && !row) continue;
    const text = r.stopped.startsWith("not run: ")
      ? `${rule} didn't run on ${row?.title}: ${r.stopped.slice("not run: ".length)}.`
      : r.on_date
        ? `${rule} added nothing on ${formatDay(r.on_date, fmt)}: ${r.stopped}`
        : `${rule} stopped on ${row?.title}: ${r.stopped}`;
    stops.push({ at: r.at, line: { app: app.file.name, text } });
  }
  for (const e of events) {
    const d = e.details;
    if (e.app && !appOf(e.app)) continue;
    const app = appOf(e.app)?.file.name ?? "Reports";
    if (e.event === "report.unscheduled" && d.why) stops.push({ at: e.at, line: { app, text: `${d.report} is no longer emailed: ${d.why}` } });
    if (e.event === "report.emailed" && d.problem) stops.push({ at: e.at, line: { app, text: `${d.report} was emailed without its numbers: ${d.problem}` } });
  }
  const stopped = stops.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()).map((x) => x.line);

  const total = [...ran.values()].reduce((a, b) => a + b, 0);
  const each = [...ran].sort((a, b) => b[1] - a[1] || apps.findIndex((x) => x.file.name === a[0]) - apps.findIndex((x) => x.file.name === b[0]));
  const rules = !total ? null : each.length === 1 ? `Rules ran ${total === 1 ? "once" : `${total} times`}, in ${each[0]![0]}.` : `Rules ran ${total} times: ${listOf(each.map(([app, n]) => `${n} in ${app}`))}.`;

  const days = `Monday ${formatDay(weekOf, fmt)} to Sunday ${formatDay(through, fmt)}`;
  return { weekOf, through, range: weekRange(weekOf, fmt), days, added, rules, stopped, waiting: await waitedLongest(call, apps, now), quiet: !added.length && !total && !stopped.length };
}

// The 3 rows that have waited longest on someone, among those this admin may read; oldest first.
async function waitedLongest(call: Call, apps: LoadedApp[], now: Date): Promise<WeeklyWait[]> {
  const all = [];
  for (const [id, p] of call.setup.people)
    for (const item of await itemsFor(call, id)) if (apps.some((a) => a.id === item.app) && item.at <= now) all.push({ person: p.name, item });
  all.sort((a, b) => a.item.at.getTime() - b.item.at.getTime() || a.item.title.localeCompare(b.item.title));
  const out: WeeklyWait[] = [];
  for (const { person, item } of all) {
    if (out.length === 3) break;
    if (out.some((o) => o.rowId === item.rowId)) continue;
    const app = apps.find((a) => a.id === item.app)!;
    const sheet = app.file.sheets.find((x) => x.id === item.sheetId)!;
    const row = await tryLoad(call, app, sheet, item.rowId);
    if (!row || !(await may(call, app, sheet, "see", row))) continue;
    const days = Math.floor((now.getTime() - item.at.getTime()) / DAY);
    const long = days < 1 ? "since today" : count(days, "day");
    out.push({ app: item.appName, title: item.title, text: `waits on ${person} · ${long}${item.step ? ` in ${item.step}` : ""}`, appId: item.app, sheetId: item.sheetId, rowId: item.rowId });
  }
  return out;
}

// From the hourly tick (from 07:00): on a Monday, each admin not yet emailed this week gets last week's summary,
// worked out as them. Written to the outbox in one transaction, sent after it commits.
export async function queueWeeklyEmails(sql: postgres.Sql, company: string, at: Date): Promise<{ queued: number }> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    const [settings] = await tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${s}.company`);
    const today = dayIn(at, settings?.time_zone ?? "UTC");
    if (weekday(today) !== 1) return { queued: 0 };
    const weekOf = addDays(today, -7);
    const admins = await tx.unsafe<{ id: string }[]>(
      `select id from ${s}.people p where admin and not exists (select 1 from ${s}.weekly_emails w where w.person = p.id and w.week_of = $1) order by seq`,
      [weekOf],
    );
    let queued = 0;
    for (const a of admins) {
      const week = await weekSummary(await readCall(tx, company, a.id, today), weekOf, at);
      // Once per admin and week, even when two ticks overlap.
      const fresh = await tx.unsafe(`insert into ${s}.weekly_emails (person, week_of, quiet, queued_at) values ($1, $2, $3, $4) on conflict do nothing returning 1`, [a.id, weekOf, week.quiet, at.toISOString()]);
      if (!fresh.length) continue;
      await tx.unsafe(`insert into ${s}.outbox (person, kind, payload, created_at) values ($1, 'weekly', $2, $3)`, [a.id, tx.json(week as never), at.toISOString()]);
      queued++;
    }
    return { queued };
  });
}
