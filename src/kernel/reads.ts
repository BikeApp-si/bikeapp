// A person's reads, as the kernel allows them: the apps they have a role in, the rows of a sheet they may see, one
// row by its id wherever it is, and the steps it can move to now. The same checks as every write (access.ts); a
// row they can't see is never said to exist. F7 adds the read-only copy, search and reports; this is what an agent
// needs now (F6).
import type postgres from "postgres";
import { ledgerOf, type Sheet, type Step } from "../appfile/file.ts";
import { q } from "../tables/ddl.ts";
import { canAtAll, may, NOT_FOUND, type Call, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { datedState, type DatedState } from "./dated.ts";
import { withOtherRows } from "./env.ts";
import { parentColumn, treeOrder } from "./tree.ts";
import { accessSql, filterSql, groupOrderSql, orderSql, Params, searchSql, summedColumns, textMatches, type Filter, type GroupBy, type Sort } from "./query.ts";
import { appOf, fromColumns, sheetOf, tableOf, type LoadedApp } from "./setup.ts";
import { allowedMoves, stepAllows, stepColumn, submitterOf } from "./steps.ts";
import { readCall, todayOf } from "./waiting.ts";
import { asThePerson } from "./asking.ts";

// A table's read adds: a tree's level and whether rows sit under it; a dated row's state; a ledger entry reversed.
export type Row = {
  id: string;
  data: Data;
  parent: string | null;
  createdBy: string | null;
  createdAt: Date;
  level?: number;
  branch?: boolean;
  dated?: DatedState;
  reversed?: boolean;
};

// The apps the person has a role in that lets them see something; only these when given (an agent's apps).
export async function appsFor(call: Call, only?: readonly string[] | null): Promise<LoadedApp[]> {
  const out: LoadedApp[] = [];
  for (const app of call.setup.apps) {
    if (only && !only.includes(app.id)) continue;
    for (const sheet of app.file.sheets)
      if (await canAtAll(call, app, sheet, "see")) {
        out.push(app);
        break;
      }
  }
  return out;
}

export const rowOf = (sheet: Sheet, r: Record<string, unknown>): Row => ({
  id: r.__id as string,
  data: fromColumns(sheet, r),
  parent: (r.__parent as string | null | undefined) ?? null,
  createdBy: (r.__created_by as string | null | undefined) ?? null,
  createdAt: r.__created_at as Date,
});

// The sheet's rows the person may see, oldest first; under one document when parent is given.
export async function rowsOf(call: Call, app: LoadedApp, sheet: Sheet, opts: { parent?: string } = {}): Promise<Row[]> {
  if (!(await canAtAll(call, app, sheet, "see"))) return [];
  const all = await asThePerson(call, () => call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)}${opts.parent ? " where __parent = $1" : ""} order by __seq`, opts.parent ? [opts.parent] : []));
  const out: Row[] = [];
  for (const r of all) {
    const row = rowOf(sheet, r);
    if (await may(call, app, sheet, "see", row)) out.push(row);
  }
  return out;
}

// One row by its id, in any of these apps, with its app and sheet; refused as not there when the person can't see it.
export async function findRow(call: Call, id: string, apps: readonly LoadedApp[]): Promise<{ app: LoadedApp; sheet: Sheet; row: Row }> {
  for (const app of apps)
    for (const sheet of app.file.sheets) {
      const [r] = await asThePerson(call, () => call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} where __id = $1`, [id]));
      if (!r) continue;
      const row = rowOf(sheet, r);
      if (await may(call, app, sheet, "see", row)) return { app, sheet, row };
      throw new KernelError(NOT_FOUND);
    }
  throw new KernelError(NOT_FOUND);
}

// The steps the person can move the row to now: the flow's next, back and exits, that their role and the steps allow.
export async function movesFor(call: Call, app: LoadedApp, sheet: Sheet, row: Row): Promise<Step[]> {
  const col = stepColumn(sheet);
  if (!col) return [];
  const from = sheet.steps?.find((s) => s.id === row.data[col.id]);
  const submitter = submitterOf(sheet, row.data, row.createdBy);
  const out: Step[] = [];
  for (const to of allowedMoves(sheet, row.data, call.ctx.today))
    if (stepAllows(from, to, submitter, call.ctx.person).ok && (await may(call, app, sheet, "move_steps", row, from?.id))) out.push(to);
  return out;
}

// A read as a person, in one transaction, on the company's day.
export async function asPerson<T>(sql: postgres.Sql, company: string, person: string, at: Date, fn: (call: Call) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => fn(await readCall(tx, company, person, await todayOf(tx, company, at))));
}

// group: rows come group by group (the table's Options › Group); ids: only these rows.
export type Query = { filters?: Filter[]; sort?: Sort; search?: string; parent?: string; limit?: number; offset?: number; group?: GroupBy | null; ids?: string[] };

// The where clause of a query: access, then the filters, search and document asked for.
export async function whereOf(call: Call, app: LoadedApp, sheet: Sheet, qy: Query, p: Params): Promise<string> {
  const parts = [await accessSql(call, app, sheet, p)];
  const f = filterSql(sheet, qy.filters ?? [], p);
  if (f) parts.push(f);
  // A text filter's rows found from its index first (G4), when they are few.
  for (const x of qy.filters ?? []) {
    const c = x.op === "contains" ? sheet.columns.find((col) => col.id === x.column) : null;
    if (!c || x.op !== "contains" || !x.text.trim()) continue;
    const ids = await textMatches(call, app, sheet, [c], x.text);
    if (ids) parts.push(`r.__id = any(${p.add(ids)}::uuid[])`);
  }
  const s = qy.search ? await searchSql(call, app, sheet, qy.search, p) : null;
  if (s) parts.push(s);
  if (qy.parent) parts.push(`r.__parent = ${p.add(qy.parent)}`);
  if (qy.ids) parts.push(`r.__id = any(${p.add(qy.ids.filter((id) => UUID.test(id)))}::uuid[])`);
  return parts.join(" and ");
}

// A sheet's rows as the person may see them, filtered, searched and sorted in the database, a part at a time, each
// in full (the columns worked out when read included).
export async function listRows(call: Call, appRef: string, sheetId: string, qy: Query = {}): Promise<Row[]> {
  const app = appOf(call.setup, appRef);
  const sheet = sheetOf(app, sheetId);
  const p = new Params();
  const where = await whereOf(call, app, sheet, qy, p);
  const order = `${qy.group ? `${groupOrderSql(call, app, sheet, qy.group, p, qy.sort)}, ` : ""}${orderSql(call, app, sheet, qy.sort, p)}`;
  // A tree with no sort, filter, search or grouping reads as a tree: every row, put in order under its row above, then
  // the part asked for (Bike 1's M28).
  const parent = parentColumn(sheet);
  const asTree = !!parent && !qy.sort && !qy.filters?.length && !qy.search && !qy.parent && !qy.group && !qy.ids;
  const page = asTree ? "" : `${qy.limit !== undefined ? ` limit ${p.add(qy.limit)}` : ""}${qy.offset ? ` offset ${p.add(qy.offset)}` : ""}`;
  const found = await asThePerson(call, () => call.tx.unsafe(`select r.* from ${tableOf(call.setup, app, sheet)} r where ${where} order by ${order}${page}`, p.list as never[]));
  let rows: Row[] = found.map((r) => rowOf(sheet, r));
  if (asTree) {
    const from = qy.offset ?? 0;
    rows = treeOrder(rows, parent).slice(from, qy.limit === undefined ? undefined : from + qy.limit);
  }
  return finished(call, app, sheet, rows);
}

// Rows as read in full: the columns worked out when read, a dated row's state, a ledger entry reversed.
export async function finished(call: Call, app: LoadedApp, sheet: Sheet, rows: Row[]): Promise<Row[]> {
  const reversed = await reversedOf(call, app, sheet, rows);
  const out: Row[] = [];
  for (const row of rows) {
    const dated = datedState(sheet, row.data, call.setup.today);
    out.push({ ...row, data: await withOtherRows(call, app, sheet, row.id, row.data), ...(dated ? { dated } : {}), ...(reversed.has(row.id) ? { reversed: true } : {}) });
  }
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A ledger's entries another entry reverses (Bike 1's M29): read as reversed.
async function reversedOf(call: Call, app: LoadedApp, sheet: Sheet, rows: Row[]): Promise<Set<string>> {
  const l = ledgerOf(sheet);
  if (!l || !rows.length) return new Set();
  const found = await call.tx.unsafe<{ id: string }[]>(`select ${q(l.reverses)}::text as id from ${tableOf(call.setup, app, sheet)} where ${q(l.reverses)} = any($1::uuid[])`, [rows.map((r) => r.id)]);
  return new Set(found.map((f) => f.id));
}

// How many rows match, and the money columns added up, over every row the person can see (not only those loaded).
export async function sheetTotals(call: Call, appRef: string, sheetId: string, qy: Query = {}): Promise<{ count: number; sums: Record<string, number> }> {
  const app = appOf(call.setup, appRef);
  const sheet = sheetOf(app, sheetId);
  const p = new Params();
  const where = await whereOf(call, app, sheet, qy, p);
  const summed = summedColumns(sheet);
  const sums = summed.map((c, i) => `coalesce(sum(r.${`"${c.id.replace(/"/g, '""')}"`}), 0)::numeric as s${i}`);
  const [r] = await asThePerson(call, () => call.tx.unsafe(`select count(*)::int as n${sums.map((x) => `, ${x}`).join("")} from ${tableOf(call.setup, app, sheet)} r where ${where}`, p.list as never[]));
  return { count: Number(r!.n), sums: Object.fromEntries(summed.map((c, i) => [c.id, Number(r![`s${i}`])])) };
}

// The steps every one of these rows can move to now, in flow order: what a bulk move offers.
export async function movesForAll(call: Call, rowIds: string[], only?: readonly string[] | null): Promise<{ id: string; name: string }[]> {
  const apps = await appsFor(call, only);
  let common: Step[] | null = null;
  for (const id of rowIds) {
    const { app, sheet, row } = await findRow(call, id, apps);
    const moves = await movesFor(call, app, sheet, row);
    common = common ? common.filter((s) => moves.some((m) => m.id === s.id)) : moves;
  }
  return (common ?? []).map((s) => ({ id: s.id, name: s.name }));
}
