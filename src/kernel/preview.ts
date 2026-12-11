// What a rule would have done on the last 90 days, before it is saved (Bike 1's preview.ts, 5j, 6f). Read-only:
// nothing is written. The kernel replays the rule over the rows and change sets of those days; the AI never works it
// out. Conditions are checked against each row as it is now.
import type postgres from "postgres";
import type { Action, Rule, Sheet } from "../appfile/file.ts";
import { addToDate, evaluate } from "../expr/evaluate.ts";
import { dayIn } from "../lib/format.ts";
import { titleOf, type Call, type Ctx, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { baseDate } from "./dates.ts";
import { envFor, withOtherRows } from "./env.ts";
import { asPerson } from "./reads.ts";
import { datesFor, isRepeat, previewRepeat, valuesOn, type RepeatPreview } from "./repeats.ts";
import { companyFormats } from "./settings.ts";
import { checkRule } from "./rule-set.ts";
import { fromColumns, tableOf, type LoadedApp } from "./setup.ts";

export const PREVIEW_DAYS = 90;

export type PreviewItem = { rowId: string; title: string; on: string; did: string[] };
export type RulePreview = { items: PreviewItem[]; summary: string };

// Admins only: a rule is previewed while it is being written, before anything is saved, so it is checked on its own
// against the app its trigger is on.
export async function previewRule(sql: postgres.Sql, ctx: Ctx, appRef: string, rule: Rule): Promise<RulePreview> {
  const at = ctx.now ?? new Date();
  return asPerson(sql, ctx.company, ctx.person, at, (call) => previewOn({ ...call, ctx: { ...call.ctx, now: at } }, appRef, rule));
}

// Customize's preview of one repeating rule (Bike 1's previewRepeatRule, m32-a): its schedule, next date, the row it
// adds and its past dates. Admins only; the rule is checked against its app first.
export async function previewRepeatRule(sql: postgres.Sql, ctx: Ctx, appRef: string, rule: Rule): Promise<RepeatPreview> {
  return asPerson(sql, ctx.company, ctx.person, ctx.now ?? new Date(), async (call) => {
    if (!call.setup.people.get(call.ctx.person)?.admin) throw new KernelError("Only admins can do that.");
    const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef);
    if (!app) throw new KernelError("That app doesn't exist.");
    const errors = checkRule(new Map(call.setup.apps.map((a) => [a.id, a.file])), new Set(call.setup.people.keys()), app.id, rule);
    if (errors.length) throw new KernelError("That rule isn't valid.", errors);
    const sheet = app.file.sheets.find((s) => s.id === rule.trigger.sheet)!;
    return previewRepeat(sheet, rule, call.setup.today, PREVIEW_DAYS, { personName: (id) => call.setup.people.get(id)?.name, formats: await companyFormats(call.tx, call.ctx.company) });
  });
}

// The same, inside a read that is already open (a plan's preview replays several rules).
export async function previewOn(call: Call, appRef: string, rule: Rule): Promise<RulePreview> {
  if (!call.setup.people.get(call.ctx.person)?.admin) throw new KernelError("Only admins can do that.");
  const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef);
  if (!app) throw new KernelError("That app doesn't exist.");
  const files = new Map(call.setup.apps.map((a) => [a.id, a.file]));
  const errors = checkRule(files, new Set(call.setup.people.keys()), app.id, rule);
  if (errors.length) throw new KernelError("That rule isn't valid.", errors);
  const sheet = app.file.sheets.find((s) => s.id === rule.trigger.sheet)!;
  const today = call.setup.today;
  const from = addToDate(today, -PREVIEW_DAYS, "days");
  const items: PreviewItem[] = [];

  // A repeating rule has no row; its occasions are the dates of its schedule before today.
  if (isRepeat(rule)) {
    const words = sheet.row ?? { one: "row", many: "rows" };
    for (const on of datesFor(rule.trigger.every!, from, addToDate(today, -1, "days"))) {
      const added: string[] = [];
      for (const a of rule.actions) if (a.kind === "create_row_in") added.push(await titleOf(call, app, sheet, valuesOn(a.map, on)));
      items.push({ rowId: "", title: added.join(", "), on, did: added.map((t) => `add ${t}`) });
    }
    const n = items.length;
    return { items, summary: n ? `On your last ${PREVIEW_DAYS} days, this rule would have added ${n} ${n === 1 ? words.one : words.many}.` : `On your last ${PREVIEW_DAYS} days, this rule wouldn't have added any.` };
  }
  for (const o of await occasions(call, app, sheet, rule, from)) {
    const data = o.worked ? o.data : await withOtherRows(call, app, sheet, o.rowId, o.data);
    if (rule.condition && evaluate(rule.condition, await envFor(call, app, sheet, o.rowId, data, [rule.condition])) !== true) continue;
    const did: string[] = [];
    for (const a of rule.actions) did.push(describe(call, app, sheet, a, data));
    items.push({ rowId: o.rowId, title: await titleOf(call, app, sheet, data), on: o.on, did });
  }
  items.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
  return { items, summary: summarise(app, sheet, rule, items.length) };
}

// Each time the rule's trigger happened in the window: which row, on which day, with the row as read now (and, for a
// date rule, its values already worked out).
type Occasion = { rowId: string; on: string; data: Data; worked: boolean };
async function occasions(call: Call, app: LoadedApp, sheet: Sheet, rule: Rule, from: string): Promise<Occasion[]> {
  const t = rule.trigger;
  const s = `"${call.setup.schema}"`;
  const [settings] = await call.tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${s}.company`);
  const timeZone = settings?.time_zone ?? "UTC";
  const live = (await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} order by __seq`)).map((r) => ({ id: r.__id as string, data: fromColumns(sheet, r), createdAt: r.__created_at as Date }));
  const start = new Date(`${from}T00:00:00Z`);

  if (t.kind === "date_reached") {
    const out: Occasion[] = [];
    for (const r of live) {
      const data = await withOtherRows(call, app, sheet, r.id, r.data);
      const base = baseDate(sheet, rule, data, r.createdAt, timeZone);
      const on = base && addToDate(base, t.offsetDays ?? 0, "days");
      if (on && on >= from && on <= call.setup.today) out.push({ rowId: r.id, on, data, worked: true });
    }
    return out;
  }
  // A new row enters the start step as it is added.
  if (t.kind === "row_created" || (t.kind === "enters_step" && sheet.steps?.find((x) => x.id === t.step)?.start))
    return live.filter((r) => r.createdAt >= start).map((r) => ({ rowId: r.id, on: dayIn(r.createdAt, timeZone), data: r.data, worked: false }));
  // Moves and edits, as the change sets recorded them: a change whose after differs from its before.
  const watched = t.kind === "enters_step" ? sheet.columns.find((c) => c.type === "step")?.id : t.field;
  if (!watched) return [];
  const changes = await call.tx.unsafe<{ row_id: string; before: Data | null; after: Data | null; at: Date }[]>(
    `select c.row_id, c.before, c.after, cs.at from ${s}.changes c join ${s}.change_sets cs on cs.id = c.change_set
     where c.app = $1 and c.sheet = $2 and c.op in ('change', 'move') and cs.at >= $3 and cs.at <= $4 order by cs.seq, c.n`,
    [app.id, sheet.id, start.toISOString(), (call.ctx.now ?? new Date()).toISOString()],
  );
  const byId = new Map(live.map((r) => [r.id, r]));
  const out: Occasion[] = [];
  for (const c of changes) {
    const was = c.before?.[watched] ?? null;
    const is = c.after?.[watched] ?? null;
    const hit = t.kind === "enters_step" ? is === t.step && was !== t.step : JSON.stringify(was) !== JSON.stringify(is);
    const row = byId.get(c.row_id);
    if (hit && row) out.push({ rowId: row.id, on: dayIn(c.at, timeZone), data: row.data, worked: false });
  }
  return out;
}

function describe(call: Call, app: LoadedApp, sheet: Sheet, a: Action, data: Data): string {
  const people = call.setup.people;
  const name = (id: unknown) => (typeof id === "string" ? people.get(id)?.name : undefined);
  const step = (id: string | undefined) => sheet.steps?.find((s) => s.id === id)?.name ?? id;
  const ref = "target" in a ? (a.target.capability ?? app.id) : undefined;
  const target = ref ? call.setup.apps.find((x) => x.id === ref || `@app:${x.key}` === ref) : undefined;
  switch (a.kind) {
    case "move_to_step":
      return `move it to ${step(a.step)}`;
    case "ask_person": {
      const who = a.person ? name(a.person) : a.managerOf ? name(people.get(String(data[a.managerOf] ?? ""))?.manager) : a.via ? undefined : name(data[a.column ?? ""]);
      return `ask ${who ?? "the person it names"}${a.step ? ` at ${step(a.step)}` : ""}`;
    }
    case "create_row_in":
      return `start a row in ${target?.file.name ?? "another app"}`;
    case "update_row_in":
      return a.via === undefined ? `set ${Object.keys(a.map).map((c) => sheet.columns.find((x) => x.id === c)?.name ?? c).join(", ")}` : `update its row in ${target?.file.name ?? "another app"}`;
    case "notify":
      return `tell ${[...(a.people ?? []).map(name), ...(a.columns ?? []).map((c) => name(data[c]))].filter(Boolean).join(", ") || "nobody"}`;
    case "ai_step":
      return "queue an AI step";
    case "draft_in_books":
      return `draft ${a.document === "invoice" ? "an invoice" : "a bill"} in Accounts`;
    case "digest":
      return `list it in the email to ${a.people.map(name).filter(Boolean).join(", ") || "nobody"}`;
  }
}

// The summary line, from the rule's first action: "On your last 90 days, this rule would have moved 3 contracts to
// Renewal due."
function summarise(app: LoadedApp, sheet: Sheet, rule: Rule, n: number): string {
  if (!n) return `On your last ${PREVIEW_DAYS} days, this rule wouldn't have run.`;
  const words = sheet.row ?? { one: "row", many: "rows" };
  const rowsWord = `${n} ${n === 1 ? words.one : words.many}`;
  const a = rule.actions[0]!;
  const step = (id: string | undefined) => sheet.steps?.find((s) => s.id === id)?.name ?? id;
  const lead = `On your last ${PREVIEW_DAYS} days, this rule would have`;
  switch (a.kind) {
    case "move_to_step":
      return `${lead} moved ${rowsWord} to ${step(a.step)}.`;
    case "ask_person":
      return a.step ? `${lead} moved ${rowsWord} to ${step(a.step)} for someone to act on.` : `${lead} asked someone about ${rowsWord}.`;
    case "create_row_in": {
      const other = a.target.capability && a.target.capability !== app.id && a.target.capability !== `@app:${app.key}`;
      return `${lead} started ${n} ${n === 1 ? "row" : "rows"} in ${other ? "another app" : sheet.name} from ${rowsWord}.`;
    }
    case "update_row_in":
      return a.via === undefined ? `${lead} changed ${rowsWord}.` : `${lead} updated the linked row of ${rowsWord}.`;
    case "notify":
      return `${lead} sent a reminder about ${rowsWord}.`;
    case "ai_step":
      return `${lead} queued an AI step for ${rowsWord}.`;
    case "draft_in_books":
      return `${lead} drafted ${n === 1 ? (a.document === "invoice" ? "an invoice" : "a bill") : `${n} ${a.document}s`} in Accounts from ${rowsWord}.`;
    case "digest":
      return `${lead} listed ${rowsWord} in its emails.`;
  }
}
