import type postgres from "postgres";
import type { CapabilityFile } from "../appfile/file.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApps, KernelError, setupCompany, type Person } from "../kernel/company.ts";
import { importRows, write, type Ctx, type Op, type Written } from "../kernel/write.ts";
import { runDateRules } from "../kernel/dates.ts";
import { runRepeats } from "../kernel/repeats.ts";
import { appOf, fromColumns, loadSetup, sheetOf, tableOf } from "../kernel/setup.ts";

// The replay (plan §9j, "Today's Bike as the referee"): Bike 1's recorder writes each kernel write its tests make,
// with what came back or the reason it was refused (server/kernel/replay-record.ts). Here each recorded company is set
// up as it was and every write is made again through Freewheel's one door; the answers are compared. A write that
// can't be replayed yet is skipped with the reason, never counted as the same.

export type Entry = {
  workspace: string;
  state?: { people: (Person & { manager: string | null })[]; apps: { id: string; version: number; file: CapabilityFile; savedAt?: string }[] };
  call?: string;
  by?: string;
  today?: string;
  now?: string;
  timeZone?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  refused?: string;
  rows?: number;
};
export type Outcome = { n: number; call: string; why: string };
export type Report = { calls: number; same: number; differences: Outcome[]; skipped: Outcome[] };

type Data = Record<string, unknown>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function replay(sql: postgres.Sql, company: string, entries: Entry[]): Promise<Report> {
  await sql.unsafe(`drop schema if exists ${schemaFor(company)} cascade`);
  const report: Report = { calls: 0, same: 0, differences: [], skipped: [] };
  const ids = new Map<string, string>(); // Bike 1's row id → Freewheel's
  const back = new Map<string, string>(); // Freewheel's → Bike 1's
  const where = new Map<string, { app: string; sheet: string }>(); // by Bike 1's row id
  const known = new Set<string>(); // people and apps, kept with the same ids
  const versions = new Map<string, number>();
  const keys = new Map<string, string>(); // each app's table prefix
  const last = new Map<string, Data>(); // each Freewheel row's data as last written
  const children = new Map<string, string[]>(); // a Freewheel document's lines, in order
  const files = new Map<string, CapabilityFile>();
  const tainted = new Set<string>(); // Bike 1's rows a skipped write would have changed
  let stopped: string | null = null;
  let timeZone = "UTC";
  let n = 0;

  for (const e of entries) {
    if (e.state) {
      for (const p of e.state.people) known.add(p.id);
      await setupCompany(sql, company, e.state.people.map((p) => ({ id: p.id, name: p.name, email: p.email, admin: p.admin, manager: p.manager })));
      const changed = e.state.apps.filter((a) => versions.get(a.id) !== a.version);
      for (const a of e.state.apps) {
        known.add(a.id);
        files.set(a.id, a.file);
      }
      if (changed.length && !stopped) {
        const keyOf = (id: string) => {
          if (!keys.has(id)) keys.set(id, `a${keys.size + 1}`);
          return keys.get(id)!;
        };
        try {
          await installApps(sql, company, changed.map((a) => ({ key: keyOf(a.id), id: a.id, file: a.file, ...(a.savedAt ? { at: new Date(a.savedAt) } : {}) })));
        } catch (err) {
          if (!(err instanceof KernelError)) throw err;
          stopped = `its apps changed in a way Freewheel can't apply yet: ${err.message}`;
        }
      }
      for (const a of changed) versions.set(a.id, a.version);
      continue;
    }
    n++;
    report.calls++;
    const call = e.call!;
    const skip = (why: string) => report.skipped.push({ n, call, why });
    if (stopped) { skip(stopped); continue; }
    let args = e.args!;
    if (call === "decide") {
      // Bike 1 names a decision by its wait; Freewheel by the row it waits on.
      const rowId = (e.result as { rowId?: string } | undefined)?.rowId;
      if (!rowId) { skip("a refused decision names only its wait"); continue; }
      args = { rowId, choice: args.choice };
    }
    if (rowsIn(args).some((r) => tainted.has(r))) { skip("it touches a row a skipped write would have changed"); continue; }
    const unknownRow = findUnknown(args, ids, known);
    if (unknownRow) {
      for (const r of rowsIn(args)) if (!known.has(r)) tainted.add(r);
      skip("it points at a row Bike 1 made another way");
      continue;
    }
    if (call === "importRows" && (args.gaps || args.history)) { skip("an import with rows to fill in, or of history, comes with F12"); continue; }
    const a = mapIds(args, ids) as Data;
    if (e.timeZone && e.timeZone !== timeZone) {
      timeZone = e.timeZone;
      await sql.unsafe(`update ${schemaFor(company)}.company set time_zone = $1`, [timeZone]);
    }
    const ctx: Ctx = { company, person: e.by!, way: "screen", today: e.today!, ...(e.now ? { now: new Date(e.now) } : {}) };
    const at = (bikeRow: string) => where.get(bikeRow)!;

    let done: Written | null = null;
    let refused: string | null = null;
    try {
      if (call === "importRows") {
        const input = a.input as { values: Data }[];
        // An import may be dated (a build's rows came in on their own day).
        const dated = typeof args.at === "string" ? { now: new Date(args.at) } : {};
        done = await importRows(sql, { ...ctx, ...dated }, a.capId as string, a.sheetId as string, input, { match: a.match as string | undefined });
      } else if ((call === "runDateRules" || call === "runRepeats") && e.rows !== undefined && (await rowCount(sql, company)) !== e.rows) {
        skip("Bike 1 made some of its rows another way, so the morning's rules can't be compared");
        continue;
      } else if (call === "runDateRules" || call === "runRepeats") {
        const appRef = a.capabilityId as string | undefined;
        const r = call === "runDateRules" ? await runDateRules(sql, company, new Date(e.now!), { app: appRef }) : await runRepeats(sql, company, new Date(e.now!), { app: appRef });
        done = { changeSet: "", rows: [], changes: [], ...r } as Written;
      } else if (call === "saveDocument") {
        done = await write(sql, ctx, documentOps(a, files, children));
      } else {
        done = await write(sql, ctx, opsFor(call, a, args, at));
      }
    } catch (err) {
      if (!(err instanceof KernelError)) throw err;
      refused = err.message;
    }

    const diff = (why: string) => report.differences.push({ n, call, why });
    if (e.refused !== undefined || refused !== null) {
      if (e.refused === undefined) diff(`Bike 1 saved it; Freewheel refused: ${refused}`);
      else if (refused === null) diff(`Bike 1 refused (${e.refused}); Freewheel saved it`);
      else if (e.refused !== refused) diff(`refused in other words: Bike 1 “${e.refused}”, Freewheel “${refused}”`);
      else report.same++;
      continue;
    }

    // Both saved: learn the new rows' ids, then compare what came back.
    const made = madeRows(call, e.result, args);
    const fwMade = call === "importRows" ? done!.rows : done!.changes.filter((c) => c.op === "add").map((c) => c.row);
    const sheetOf = (fw: string) => done!.changes.find((c) => c.row === fw);
    made.forEach((bike, i) => {
      const fw = fwMade[i];
      if (!fw) return;
      ids.set(bike, fw);
      back.set(fw, bike);
      const c = sheetOf(fw);
      if (c) where.set(bike, { app: c.app, sheet: c.sheet });
    });
    for (const c of done!.changes) {
      if (c.after) last.set(c.row, c.after);
      if (c.op === "add" && c.parent) children.set(c.parent, [...(children.get(c.parent) ?? []), c.row]);
      if (c.op === "delete" && c.parent) children.set(c.parent, (children.get(c.parent) ?? []).filter((x) => x !== c.row));
    }
    // The row as Freewheel now keeps it, totals recounted after its lines included.
    const fwRow = done!.rows[0];
    const place = done!.changes.find((c) => c.row === fwRow) ?? (typeof args.rowId === "string" ? where.get(args.rowId) : a.capId ? { app: a.capId as string, sheet: a.sheetId as string } : undefined);
    if (fwRow && place) {
      const now = await current(sql, company, e.today!, place.app, place.sheet, fwRow);
      if (now) last.set(fwRow, now);
    }
    const problems = compare(call, e.result as Data, done!, back, last);
    if (problems.length) diff(problems.join("; "));
    else report.same++;
  }
  return report;
}

function opsFor(call: string, a: Data, raw: Data, at: (row: string) => { app: string; sheet: string }): Op[] {
  const row = (bike: string, fw: string) => ({ ...at(bike), row: fw });
  if (call === "createRow") {
    const input = a.input as { values: Data; parentRowId?: string | null };
    return [{ kind: "add", app: a.capId as string, sheet: a.sheetId as string, values: input.values, ...(input.parentRowId ? { parent: input.parentRowId } : {}) }];
  }
  if (call === "updateRow") return [{ kind: "change", ...row(raw.rowId as string, a.rowId as string), values: a.changes as Data }];
  if (call === "moveStep") return [{ kind: "move", ...row(raw.rowId as string, a.rowId as string), step: a.stepId as string }];
  if (call === "reverseEntry") return [{ kind: "reverse", ...row(raw.rowId as string, a.rowId as string) }];
  if (call === "decide") return [{ kind: "decide", ...row(raw.rowId as string, a.rowId as string), choice: a.choice as "approve" | "decline" }];
  const bikeRows = raw.rowIds as string[];
  const fwRows = a.rowIds as string[];
  if (call === "deleteRows") return bikeRows.map((b, i) => ({ kind: "delete" as const, ...row(b, fwRows[i]!) }));
  if (call === "bulkUpdate") {
    const change = a.change as { values: Data } | { step: string };
    return bikeRows.map((b, i) => ("step" in change ? { kind: "move" as const, ...row(b, fwRows[i]!), step: change.step } : { kind: "change" as const, ...row(b, fwRows[i]!), values: change.values }));
  }
  throw new Error(`The replay doesn't know ${call}.`);
}

// The rows a saved call made in Bike 1, in the order Freewheel makes them.
function madeRows(call: string, result: unknown, args: Data): string[] {
  const r = result as Data | null;
  if (call === "createRow" || call === "reverseEntry") return [r!.id as string];
  if (call === "importRows") return (r!.ids as string[]).slice(0, (args.input as unknown[]).length);
  if (call === "saveDocument") {
    const doc = args.doc as { id?: string };
    const given = new Set((args.lines as { id?: string }[]).map((l) => l.id));
    return [...(doc.id ? [] : [r!.id as string]), ...(r!.lines as string[]).filter((id) => !given.has(id))];
  }
  return [];
}

function compare(call: string, bike: Data, done: Written, back: Map<string, string>, last: Map<string, Data>): string[] {
  if (call === "createRow" || call === "updateRow" || call === "moveStep" || call === "reverseEntry" || call === "saveDocument") {
    const fwId = done.rows[0]!;
    // A change that changes nothing leaves the row as it was.
    const after = last.get(fwId);
    if (!after) return ["Freewheel has no data for the row"];
    return differs(bike.data as Data, mapIds(after, back) as Data);
  }
  if (call === "deleteRows") {
    const gone = done.changes.filter((c) => c.op === "delete").length;
    const want = (bike.deleted as number) + (bike.alsoDeleted as number);
    return gone === want ? [] : [`Bike 1 deleted ${want} rows, Freewheel ${gone}`];
  }
  if (call === "runDateRules" || call === "runRepeats") {
    const k = call === "runDateRules" ? "ran" : "added";
    const got = (done as unknown as Record<string, number>)[k];
    return got === bike[k] ? [] : [`Bike 1 ${k} ${String(bike[k])}, Freewheel ${String(got)}`];
  }
  if (call === "importRows") {
    const added = (done as { added?: number }).added;
    return added === bike.added ? [] : [`Bike 1 added ${String(bike.added)} rows, Freewheel ${String(added)}`];
  }
  return [];
}

const empty = (v: unknown) => v === null || v === undefined || v === "";

// The questions whose values differ, empty counted as empty however it is kept.
export function differs(bike: Data, fw: Data): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(bike), ...Object.keys(fw)])) {
    const [b, f] = [bike[k], fw[k]];
    if (empty(b) && empty(f)) continue;
    if (stable(b) !== stable(f)) out.push(`${k}: Bike 1 ${JSON.stringify(b)}, Freewheel ${JSON.stringify(f)}`);
  }
  return out;
}

function mapIds(v: unknown, ids: Map<string, string>): unknown {
  if (typeof v === "string") return ids.get(v) ?? v;
  if (Array.isArray(v)) return v.map((x) => mapIds(x, ids));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapIds(x, ids)]));
  return v;
}

function findUnknown(v: unknown, ids: Map<string, string>, known: Set<string>): string | null {
  if (typeof v === "string") return UUID.test(v) && !ids.has(v) && !known.has(v) ? v : null;
  if (Array.isArray(v)) return v.map((x) => findUnknown(x, ids, known)).find(Boolean) ?? null;
  if (v && typeof v === "object") return Object.values(v).map((x) => findUnknown(x, ids, known)).find(Boolean) ?? null;
  return null;
}

// Bike 1's saveDocument as one call: the document added or changed, the lines no longer in the form deleted, the kept
// ones changed and the new ones added to it.
function documentOps(a: Data, files: Map<string, CapabilityFile>, children: Map<string, string[]>): Op[] {
  const app = a.capId as string;
  const doc = a.doc as { id?: string; values: Data };
  const lines = a.lines as { id?: string; values: Data }[];
  const linesSheet = files.get(app)!.sheets.find((s) => s.kind === "lines" && s.parentSheet === a.sheetId)!.id;
  const ops: Op[] = [doc.id ? { kind: "change", app, sheet: a.sheetId as string, row: doc.id, values: doc.values } : { kind: "add", app, sheet: a.sheetId as string, values: doc.values }];
  const kept = new Set(lines.map((l) => l.id).filter(Boolean));
  if (doc.id) for (const id of children.get(doc.id) ?? []) if (!kept.has(id)) ops.push({ kind: "delete", app, sheet: linesSheet, row: id });
  for (const l of lines)
    ops.push(l.id ? { kind: "change", app, sheet: linesSheet, row: l.id, values: l.values } : { kind: "add", app, sheet: linesSheet, values: l.values, parent: doc.id ?? "$0" });
  return ops;
}

function rowsIn(v: unknown): string[] {
  if (typeof v === "string") return UUID.test(v) ? [v] : [];
  if (Array.isArray(v)) return v.flatMap(rowsIn);
  if (v && typeof v === "object") return Object.values(v).flatMap(rowsIn);
  return [];
}

async function current(sql: postgres.Sql, company: string, today: string, appRef: string, sheetId: string, id: string): Promise<Data | null> {
  return sql.begin(async (tx) => {
    const setup = await loadSetup(tx, company, today);
    const app = appOf(setup, appRef);
    const sheet = sheetOf(app, sheetId);
    const [r] = await tx.unsafe(`select * from ${tableOf(setup, app, sheet)} where __id = $1`, [id]);
    return r ? fromColumns(sheet, r) : null;
  });
}

// JSON with keys in order, so {from, to} and {to, from} are the same value.
const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

// Every row the company holds, in all its apps' tables.
async function rowCount(sql: postgres.Sql, company: string): Promise<number> {
  return sql.begin(async (tx) => {
    const setup = await loadSetup(tx, company, "2000-01-01");
    let n = 0;
    for (const app of setup.apps) for (const sheet of app.file.sheets) n += Number((await tx.unsafe(`select count(*) as n from ${tableOf(setup, app, sheet)}`))[0]!.n);
    return n;
  });
}
