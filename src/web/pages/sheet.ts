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
import { countOf, cursorFrom, cursorText, firstPage, groupTotals, pageRows, type PageQuery } from "../../kernel/pages.ts";
import { groupable, groupKeyOf, type Filter, type GroupBy, type Sort } from "../../kernel/query.ts";
import { appsFor, listRows, movesFor, type Row } from "../../kernel/reads.ts";
import type { LoadedApp } from "../../kernel/setup.ts";
import { shown } from "../../kernel/values.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { displayValue, formatMonth, US, type Formats } from "../../lib/format.ts";

export const NO_APP = "That app doesn't exist, or you can't see it.";

export type Cell = { column: Column; value: unknown; text: string; editable: boolean };
// dated: a dated sheet's row in force, still to come or over (M30); reversed: a ledger's entry another reverses (M29).
export type ViewRow = { id: string; title: string; cells: Cell[]; step: Step | null; moves: Step[]; dated?: DatedState; reversed?: boolean; level?: number; branch?: boolean };
// count: exact, or about (about: true) when counting every row would be slow (G4).
export type SheetTab = { id: string; name: string; count: number; about: boolean };
// A group of the table's rows (Options › Group), with its own count and money sums (none while the count is about).
export type RowGroup = { key: string; label: string; count: number; about: boolean; sums: Record<string, number> };
// What the table's body shows, in order: a group's heading, its rows, then its subtotal.
export type Item = { kind: "row"; row: ViewRow } | { kind: "group"; group: RowGroup } | { kind: "subtotal"; group: RowGroup };
// A board's column: a step, its count, and its first cards; next: where its next cards start.
export type Lane = { step: Step; count: number; about: boolean; cards: ViewRow[]; next: string | null };
export type SheetView = {
  app: LoadedApp;
  sheet: Sheet;
  tabs: SheetTab[];
  columns: Column[];
  rows: ViewRow[]; // the rows drawn, with any asked for by id
  items: Item[]; // this page of the table's body
  next: string | null; // where the next page starts, or null at the end
  lastGroup: string | null; // the group the page ends in
  count: number;
  about: boolean; // the count is an estimate (and the sums are left out)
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
  lanes: Lane[] | null;
  people: { id: string; name: string }[];
  canShare: boolean;
  admin: boolean; // a company admin: Customize and the + after the last column
  formats: Formats; // the company's money, numbers and dates (Settings › Money and dates)
  widths: Record<string, number>; // columns this person widened, in px
  frozen: boolean; // the name column stays in view while the table scrolls sideways
  order: string[]; // the person's own order of the columns
};

// A column's place: the name first, then the person's order, then the rest as the sheet has them.
export function columnRank(sheet: Sheet, order: string[]): (id: string) => number {
  const at = new Map(sheet.columns.map((c, i) => [c.id, i]));
  return (id) => (id === sheet.titleColumn ? -1 : order.includes(id) ? order.indexOf(id) : order.length + (at.get(id) ?? 0));
}

// What the table shows: the sheet, search, sort and filters (in the database), the layout and grouping, the columns
// left out, and the saved view it came from, if any.
// upto: how many rows the table had loaded, drawn again after a change (100 to 1,000); rows: rows to read as well, by id
// (the one being changed); at and after: a later page (the cursor, and the group the page before ended in).
export type SheetQuery = { sheet?: string; search?: string; sort?: Sort | null; filters?: Filter[]; group?: GroupBy | null; layout?: "table" | "board"; hidden?: string[]; view?: string | null; upto?: number; rows?: string[]; at?: string; after?: string };

// The rows a page holds, and a board column's cards at a time.
export const PAGE_ROWS = 100;
export const LANE_CARDS = 25;
const MOST_ROWS = 1000;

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
  const [prefs] = await call.tx.unsafe<{ columns: { hidden: string[]; order?: string[]; widths?: Record<string, number>; frozen?: boolean } }[]>(`select columns from ${S}.table_prefs where person = $1 and app = $2 and sheet = $3`, [call.ctx.person, app.id, sheet.id]);
  if (saved) qy = { ...qy, filters: qy.filters?.length ? qy.filters : saved.filters, sort: qy.sort ?? saved.sort, layout: qy.layout ?? (saved.layout === "board" ? "board" : "table"), group: qy.group ?? saved.group_by };
  qy = { ...qy, hidden: qy.hidden ?? saved?.columns?.hidden ?? prefs?.columns.hidden ?? [] };
  const sort = qy.sort && sheet.columns.some((c) => c.id === qy.sort!.column) ? qy.sort : null;
  const search = qy.search?.trim() ?? "";
  const filters = (qy.filters ?? []).filter((f) => sheet.columns.some((c) => c.id === f.column));
  const hidden = (qy.hidden ?? []).filter((id) => id !== sheet.titleColumn);
  const group = qy.group && sheet.columns.some((c) => c.id === qy.group!.column && !c.hintFor) && groupable(sheet, qy.group) ? qy.group : null;
  const layout = qy.layout === "board" && sheet.steps?.length ? "board" : "table";
  const where: PageQuery = { ...(search ? { search } : {}), ...(filters.length ? { filters } : {}) };
  const later = cursorFrom(qy.at);
  // The tabs' counts and the totals are read with the first page only.
  const tabs: SheetTab[] = [];
  let totals = { count: { n: 0, about: false }, sums: {} as Record<string, number> | null };
  if (!later) {
    for (const s of visible) {
      const t = s.id === sheet.id && !filters.length && !search ? null : await countOf(call, app, s, {}, false);
      tabs.push({ id: s.id, name: s.name, count: t?.count.n ?? 0, about: t?.count.about ?? false });
    }
    totals = await countOf(call, app, sheet, where);
    const own = tabs.find((t) => t.id === sheet.id)!;
    if (!filters.length && !search) Object.assign(own, { count: totals.count.n, about: totals.count.about });
  }
  // The person's own order of the columns (Options › Columns), the name first (G5).
  const rank = columnRank(sheet, prefs?.columns.order ?? []);
  const byRank = <T,>(list: T[], id: (x: T) => string) => [...list].sort((a, b) => rank(id(a)) - rank(id(b)));
  const { names, load } = await namesFor(call, app, sheet);
  const draw = async (found: Row[]) => {
    await load(found);
    const out: ViewRow[] = [];
    // A tree read as a tree keeps each row's level and whether rows sit under it, for its folds.
    for (const r of found) out.push({ ...(await viewRow(call, app, sheet, r, names, f)), ...(r.level !== undefined ? { level: r.level, branch: !!r.branch } : {}) });
    const reversed = await reversedAmong(call, app, sheet, out.map((r) => r.id));
    for (const r of out) if (reversed.has(r.id)) r.reversed = true;
    return out.map((r) => ({ ...r, cells: byRank(r.cells.filter((c) => !hidden.includes(c.column.id)), (c) => c.column.id) }));
  };
  const page: PageQuery = { ...where, ...(sort ? { sort } : {}), ...(group && layout === "table" ? { group } : {}) };
  const at = later ?? firstPage(totals.count.about);
  const limit = later ? PAGE_ROWS : Math.min(MOST_ROWS, Math.max(PAGE_ROWS, qy.upto ?? 0));
  let rows: ViewRow[] = [];
  let items: Item[] = [];
  let next: string | null = null;
  let lastGroup: string | null = null;
  let lanes: Lane[] | null = null;
  if (layout === "board") {
    if (!later) lanes = await lanesOf(call, app, sheet, page, draw);
    rows = (lanes ?? []).flatMap((l) => l.cards);
  } else {
    const got = await pageRows(call, app, sheet, page, at, limit);
    rows = await draw(got.rows);
    next = got.next ? cursorText(got.next) : null;
    items = rows.map((row) => ({ kind: "row" as const, row }));
    if (group) {
      const grouped = await groupedItems(call, app, sheet, page, group, got.rows, rows, names, at.big, qy.after ?? null, !got.next);
      items = grouped.items;
      lastGroup = grouped.last;
    }
  }
  // The rows asked for by id (the one being changed) are read too, wherever they are in the table.
  const missing = (qy.rows ?? []).filter((id) => !rows.some((r) => r.id === id));
  if (missing.length) rows = [...rows, ...(await draw(await listRows(call, app.key, sheet.id, { ids: missing })))];
  return {
    app,
    sheet,
    tabs,
    columns: byRank(tableColumns(sheet).filter((c) => !hidden.includes(c.id)), (c) => c.id),
    widths: prefs?.columns.widths ?? {},
    frozen: !!prefs?.columns.frozen,
    order: prefs?.columns.order ?? [],
    rows,
    items,
    next,
    lastGroup,
    count: totals.count.n,
    about: totals.count.about,
    sums: totals.sums ?? {},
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
    lanes,
    people: [...call.setup.people].map(([id, p]) => ({ id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)),
    canShare: await canAtAll(call, app, sheet, "customize"),
    admin: !!call.setup.people.get(call.ctx.person)?.admin,
    formats: f,
  };
}

type Draw = (found: Row[]) => Promise<ViewRow[]>;

// A board's columns: each step's count and its first cards, read in SQL a column at a time.
async function lanesOf(call: Call, app: LoadedApp, sheet: Sheet, qy: PageQuery, draw: Draw): Promise<Lane[]> {
  const stepCol = sheet.columns.find((c) => c.type === "step");
  if (!stepCol) return [];
  const out: Lane[] = [];
  for (const step of sheet.steps ?? []) {
    const lane: PageQuery = { ...qy, filters: [...(qy.filters ?? []), { column: stepCol.id, op: "in", values: [step.id] }] };
    const { count } = await countOf(call, app, sheet, lane, false);
    const got = await pageRows(call, app, sheet, lane, firstPage(count.about), LANE_CARDS);
    out.push({ step, count: count.n, about: count.about, cards: await draw(got.rows), next: got.next ? cursorText(got.next) : null });
  }
  return out;
}

// One board column's next cards.
export async function laneCards(call: Call, appKey: string, qy: SheetQuery, stepId: string, given?: Formats): Promise<{ v: SheetView; cards: ViewRow[]; next: string | null; step: Step }> {
  // The board's state with a later place: no tabs, totals or rows of its own are read.
  const v = await sheetView(call, appKey, { ...qy, layout: "board", group: null, at: qy.at ?? "0" }, given);
  const stepCol = v.sheet.columns.find((c) => c.type === "step");
  const step = v.sheet.steps?.find((s) => s.id === stepId);
  const at = cursorFrom(qy.at);
  if (!stepCol || !step || !at) return { v, cards: [], next: null, step: step ?? ({ id: stepId, name: stepId } as Step) };
  const lane: PageQuery = { ...(v.search ? { search: v.search } : {}), filters: [...v.filters, { column: stepCol.id, op: "in", values: [step.id] }], ...(v.sort ? { sort: v.sort } : {}) };
  const got = await pageRows(call, v.app, v.sheet, lane, at, LANE_CARDS);
  const { names, load } = await namesFor(call, v.app, v.sheet);
  await load(got.rows);
  const cards: ViewRow[] = [];
  for (const r of got.rows) cards.push(await viewRow(call, v.app, v.sheet, r, names, v.formats));
  return { v, cards, next: got.next ? cursorText(got.next) : null, step };
}

// The page's rows in groups, in the column's own order (steps and choices as set, people by name, months in time),
// rows without a value last: a heading before each group's first row and its subtotal after its last, counted and
// added up in SQL. after: the group the page before ended in; end: whether this is the last page.
async function groupedItems(call: Call, app: LoadedApp, sheet: Sheet, qy: PageQuery, g: GroupBy, found: Row[], rows: ViewRow[], names: Awaited<ReturnType<typeof namesFor>>["names"], big: boolean, after: string | null, end: boolean): Promise<{ items: Item[]; last: string | null }> {
  const c = sheet.columns.find((x) => x.id === g.column)!;
  const teams = g.by === "team" ? await teamsOf(call) : undefined;
  const keys = found.map((r) => groupKeyOf(g, r.data[c.id], teams));
  const totals = await groupTotals(call, app, sheet, qy, g, [...(after !== null ? [after] : []), ...keys], big);
  const labelOf = (key: string) =>
    !key
      ? `No ${(g.by === "team" ? "team" : c.name).toLowerCase()}`
      : g.by === "month" || g.by === "team"
        ? (g.by === "month" ? formatMonth(key) : key)
        : c.type === "step"
          ? (sheet.steps?.find((s) => s.id === key)?.name ?? key)
          : c.type === "choice"
            ? (c.options?.find((o) => o.id === key)?.name ?? key)
            : c.type === "person"
              ? (names.person(key) ?? key)
              : c.type === "link"
                ? names.row(key) || key
                : key;
  const groupOf = (key: string): RowGroup => {
    const t = totals.get(key);
    return { key, label: labelOf(key), count: t?.count.n ?? 0, about: t?.count.about ?? false, sums: t?.sums ?? {} };
  };
  const items: Item[] = [];
  let at = after;
  rows.forEach((row, i) => {
    const key = keys[i]!;
    if (key !== at) {
      if (at !== null) items.push({ kind: "subtotal", group: groupOf(at) });
      items.push({ kind: "group", group: groupOf(key) });
      at = key;
    }
    items.push({ kind: "row", row });
  });
  if (end && at !== null) items.push({ kind: "subtotal", group: groupOf(at) });
  return { items, last: at };
}

// Each person's team, as People has it.
async function teamsOf(call: Call): Promise<Map<string, string>> {
  const rows = await call.tx.unsafe<{ id: string; team: string | null }[]>(`select id::text as id, team from "${call.setup.schema}".people`);
  return new Map(rows.filter((r) => r.team).map((r) => [r.id, r.team!]));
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
