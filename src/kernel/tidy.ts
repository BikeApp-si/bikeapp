// Duplicates and gaps, found for you (Bike 1's tidy.ts, 0.7 S4). For admins, per app: rows of a sheet that look like
// the same thing (the same title, or the same email or phone, written any way), and rows with a required question left
// empty (an import that came in with gaps). Finding them changes nothing. A merge is shown first (the links that move
// to the row kept, what fills its empty questions, what differs and stays as it is) and runs only when an admin
// clicks Merge: through the one door, as one change set, every link to the other row in any app moves to the row
// kept, its lines are added again under it, the kept row's empty questions are filled, and the other row is deleted.
// The change set keeps the other row's values, so nothing is lost and the merge can be undone.
import type postgres from "postgres";
import type { Column, Sheet } from "../appfile/file.ts";
import { linkTarget, titleOf, type Call, type Ctx, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { q } from "../tables/ddl.ts";
import { fromColumns, tableOf, type LoadedApp } from "./setup.ts";
import { isEmptyValue } from "./values.ts";
import { readCall } from "./waiting.ts";
import { logEvent } from "./events.ts";
import { writeIn, type Op } from "./write.ts";

type Row = { id: string; data: Data; parent: string | null };

const norm = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9@+]+/g, " ")
    .trim();
const phone = (v: unknown) => String(v ?? "").replace(/\D/g, "").slice(-10);
// Sheets whose rows could be the same thing twice: not lines, entries of a ledger or values kept by date.
const tidySheets = (app: LoadedApp) => app.file.sheets.filter((s) => s.kind === "list" || s.kind === "document" || s.kind === "tree");

export type DuplicateGroup = { sheetId: string; sheet: string; why: string; rows: { id: string; title: string }[] };
export type GapGroup = { sheetId: string; sheet: string; column: string; rows: { id: string; title: string }[] };

async function rowsIn(call: Call, app: LoadedApp, sheet: Sheet, where = "", params: unknown[] = []): Promise<Row[]> {
  const list = await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)}${where ? ` where ${where}` : ""} order by __seq`, params as never[]);
  return list.map((r) => ({ id: r.__id as string, data: fromColumns(sheet, r), parent: (r.__parent as string | null) ?? null }));
}

// As an admin, in one transaction; the app by id or key.
async function asAdmin<T>(sql: postgres.Sql, ctx: Ctx, fn: (call: Call) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    const call = await readCall(tx, ctx.company, ctx.person, ctx.today);
    if (!call.setup.people.get(ctx.person)?.admin) throw new KernelError("Only admins can do that.");
    return fn(call);
  });
}

function appIn(call: Call, ref: string) {
  const app = call.setup.apps.find((a) => a.id === ref || a.key === ref);
  if (!app) throw new KernelError("That app doesn't exist.");
  return app;
}

const titled = (call: Call, app: LoadedApp, sheet: Sheet, list: Row[]) => Promise.all(list.map(async (r) => ({ id: r.id, title: await titleOf(call, app, sheet, r.data) })));

export async function findDuplicates(sql: postgres.Sql, ctx: Ctx, appRef: string): Promise<DuplicateGroup[]> {
  return asAdmin(sql, ctx, async (call) => {
    const app = appIn(call, appRef);
    const out: DuplicateGroup[] = [];
    for (const sheet of tidySheets(app)) {
      const list = await rowsIn(call, app, sheet);
      const keys: { why: string; key: (d: Data) => string }[] = [];
      const title = sheet.columns.find((c) => c.id === sheet.titleColumn);
      if (title && (title.type === "text" || title.type === "email")) keys.push({ why: `the same ${title.name}`, key: (d) => norm(d[title.id]) });
      for (const c of sheet.columns) {
        if (c.id === sheet.titleColumn) continue;
        if (c.type === "email") keys.push({ why: `the same ${c.name}`, key: (d) => norm(d[c.id]) });
        if (c.type === "phone") keys.push({ why: `the same ${c.name}`, key: (d) => (phone(d[c.id]).length >= 7 ? phone(d[c.id]) : "") });
      }
      const seen = new Set<string>(); // a pair found by its title isn't listed again for its email
      for (const k of keys) {
        const groups = new Map<string, Row[]>();
        for (const r of list) {
          const key = k.key(r.data);
          if (key) groups.set(key, [...(groups.get(key) ?? []), r]);
        }
        for (const g of groups.values()) {
          const id = g.map((r) => r.id).join(",");
          if (g.length < 2 || seen.has(id)) continue;
          seen.add(id);
          out.push({ sheetId: sheet.id, sheet: sheet.name, why: k.why, rows: await titled(call, app, sheet, g) });
        }
      }
    }
    return out;
  });
}

export async function findGaps(sql: postgres.Sql, ctx: Ctx, appRef: string): Promise<GapGroup[]> {
  return asAdmin(sql, ctx, async (call) => {
    const app = appIn(call, appRef);
    const out: GapGroup[] = [];
    for (const sheet of tidySheets(app)) {
      const required = sheet.columns.filter((c) => c.required && c.type !== "computed" && !c.showWhen);
      if (!required.length) continue;
      const list = await rowsIn(call, app, sheet);
      for (const c of required) {
        const empty = list.filter((r) => isEmptyValue(r.data[c.id]));
        if (empty.length) out.push({ sheetId: sheet.id, sheet: sheet.name, column: c.name, rows: await titled(call, app, sheet, empty) });
      }
    }
    return out;
  });
}

// --- merge ---------------------------------------------------------------------------------------------------

type Pointer = { app: LoadedApp; sheet: Sheet; column: Column; ids: string[] };

// Every link column, in any app, that points at this sheet, and the rows in it holding the row.
async function pointersTo(call: Call, app: LoadedApp, sheet: Sheet, rowId: string): Promise<Pointer[]> {
  const out: Pointer[] = [];
  for (const other of call.setup.apps)
    for (const s of other.file.sheets)
      for (const c of s.columns) {
        const t = c.type === "link" ? linkTarget(call, other, c) : null;
        if (!t || t.app.id !== app.id || t.sheet.id !== sheet.id) continue;
        const found = await call.tx.unsafe<{ __id: string }[]>(`select __id from ${tableOf(call.setup, other, s)} where ${q(c.id)} = $1 order by __seq`, [rowId]);
        if (found.length) out.push({ app: other, sheet: s, column: c, ids: found.map((f) => f.__id) });
      }
  return out;
}

export type MergePreview = {
  keep: { id: string; title: string };
  drop: { id: string; title: string };
  sheet: string;
  moves: { where: string; count: number }[]; // "Renewals › Contract": 3
  lines: number;
  fills: { column: string; value: string }[];
  differs: { column: string; keep: string; drop: string }[];
};

async function setUp(call: Call, keepId: string, dropId: string) {
  if (keepId === dropId) throw new KernelError("Pick two different rows to merge.");
  const found: (Row & { app: LoadedApp; sheet: Sheet })[] = [];
  for (const app of call.setup.apps)
    for (const sheet of app.file.sheets)
      for (const r of await rowsIn(call, app, sheet, "__id = any($1::uuid[])", [[keepId, dropId]])) found.push({ ...r, app, sheet });
  const keep = found.find((r) => r.id === keepId);
  const drop = found.find((r) => r.id === dropId);
  if (!keep || !drop) throw new KernelError("That row doesn't exist.");
  if (keep.app.id !== drop.app.id || keep.sheet.id !== drop.sheet.id) throw new KernelError("Only two rows of the same sheet can be merged.");
  const { app, sheet } = keep;
  if (!tidySheets(app).includes(sheet)) throw new KernelError(`${sheet.name}'s rows aren't merged: ${sheet.kind === "ledger" ? "a ledger's entries are only added" : "they belong to their document"}.`);
  const show = (c: Column, v: unknown) => (c.type === "choice" ? (c.options?.find((o) => o.id === v)?.name ?? String(v)) : c.type === "person" ? (call.setup.people.get(String(v))?.name ?? "") : String(v));
  const filled = sheet.columns.filter((c) => c.type !== "computed" && c.type !== "step");
  const fills = filled.filter((c) => isEmptyValue(keep.data[c.id]) && !isEmptyValue(drop.data[c.id]));
  const differs = filled.filter((c) => !isEmptyValue(keep.data[c.id]) && !isEmptyValue(drop.data[c.id]) && JSON.stringify(keep.data[c.id]) !== JSON.stringify(drop.data[c.id]));
  const pointers = await pointersTo(call, app, sheet, drop.id);
  const linesSheet = app.file.sheets.find((s) => s.kind === "lines" && s.parentSheet === sheet.id);
  const lines = linesSheet ? await rowsIn(call, app, linesSheet, "__parent = $1", [drop.id]) : [];
  return { app, sheet, keep, drop, fills, differs, pointers, linesSheet, lines, show };
}

export async function previewMerge(sql: postgres.Sql, ctx: Ctx, keepId: string, dropId: string): Promise<MergePreview> {
  return asAdmin(sql, ctx, async (call) => {
    const s = await setUp(call, keepId, dropId);
    return {
      keep: { id: s.keep.id, title: await titleOf(call, s.app, s.sheet, s.keep.data) },
      drop: { id: s.drop.id, title: await titleOf(call, s.app, s.sheet, s.drop.data) },
      sheet: s.sheet.name,
      moves: s.pointers.map((p) => ({ where: `${p.app.id === s.app.id ? "" : `${p.app.file.name} › `}${p.sheet.name} › ${p.column.name}`, count: p.ids.length })),
      lines: s.lines.length,
      fills: s.fills.map((c) => ({ column: c.name, value: s.show(c, s.drop.data[c.id]) })),
      differs: s.differs.map((c) => ({ column: c.name, keep: s.show(c, s.keep.data[c.id]), drop: s.show(c, s.drop.data[c.id]) })),
    };
  });
}

// Merges drop into keep, as previewMerge shows it, worked out again on the rows as they are when the admin clicks.
// The order matters: links move first, so deleting the other row takes nothing with it; the kept row is filled last,
// so a unique value it takes over is no longer on the other row.
export async function mergeRows(sql: postgres.Sql, ctx: Ctx, keepId: string, dropId: string) {
  return asAdmin(sql, ctx, async (call) => {
    const s = await setUp(call, keepId, dropId);
    const ops: Op[] = [];
    for (const p of s.pointers) for (const id of p.ids) ops.push({ kind: "change", app: p.app.key, sheet: p.sheet.id, row: id, values: { [p.column.id]: s.keep.id } });
    const own = (sheet: Sheet, d: Data) => Object.fromEntries(sheet.columns.filter((c) => c.type !== "computed" && !isEmptyValue(d[c.id])).map((c) => [c.id, d[c.id]]));
    if (s.linesSheet) for (const l of s.lines) ops.push({ kind: "add", app: s.app.key, sheet: s.linesSheet.id, parent: s.keep.id, values: own(s.linesSheet, l.data) });
    ops.push({ kind: "delete", app: s.app.key, sheet: s.sheet.id, row: s.drop.id });
    if (s.fills.length) ops.push({ kind: "change", app: s.app.key, sheet: s.sheet.id, row: s.keep.id, values: Object.fromEntries(s.fills.map((c) => [c.id, s.drop.data[c.id]])) });
    const w = await writeIn(call.tx, ctx, ops, { asAdmin: true });
    // Named in the Audit log as a merge (Bike 1's rows.merged), beside its change set.
    const [kept, merged] = [await titleOf(call, s.app, s.sheet, s.keep.data), await titleOf(call, s.app, s.sheet, s.drop.data)];
    await logEvent(call.tx, ctx.company, { at: ctx.now ?? new Date(), who: ctx.person, app: s.app.id, event: "rows.merged", details: { sheet: s.sheet.name, kept, merged, moved: s.pointers.reduce((n, p) => n + p.ids.length, 0) + s.lines.length, filled: s.fills.map((c) => c.name) } });
    return { kept: s.keep.id, changeSet: w.changeSet };
  });
}
