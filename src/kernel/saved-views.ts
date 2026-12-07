// Saved views of a sheet and how each person arranges its table (F7), from Bike 1's server/kernel/saved-views.ts. A
// view is filters, sort and columns under a name: a person's own, or shared by an admin of the app with everyone who
// can see the sheet. Opening one runs its filters through the ordinary read, so it never shows a row the person
// couldn't see anyway.
import type postgres from "postgres";
import { z } from "zod";
import type { Sheet } from "../appfile/file.ts";
import { q } from "../tables/ddl.ts";
import { canAtAll, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { filterSql, groupable, orderSql, Params, type Filter, type GroupBy, type Sort } from "./query.ts";
import { asPerson } from "./reads.ts";
import type { LoadedApp } from "./setup.ts";

export type ViewColumns = { order: string[]; hidden: string[] };
export type Layout = "table" | "board";
export type TableColumns = ViewColumns & { widths: Record<string, number>; frozen: boolean; layout?: Layout; groupBy?: GroupBy | null };
export type SavedView = { id: string; name: string; shared: boolean; mine: boolean; filters: Filter[]; sort: Sort | null; columns: ViewColumns | null; layout: Layout; groupBy: GroupBy | null };
export type Who = { company: string; person: string; now?: Date };

const filterInput = z.union([
  z.object({ column: z.string(), op: z.literal("in"), values: z.array(z.string()) }),
  z.object({ column: z.string(), op: z.literal("contains"), text: z.string() }),
  z.object({ column: z.string(), op: z.literal("between"), from: z.union([z.number(), z.string()]).nullable().optional(), to: z.union([z.number(), z.string()]).nullable().optional() }),
]);
const groupInput = z.object({ column: z.string(), by: z.enum(["team", "month"]).optional() });
const viewInput = z.object({
  name: z.string().trim().min(1, "Give the view a name.").max(60, "Keep the view's name under 60 characters."),
  filters: z.array(filterInput).max(20),
  sort: z.object({ column: z.string(), dir: z.enum(["asc", "desc"]) }).nullable(),
  columns: z.object({ order: z.array(z.string()), hidden: z.array(z.string()) }).nullable(),
  shared: z.boolean(),
  layout: z.enum(["table", "board"]).default("table"),
  groupBy: groupInput.nullable().default(null),
});
export type ViewInput = z.input<typeof viewInput>;

const NO_SHEET = "That sheet doesn't exist, or you can't see it.";
const NO_VIEW = "That view doesn't exist, or you can't change it.";

async function sheetFor(call: Call, appRef: string, sheetId: string): Promise<{ app: LoadedApp; sheet: Sheet }> {
  const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef);
  const sheet = app?.file.sheets.find((s) => s.id === sheetId);
  if (!app || !sheet || !(await canAtAll(call, app, sheet, "see"))) throw new KernelError(NO_SHEET);
  return { app, sheet };
}

// Every name a view uses must be one of the sheet's columns, and its filters and sort must be ones the table can run.
function checkView(call: Call, app: LoadedApp, sheet: Sheet, v: { filters: Filter[]; sort: Sort | null; columns: ViewColumns | null; layout?: Layout; groupBy?: z.infer<typeof groupInput> | null }) {
  filterSql(sheet, v.filters, new Params());
  if (v.layout === "board" && !sheet.steps?.length) throw new KernelError(`${sheet.name} has no steps, so it can't be shown as a board.`);
  if (v.groupBy && (v.groupBy.by === "team" || !groupable(sheet, v.groupBy as GroupBy))) throw new KernelError(`${sheet.name}'s rows can't be grouped that way.`);
  if (v.sort) orderSql(call, app, sheet, v.sort, new Params());
  const ids = new Set(sheet.columns.map((c) => c.id));
  for (const id of [...(v.columns?.order ?? []), ...(v.columns?.hidden ?? [])]) if (!ids.has(id)) throw new KernelError(`${sheet.name} has no such column.`);
}

type ViewRow = { id: string; name: string; owner: string | null; filters: Filter[]; sort: Sort | null; columns: ViewColumns | null; layout: string; group_by: GroupBy | null };
const toView = (person: string) => (r: ViewRow): SavedView => ({
  id: r.id,
  name: r.name,
  shared: r.owner === null,
  mine: r.owner === person,
  filters: r.filters,
  sort: r.sort ?? null,
  columns: r.columns ?? null,
  layout: r.layout === "board" ? "board" : "table",
  groupBy: r.group_by ?? null,
});

const at = (w: Who) => w.now ?? new Date();
const S = (call: Call) => q(call.setup.schema);

// The sheet's shared views, then the person's own, each in the order they were made.
export async function viewsFor(sql: postgres.Sql, w: Who, appRef: string, sheetId: string): Promise<SavedView[]> {
  return asPerson(sql, w.company, w.person, at(w), async (call) => {
    const { app } = await sheetFor(call, appRef, sheetId);
    const rows = await call.tx.unsafe<ViewRow[]>(`select * from ${S(call)}.saved_views where app = $1 and sheet = $2 and (owner is null or owner = $3) order by seq`, [app.id, sheetId, w.person]);
    const all = rows.map(toView(w.person));
    return [...all.filter((v) => v.shared), ...all.filter((v) => !v.shared)];
  });
}

// A new view, or a change to one: a person changes their own; a shared one is made, changed or unshared only by an
// admin of the app (who can Customize it).
export async function saveView(sql: postgres.Sql, w: Who, appRef: string, sheetId: string, input: ViewInput, id?: string): Promise<SavedView> {
  const parsed = viewInput.safeParse(input);
  if (!parsed.success) throw new KernelError(parsed.error.issues[0]!.message);
  const v = parsed.data;
  return asPerson(sql, w.company, w.person, at(w), async (call) => {
    const { app, sheet } = await sheetFor(call, appRef, sheetId);
    checkView(call, app, sheet, v);
    const admin = await canAtAll(call, app, sheet, "customize");
    if (v.shared && !admin) throw new KernelError("Only an admin of this app can share a view.");
    const now = at(w).toISOString();
    const values = [v.name, call.tx.json(v.filters as never), v.sort ? call.tx.json(v.sort as never) : null, v.columns ? call.tx.json(v.columns as never) : null, v.layout, v.groupBy ? call.tx.json(v.groupBy as never) : null, v.shared ? null : w.person, now];
    if (id) {
      const [was] = await call.tx.unsafe<{ owner: string | null }[]>(`select owner from ${S(call)}.saved_views where id = $1 and app = $2 and sheet = $3 for update`, [id, app.id, sheetId]);
      if (!was || (was.owner === null ? !admin : was.owner !== w.person)) throw new KernelError(NO_VIEW);
      const [row] = await call.tx.unsafe<ViewRow[]>(`update ${S(call)}.saved_views set name = $1, filters = $2, sort = $3, columns = $4, layout = $5, group_by = $6, owner = $7, updated_at = $8 where id = $9 returning *`, [...values, id] as never[]);
      return toView(w.person)(row!);
    }
    const [row] = await call.tx.unsafe<ViewRow[]>(
      `insert into ${S(call)}.saved_views (name, filters, sort, columns, layout, group_by, owner, updated_at, app, sheet, created_by, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $8) returning *`,
      [...values, app.id, sheetId, w.person] as never[],
    );
    return toView(w.person)(row!);
  });
}

export async function deleteView(sql: postgres.Sql, w: Who, id: string): Promise<void> {
  await asPerson(sql, w.company, w.person, at(w), async (call) => {
    const [was] = await call.tx.unsafe<{ app: string; sheet: string; owner: string | null }[]>(`select app, sheet, owner from ${S(call)}.saved_views where id = $1 for update`, [id]);
    if (!was) throw new KernelError(NO_VIEW);
    const { app, sheet } = await sheetFor(call, was.app, was.sheet).catch(() => {
      throw new KernelError(NO_VIEW);
    });
    if (was.owner === null ? !(await canAtAll(call, app, sheet, "customize")) : was.owner !== w.person) throw new KernelError(NO_VIEW);
    await call.tx.unsafe(`delete from ${S(call)}.saved_views where id = $1`, [id]);
  });
}

// How this person arranges the sheet's table; null until they change it.
export async function tablePrefsFor(sql: postgres.Sql, w: Who, appRef: string, sheetId: string): Promise<TableColumns | null> {
  return asPerson(sql, w.company, w.person, at(w), async (call) => {
    const { app } = await sheetFor(call, appRef, sheetId);
    const [row] = await call.tx.unsafe<{ columns: TableColumns }[]>(`select columns from ${S(call)}.table_prefs where person = $1 and app = $2 and sheet = $3`, [w.person, app.id, sheetId]);
    return row?.columns ?? null;
  });
}

const prefsInput = z.object({
  order: z.array(z.string()),
  hidden: z.array(z.string()),
  widths: z.record(z.string(), z.number().int().min(60).max(800)),
  frozen: z.boolean(),
  layout: z.enum(["table", "board"]).optional(),
  groupBy: groupInput.nullable().optional(),
});

export async function saveTablePrefs(sql: postgres.Sql, w: Who, appRef: string, sheetId: string, columns: TableColumns | null): Promise<void> {
  await asPerson(sql, w.company, w.person, at(w), async (call) => {
    const { app, sheet } = await sheetFor(call, appRef, sheetId);
    if (!columns) return void (await call.tx.unsafe(`delete from ${S(call)}.table_prefs where person = $1 and app = $2 and sheet = $3`, [w.person, app.id, sheetId]));
    const parsed = prefsInput.safeParse(columns);
    if (!parsed.success) throw new KernelError("Those column settings can't be saved.");
    checkView(call, app, sheet, { filters: [], sort: null, columns: parsed.data, layout: parsed.data.layout, groupBy: parsed.data.groupBy ?? null });
    await call.tx.unsafe(
      `insert into ${S(call)}.table_prefs (person, app, sheet, columns, updated_at) values ($1, $2, $3, $4, $5) on conflict (person, app, sheet) do update set columns = excluded.columns, updated_at = excluded.updated_at`,
      [w.person, app.id, sheetId, call.tx.json(parsed.data as never), at(w).toISOString()],
    );
  });
}
