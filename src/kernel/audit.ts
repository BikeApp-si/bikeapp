// The Audit log (Bike 1's 9a, F12): every change in the company, exactly as recorded, for admins only. It is a view
// of the record, nothing of its own: each change set says what rows it changed (one entry per app it touched, and
// one per rule that ran in it), and the events table says the rest (a sign-in, a report run, a Customize change).
// Newest first, in the order things happened; searchable, filtered by app and person, and downloaded as CSV. A change
// set's entry carries its id, so the page offers Undo through the kernel's own undo.
import { ledgerOf, type Sheet } from "../appfile/file.ts";
import { detailsText } from "../lib/audit-text.ts";
import { toCsv } from "../lib/csv.ts";
import { formatUtc } from "../lib/format.ts";
import { titleOf, type Call, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { q } from "../tables/ddl.ts";
import { fromColumns, tableOf, type LoadedApp } from "./setup.ts";

export type AuditFilter = { search?: string; app?: string; who?: string };
export type AuditEntry = {
  at: Date;
  who: string; // an email, rule:<id>, or Bike
  app: string | null; // the app's name
  appId: string | null;
  event: string;
  details: Record<string, unknown>;
  text: string; // the details as one line
  changeSet: string | null; // undoable through it
  undone: boolean;
  chat: string | null;
};
export type AuditPage = { entries: AuditEntry[]; matching: number; total: number };

// How far back the log reads at once; older entries come with the CSV's full read.
const RECENT = 5000;

export function mustBeAdmin(call: Call) {
  if (!call.setup.people.get(call.ctx.person)?.admin) throw new KernelError("Only admins can read the Audit log.");
}

type SetRow = { id: string; seq: string; at: Date; who: string | null; agent: string | null; way: string; undoes: string | null; undone: boolean; customize: boolean };
type ChangeRow = { change_set: string; n: number; app: string; sheet: string; row_id: string; op: string; before: Data | null; after: Data | null; by_rule: boolean };
type EventRow = { seq: string; at: Date; who: string | null; agent: string | null; app: string | null; event: string; details: Record<string, unknown>; chat: string | null };

const rowCount = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// A stored value as the log records it: a choice's name, a person's email, money in whole units, the rest as stored.
function plain(call: Call, sheet: Sheet, col: string, v: unknown): unknown {
  const c = sheet.columns.find((x) => x.id === col);
  if (v === null || v === undefined) return null;
  if (c?.type === "choice") return c.options?.find((o) => o.id === v)?.name ?? v;
  if (c?.type === "person") return call.setup.people.get(String(v))?.email ?? v;
  if (c?.type === "money" && typeof v === "number") return v / 100;
  return v;
}

async function rowEntry(call: Call, app: LoadedApp, sheet: Sheet, list: ChangeRow[]): Promise<{ event: string; details: Record<string, unknown> }> {
  const title = async (c: ChangeRow) => (await titleOf(call, app, sheet, (c.after ?? c.before ?? {}) as Data)) || (sheet.row?.one ?? "row");
  const rows = [...new Set(list.map((c) => c.row_id))];
  if (rows.length > 1) {
    const titles: string[] = [];
    for (const id of rows) titles.push(await title(list.find((c) => c.row_id === id)!));
    const ops = new Set(list.map((c) => c.op));
    const event = ops.size === 1 && ops.has("add") ? "rows.created" : ops.size === 1 && ops.has("delete") ? "rows.deleted" : "rows.updated";
    return { event, details: { sheet: sheet.name, rows: titles } };
  }
  const first = list[0]!;
  const last = list.at(-1)!;
  const base = { sheet: sheet.name, row: await title(last) };
  if (list.some((c) => c.op === "add")) {
    // A ledger's reversal (Bike 1's M29): the entry it reverses, and the entry that does.
    const reverses = ledgerOf(sheet)?.reverses;
    const of = reverses ? (last.after as Data | null)?.[reverses] : null;
    if (typeof of !== "string") return { event: "row.created", details: base };
    const [r] = await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} where __id = $1`, [of]);
    return { event: "row.reversed", details: { sheet: sheet.name, row: r ? await titleOf(call, app, sheet, fromColumns(sheet, r)) : base.row, by: base.row } };
  }
  if (list.some((c) => c.op === "delete")) return { event: "row.deleted", details: base };
  const before = first.before ?? {};
  const after = last.after ?? {};
  const stepCol = sheet.columns.find((c) => c.type === "step")?.id;
  const changes = sheet.columns
    .filter((c) => c.type !== "step" && c.type !== "computed" && !same(before[c.id], after[c.id]))
    .map((c) => ({ name: c.name, from: plain(call, sheet, c.id, before[c.id]), to: plain(call, sheet, c.id, after[c.id]) }));
  if (stepCol && !same(before[stepCol], after[stepCol])) {
    const step = (id: unknown) => sheet.steps?.find((s) => s.id === id)?.name ?? null;
    return { event: "row.step", details: { ...base, from: step(before[stepCol]), to: step(after[stepCol]), ...(changes.length ? { changes } : {}) } };
  }
  return { event: "row.updated", details: { ...base, changes } };
}

// Every entry, newest first, before the filters.
async function entriesOf(call: Call, limit: number): Promise<AuditEntry[]> {
  const s = q(call.setup.schema);
  const sets = await call.tx.unsafe<SetRow[]>(
    `select cs.id, cs.seq::text, cs.at, cs.who, cs.agent, cs.way, cs.undoes,
       exists (select 1 from ${s}.change_sets u where u.undoes = cs.id) as undone,
       exists (select 1 from ${s}.app_changes a where a.change_set = cs.id) as customize
     from ${s}.change_sets cs order by cs.seq desc limit ${limit}`,
  );
  const ids = sets.map((x) => x.id);
  const changes = ids.length
    ? await call.tx.unsafe<ChangeRow[]>(`select change_set, n, app, sheet, row_id, op, before, after, by_rule from ${s}.changes where change_set = any($1::uuid[]) order by change_set, n`, [ids])
    : [];
  const runs = ids.length
    ? await call.tx.unsafe<{ change_set: string; app: string; rule: string; row_id: string | null; did: string }[]>(`select change_set, app, rule, row_id, did from ${s}.rule_runs where change_set = any($1::uuid[]) order by change_set, n`, [ids])
    : [];
  const events = await call.tx.unsafe<EventRow[]>(`select seq::text, at, who, agent, app, event, details, chat from ${s}.events order by seq desc limit ${limit}`);
  const chats = new Set((await call.tx.unsafe<{ id: string }[]>(`select id from ${s}.chats where author = $1`, [call.ctx.person])).map((c) => c.id));
  const agents = new Map((await call.tx.unsafe<{ id: string; name: string }[]>(`select id::text, name from ${s}.agents`)).map((a) => [a.id, a.name]));
  const email = (id: string | null) => (id ? (call.setup.people.get(id)?.email ?? "Someone") : "Bike");
  // A change names its app by key, a rule run and an event by id. A deleted app is no longer in the kernel's apps; its
  // entries stay, read with its last version.
  const deleted = await call.tx.unsafe<LoadedApp[]>(
    `select a.id, a.key, a.version, v.file from ${s}.apps a join ${s}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is not null`,
  );
  const appBy = (ref: string | null) => (ref ? [...call.setup.apps, ...deleted].find((a) => a.id === ref || a.key === ref) : undefined);
  const appName = (ref: string | null) => (ref ? (appBy(ref)?.file.name ?? ref) : null);
  // A change set and an event keep the agent's name (the write's ctx.agent); an id is read as its name.
  // A change from an update note (update-notes.ts) or an email (replies, email in) says so.
  const via = (agent: string | null, way?: string) => (agent ? { via: `via ${agents.get(agent) ?? agent}` } : way === "note" ? { via: "via an update note" } : way === "email" ? { via: "by email" } : {});

  type Placed = AuditEntry & { order: [number, number] }; // time, then the record's own order
  const out: Placed[] = [];
  for (const set of sets) {
    const mine = changes.filter((c) => c.change_set === set.id);
    const at = new Date(set.at);
    if (set.customize) continue; // its customize.saved event says it, with the change set to undo
    if (set.undoes) {
      out.push({ at, who: email(set.who), app: appName(mine[0]?.app ?? null), appId: appBy(mine[0]?.app ?? null)?.id ?? mine[0]?.app ?? null, event: "change.undone", details: { undid: rowCount(new Set(mine.map((c) => c.row_id)).size), ...via(set.agent) }, text: "", changeSet: null, undone: false, chat: null, order: [at.getTime(), Number(set.seq) * 2] });
      continue;
    }
    const groups = new Map<string, ChangeRow[]>();
    for (const c of mine) {
      const rule = c.by_rule ? (runs.find((r) => r.change_set === set.id && r.app === appBy(c.app)?.id && r.row_id === c.row_id)?.rule ?? runs.find((r) => r.change_set === set.id)?.rule ?? "rule") : null;
      const key = `${rule ?? ""}\u0000${c.app}\u0000${c.sheet}`;
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    // The person's own changes, then what rules did after them: newest first, the rules' entries lead.
    for (const [key, list] of groups) {
      const [rule, appRef, sheetId] = key.split("\u0000") as [string, string, string];
      const app = appBy(appRef);
      const sheet = app?.file.sheets.find((x) => x.id === sheetId);
      if (!app || !sheet) continue;
      const { event, details } = await rowEntry(call, app, sheet, list);
      const imported = set.way === "import" && event.startsWith("rows.") ? "rows.imported" : event;
      out.push({
        at,
        who: rule ? `rule:${rule}` : email(set.who),
        app: app.file.name,
        appId: app.id,
        event: imported,
        details: { ...details, ...via(set.agent, rule ? undefined : set.way) },
        text: "",
        changeSet: rule ? null : set.id,
        undone: set.undone,
        chat: null,
        order: [at.getTime(), Number(set.seq) * 2 + (rule ? 1 : 0)],
      });
    }
  }
  for (const e of events) {
    const at = new Date(e.at);
    const details = { ...e.details };
    const changeSet = e.event === "customize.saved" && typeof details.changeSet === "string" ? details.changeSet : null;
    delete details.changeSet;
    out.push({ at, who: email(e.who), app: appName(e.app), appId: e.app, event: e.event, details: { ...details, ...via(e.agent) }, text: "", changeSet, undone: false, chat: e.chat && chats.has(e.chat) ? e.chat : null, order: [at.getTime(), Number(e.seq) * 2 + 1] });
  }
  if (out.some((e) => e.changeSet && e.event === "customize.saved")) {
    const undone = new Set((await call.tx.unsafe<{ undoes: string }[]>(`select undoes from ${s}.change_sets where undoes is not null`)).map((u) => u.undoes));
    for (const e of out) if (e.event === "customize.saved" && e.changeSet) e.undone = undone.has(e.changeSet);
  }
  out.sort((a, b) => b.order[0] - a.order[0] || b.order[1] - a.order[1]);
  return out.map(({ order: _, ...e }) => ({ ...e, text: detailsText(e.details) }));
}

const matches = (e: AuditEntry, f: AuditFilter) => {
  const qy = f.search?.trim().toLowerCase();
  return (!f.app || e.appId === f.app) && (!f.who || e.who === f.who) && (!qy || [e.who, e.event, e.text, e.app ?? ""].some((t) => t.toLowerCase().includes(qy)));
};

export async function auditLog(call: Call, f: AuditFilter & { limit?: number; offset?: number } = {}): Promise<AuditPage> {
  mustBeAdmin(call);
  const all = await entriesOf(call, RECENT);
  const found = all.filter((e) => matches(e, f));
  const from = f.offset ?? 0;
  return { entries: found.slice(from, from + (f.limit ?? 100)), matching: found.length, total: all.length };
}

// Who appears in the log, for the person filter.
export async function auditPeople(call: Call): Promise<string[]> {
  mustBeAdmin(call);
  return [...new Set((await entriesOf(call, RECENT)).map((e) => e.who))].sort();
}

// Download CSV: every matching entry, with the same columns as the table.
export async function auditCsv(call: Call, f: AuditFilter = {}): Promise<string> {
  mustBeAdmin(call);
  const found = (await entriesOf(call, 1_000_000)).filter((e) => matches(e, f));
  return toCsv([["Time (UTC)", "Who", "App", "Event", "Details"], ...found.map((e) => [formatUtc(e.at), e.who, e.app ?? "—", e.event, e.text])]);
}
