// What the Data tab shows of one sheet (F9), read with the person's own access in one transaction: the sheets they
// can open as tabs with their counts, the columns, each row's values as words, what they may change in it, the
// steps they may move it to, and the totals over every row they can see.
import type { Column, Sheet, Step } from "../../appfile/file.ts";
import { datedOf, keptByKernel, ledgerOf } from "../../appfile/file.ts";
import { datedState, type DatedState } from "../../kernel/dated.ts";
import { reversedAmong } from "../../kernel/ledger.ts";
import { canAtAll, linkTarget, may, titleOf, tryLoad, type Call } from "../../kernel/call.ts";
import { KernelError } from "../../kernel/company.ts";
import { quickOf } from "../../kernel/form.ts";
import type { Filter, GroupBy, Sort } from "../../kernel/query.ts";
import { appsFor, listRows, movesFor, sheetTotals, type Row } from "../../kernel/reads.ts";
import type { LoadedApp } from "../../kernel/setup.ts";
import { shown } from "../../kernel/values.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { displayValue, formatMonth, US, type Formats } from "../../lib/format.ts";

export const NO_APP = "That app doesn't exist, or you can't see it.";

export type Cell = { column: Column; value: unknown; text: string; editable: boolean };
// dated: a dated sheet's row in force, still to come or over (M30); reversed: a ledger's entry another reverses (M29).
export type ViewRow = { id: string; title: string; cells: Cell[]; step: Step | null; moves: Step[]; dated?: DatedState; reversed?: boolean };
export type SheetTab = { id: string; name: string; count: number };
// A group of the table's rows (Options › Group), with its own count and money sums.
export type RowGroup = { key: string; label: string; rows: ViewRow[]; count: number; sums: Record<string, number> };
export type SheetView = {
  app: LoadedApp;
  sheet: Sheet;
  tabs: SheetTab[];
  columns: Column[];
  rows: ViewRow[];
  count: number;
  sums: Record<string, number>;
  canAdd: boolean;
  canDelete: boolean;
  canPick: boolean; // rows can be picked (the role may delete in this sheet)
  quick: Column[];
  rowOne: string;
  sort: Sort | null;
  search: string;
  filters: Filter[];
  group: GroupBy | null;
  layout: "table" | "board";
  hidden: string[];
  view: string | null;
  groups: RowGroup[] | null;
  people: { id: string; name: string }[];
  canShare: boolean;
  admin: boolean; // a company admin: Customize and the + after the last column
  formats: Formats; // the company's money, numbers and dates (Settings › Money and dates)
};

// What the table shows: the sheet, search, sort and filters (in the database), the layout and grouping, the columns
// left out, and the saved view it came from, if any.
export type SheetQuery = { sheet?: string; search?: string; sort?: Sort | null; filters?: Filter[]; group?: GroupBy | null; layout?: "table" | "board"; hidden?: string[]; view?: string | null };

// The sheets a person works in on the Data tab: a document's lines are read with their document (F10).
const tabbed = (s: Sheet) => !s.parentSheet;

// The columns the table shows: a worked-out value shown beside another column is read there, not as its own.
export const tableColumns = (sheet: Sheet) => sheet.columns.filter((c) => !c.hintFor);

// The questions a new row asks in the table: its name, what is required, and what its form adds; given the app, the
// form's full rule too (Bike 1's quickOf: what the sheet's checks and its rules for a new row read). Columns the
// kernel fills, or kept from before, are never asked.
export function quickColumns(sheet: Sheet, app?: { id: string; file: LoadedApp["file"]; others: LoadedApp[] }): Column[] {
  const ask = new Set(
    app
      ? quickOf(app.file, app.id, sheet, new Map(app.others.map((a) => [a.id, a.file] as const)))
      : [sheet.titleColumn, ...(sheet.form?.quick ?? []), ...sheet.columns.filter((c) => c.required).map((c) => c.id)],
  );
  return sheet.columns.filter((c) => ask.has(c.id) && c.type !== "computed" && c.type !== "step" && !c.hintFor && !c.replacedBy && !keptByKernel(sheet, c.id));
}

// A cell changed in place: not the name (that opens the row), nor what is worked out, moved by steps, kept from before
// or filled by the kernel, nor a question the row doesn't ask.
// A ledger's entries are only added (M29), and a dated row in force is kept as it is (M30).
const inPlace = (sheet: Sheet, c: Column, data: Record<string, unknown>, today: string) =>
  !ledgerOf(sheet) &&
  !(datedOf(sheet) && datedState(sheet, data, today) !== "later") &&
  c.id !== sheet.titleColumn && c.type !== "computed" && c.type !== "step" && c.type !== "file" && c.type !== "money_range" && !c.replacedBy && !keptByKernel(sheet, c.id) && shown(c, data, today);

// The names a row's values read as (the kernel's, shared with the export).
import { namesFor } from "../../kernel/names.ts";
export { namesFor };

export async function viewRow(call: Call, app: LoadedApp, sheet: Sheet, row: Row, names: Awaited<ReturnType<typeof namesFor>>["names"], f: Formats = US): Promise<ViewRow> {
  const canEdit = await may(call, app, sheet, "edit", row);
  const stepCol = sheet.columns.find((c) => c.type === "step");
  const step = stepCol ? (sheet.steps?.find((s) => s.id === row.data[stepCol.id]) ?? null) : null;
  return {
    id: row.id,
    title: await titleOf(call, app, sheet, row.data),
    cells: tableColumns(sheet).map((c) => ({ column: c, value: row.data[c.id] ?? null, text: displayValue(c, row.data[c.id], names, f), editable: canEdit && inPlace(sheet, c, row.data, call.ctx.today) })),
    step,
    moves: stepCol ? await movesFor(call, app, sheet, row) : [],
    ...(datedOf(sheet) ? { dated: datedState(sheet, row.data, call.ctx.today)! } : {}),
  };
}

// One app's sheet as the Data tab shows it; refused as not there when the person can't see it.
export async function sheetView(call: Call, appKey: string, qy: SheetQuery = {}, given?: Formats): Promise<SheetView> {
  const f = given ?? (await companyFormats(call.tx, call.ctx.company));
  const app = (await appsFor(call)).find((a) => a.key === appKey);
  if (!app) throw new KernelError(NO_APP);
  const visible: Sheet[] = [];
  for (const s of app.file.sheets.filter(tabbed)) if (await canAtAll(call, app, s, "see")) visible.push(s);
  const sheet = visible.find((s) => s.id === qy.sheet) ?? visible[0];
  if (!sheet) throw new KernelError(NO_APP);
  // A saved view gives what the address doesn't; the person's own columns, unless the view has its own.
  const S = `"${call.setup.schema}"`;
  const [saved] = qy.view
    ? await call.tx.unsafe<{ filters: Filter[]; sort: Sort | null; columns: { hidden: string[] } | null; layout: string; group_by: GroupBy | null }[]>(
        `select filters, sort, columns, layout, group_by from ${S}.saved_views where id::text = $1 and app = $2 and sheet = $3 and (owner is null or owner = $4)`,
        [qy.view, app.id, sheet.id, call.ctx.person],
      )
    : [];
  const [prefs] = await call.tx.unsafe<{ columns: { hidden: string[] } }[]>(`select columns from ${S}.table_prefs where person = $1 and app = $2 and sheet = $3`, [call.ctx.person, app.id, sheet.id]);
  if (saved) qy = { ...qy, filters: qy.filters?.length ? qy.filters : saved.filters, sort: qy.sort ?? saved.sort, layout: qy.layout ?? (saved.layout === "board" ? "board" : "table"), group: qy.group ?? saved.group_by };
  qy = { ...qy, hidden: qy.hidden ?? saved?.columns?.hidden ?? prefs?.columns.hidden ?? [] };
  const sort = qy.sort && sheet.columns.some((c) => c.id === qy.sort!.column) ? qy.sort : null;
  const search = qy.search?.trim() ?? "";
  const tabs: SheetTab[] = [];
  for (const s of visible) tabs.push({ id: s.id, name: s.name, count: (await sheetTotals(call, app.key, s.id)).count });
  const filters = (qy.filters ?? []).filter((f) => sheet.columns.some((c) => c.id === f.column));
  const where = { ...(search ? { search } : {}), ...(filters.length ? { filters } : {}) };
  const found = await listRows(call, app.key, sheet.id, { ...(sort ? { sort } : {}), ...where });
  const { names, load } = await namesFor(call, app, sheet);
  await load(found);
  const rows: ViewRow[] = [];
  for (const r of found) rows.push(await viewRow(call, app, sheet, r, names, f));
  const reversed = await reversedAmong(call, app, sheet, rows.map((r) => r.id));
  for (const r of rows) if (reversed.has(r.id)) r.reversed = true;
  const totals = await sheetTotals(call, app.key, sheet.id, where);
  const hidden = (qy.hidden ?? []).filter((id) => id !== sheet.titleColumn);
  const group = qy.group && sheet.columns.some((c) => c.id === qy.group!.column && !c.hintFor) ? qy.group : null;
  const layout = qy.layout === "board" && sheet.steps?.length ? "board" : "table";
  const shownRows = rows.map((r) => ({ ...r, cells: r.cells.filter((c) => !hidden.includes(c.column.id)) }));
  return {
    app,
    sheet,
    tabs,
    columns: tableColumns(sheet).filter((c) => !hidden.includes(c.id)),
    rows: shownRows,
    count: totals.count,
    sums: totals.sums,
    canAdd: await canAtAll(call, app, sheet, "add"),
    canDelete: !ledgerOf(sheet) && (await canAtAll(call, app, sheet, "delete")),
    // Picking stays with those whose role may delete here, also on a ledger where nothing is deleted (M29).
    canPick: await canAtAll(call, app, sheet, "delete"),
    quick: quickColumns(sheet, { id: app.id, file: app.file, others: call.setup.apps }),
    rowOne: sheet.row?.one ?? "row",
    sort,
    search,
    filters,
    group,
    layout,
    hidden,
    view: saved ? qy.view! : null,
    groups: group && layout === "table" ? groupRows(sheet, group, found, shownRows, names) : null,
    people: [...call.setup.people].map(([id, p]) => ({ id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
    canShare: await canAtAll(call, app, sheet, "customize"),
    admin: !!call.setup.people.get(call.ctx.person)?.admin,
    formats: f,
  };
}

// The rows in groups, in the column's own order (steps and choices as set, people by name, months in time), rows
// without a value last; each group's count and its money sums.
function groupRows(sheet: Sheet, g: GroupBy, found: Row[], rows: ViewRow[], names: { person: (id: string) => string | undefined }): RowGroup[] {
  const c = sheet.columns.find((x) => x.id === g.column)!;
  const keyOf = (r: Row) => {
    const x = r.data[c.id];
    if (x === null || x === undefined || x === "") return "";
    return g.by === "month" ? String(x).slice(0, 7) : String(x);
  };
  const labelOf = (key: string) =>
    !key ? `No ${c.name.toLowerCase()}` : g.by === "month" ? formatMonth(key) : c.type === "step" ? (sheet.steps?.find((s) => s.id === key)?.name ?? key) : c.type === "choice" ? (c.options?.find((o) => o.id === key)?.name ?? key) : c.type === "person" ? (names.person(key) ?? key) : key;
  const order = c.type === "step" ? (sheet.steps ?? []).map((s) => s.id) : c.type === "choice" ? (c.options ?? []).map((o) => o.id) : null;
  const groups = new Map<string, RowGroup>();
  found.forEach((r, i) => {
    const key = keyOf(r);
    const at = groups.get(key) ?? { key, label: labelOf(key), rows: [], count: 0, sums: {} };
    at.rows.push(rows[i]!);
    at.count++;
    for (const m of sheet.columns.filter((x) => x.type === "money")) {
      const n = r.data[m.id];
      if (typeof n === "number") at.sums[m.id] = (at.sums[m.id] ?? 0) + n;
    }
    groups.set(key, at);
  });
  const rank = (k: string) => (!k ? Infinity : order ? (order.indexOf(k) === -1 ? order.length : order.indexOf(k)) : 0);
  return [...groups.values()].sort((a, b) => rank(a.key) - rank(b.key) || (order || g.by === "month" ? a.key.localeCompare(b.key) : a.label.localeCompare(b.label)));
}

// The choices a cell's editor offers: a choice's options, the company's people, or the rows a link may point at.
export async function choicesFor(call: Call, app: LoadedApp, c: Column): Promise<{ id: string; name: string }[] | null> {
  if (c.type === "choice") return c.options ?? [];
  if (c.type === "person") return [...call.setup.people].map(([id, p]) => ({ id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name));
  if (c.type === "link") {
    const t = linkTarget(call, app, c);
    if (!t || !(await canAtAll(call, t.app, t.sheet, "see"))) return [];
    const rows = await listRows(call, t.app.key, t.sheet.id, {});
    const out: { id: string; name: string }[] = [];
    for (const r of rows) out.push({ id: r.id, name: await titleOf(call, t.app, t.sheet, r.data) });
    return out;
  }
  return null;
}
