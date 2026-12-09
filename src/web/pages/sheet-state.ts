// The Data tab's state in its address (F10), so a table can be linked, reloaded and redrawn by any part: the sheet,
// search, sort, filters, layout, grouping and saved view. Filters travel as one JSON list (`f`); the Filter menu
// sends what it adds as plain fields (add.in.status, add.has.customer, add.from.value…), read into that list here.
import type { Sheet } from "../../appfile/file.ts";
import type { Filter, GroupBy, Sort } from "../../kernel/query.ts";
import { parseDate } from "../../lib/parse.ts";
import type { SheetQuery } from "./sheet.ts";

type Query = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const all = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

function filtersOf(text: string | undefined): Filter[] {
  if (!text) return [];
  try {
    const list = JSON.parse(text) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (f): f is Filter =>
        !!f && typeof f === "object" && typeof (f as Filter).column === "string" &&
        (((f as Filter).op === "in" && Array.isArray((f as { values: unknown }).values)) || ((f as Filter).op === "contains" && typeof (f as { text: unknown }).text === "string") || (f as Filter).op === "between"),
    );
  } catch {
    return [];
  }
}

export function queryFrom(q: Query): SheetQuery {
  const dir = one(q.dir) === "desc" ? "desc" : "asc";
  const sort = one(q.sort);
  const group = one(q.group);
  // A layout the address names; none, and a saved view's own (else the table) is shown.
  const layout = one(q.layout);
  const out: SheetQuery = { filters: filtersOf(one(q.f)), ...(layout === "board" || layout === "table" ? { layout } : {}) };
  if (one(q.sheet)) out.sheet = one(q.sheet)!;
  if (one(q.q)) out.search = one(q.q)!;
  if (sort) out.sort = { column: sort, dir } satisfies Sort;
  const by = one(q.by);
  if (group) out.group = { column: group, ...(by === "month" || by === "team" ? { by } : {}) } satisfies GroupBy;
  if (one(q.view)) out.view = one(q.view)!;
  // A later page, and how many rows the table had loaded (sent by table-pages.js).
  if (one(q.at)) out.at = one(q.at)!;
  if (one(q.after) !== undefined) out.after = one(q.after)!;
  const upto = Number(one(q.upto));
  if (Number.isSafeInteger(upto) && upto > 0) out.upto = upto;
  return out;
}

// The address of a table in this state; extra: anything else for a part (row, col…).
export function queryString(v: { sheet: { id: string } | string; search?: string; sort?: Sort | null; filters?: Filter[]; group?: GroupBy | null; layout?: string; view?: string | null }, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams({ sheet: typeof v.sheet === "string" ? v.sheet : v.sheet.id });
  if (v.view) p.set("view", v.view);
  if (v.search) p.set("q", v.search);
  if (v.sort) (p.set("sort", v.sort.column), p.set("dir", v.sort.dir));
  if (v.filters?.length) p.set("f", JSON.stringify(v.filters));
  // The table is said only over a saved view, whose own layout may be the board.
  if (v.layout === "board" || (v.layout === "table" && v.view)) p.set("layout", v.layout);
  if (v.group) (p.set("group", v.group.column), v.group.by ? p.set("by", v.group.by) : null);
  for (const [k, x] of Object.entries(extra)) p.set(k, x);
  return p.toString();
}

// What the Filter menu adds, read for the sheet's columns: a column given again replaces its earlier filter.
export function addedFilters(sheet: Sheet, q: Query, before: Filter[]): Filter[] {
  const added: Filter[] = [];
  for (const c of sheet.columns) {
    const picked = all(q[`add.in.${c.id}`]).filter(Boolean);
    if (picked.length) added.push({ column: c.id, op: "in", values: picked });
    const has = one(q[`add.has.${c.id}`])?.trim();
    if (has) added.push({ column: c.id, op: "contains", text: has });
    const from = one(q[`add.from.${c.id}`])?.trim();
    const to = one(q[`add.to.${c.id}`])?.trim();
    if (from || to) {
      const date = c.type === "date" || c.type === "datetime";
      const read = (t: string | undefined) => {
        if (!t) return null;
        if (date) return parseDate(t);
        const n = Number(t.replace(/[\p{Sc},\s%]/gu, ""));
        return Number.isFinite(n) ? (c.type === "money" ? Math.round(n * 100) : n) : null;
      };
      added.push({ column: c.id, op: "between", from: read(from), to: read(to) });
    }
  }
  return [...before.filter((f) => !added.some((a) => a.column === f.column)), ...added];
}

export const hasAdded = (q: Query) => Object.keys(q).some((k) => k.startsWith("add."));
