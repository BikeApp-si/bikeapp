// A table a page at a time (G4), so it stays fast at millions of rows. While the rows that match can be counted
// exactly (counts.ts) they are read as listRows reads them, a page at a time from an offset. Past that, the order is
// read in parts that each come straight from an index: a sort or a group by a step, a choice, a person or a linked row
// reads one value at a time, in the column's own order; a sort from high to low reads the rows with a value, then
// those without; a page is the next rows of the part it reached. A page's place (its cursor) says which way it was
// read, so the next one carries on the same way. Every part is read inside the person's access.
import type { Column, Sheet } from "../appfile/file.ts";
import { q } from "../tables/ddl.ts";
import { asThePerson } from "./asking.ts";
import { linkTarget, type Call } from "./call.ts";
import { aboutIfLarge, countRows, type Count } from "./counts.ts";
import { columnOf, columnSql, enumerable, groupable, groupKeySql, groupMatchSql, monthByDate, mustBeInDatabase, orderOf, orderSql, Params, sortKey, summedColumns, type GroupBy, type Sort } from "./query.ts";
import { finished, listRows, rowOf, whereOf, type Query, type Row } from "./reads.ts";
import { tableOf, type LoadedApp } from "./setup.ts";

// big: read in parts; g and s: the group's part and the sort's part within it; off: the rows of that part read so far.
export type Cursor = { big: boolean; g: number; s: number; off: number };
export const firstPage = (big: boolean): Cursor => ({ big, g: 0, s: 0, off: 0 });
export const cursorText = (c: Cursor) => (c.big ? `${c.g}.${c.s}.${c.off}` : `${c.off}`);
export function cursorFrom(text: string | null | undefined): Cursor | null {
  if (!text) return null;
  const n = text.split(".").map(Number);
  if (n.some((x) => !Number.isSafeInteger(x) || x < 0)) return null;
  if (n.length === 1) return { big: false, g: 0, s: 0, off: n[0]! };
  if (n.length === 3) return { big: true, g: n[0]!, s: n[1]!, off: n[2]! };
  return null;
}

// What a page reads: the filters, search and sort asked for, and the grouping.
export type PageQuery = Omit<Query, "limit" | "offset" | "ids" | "parent">;

// One part of the order: the rows it holds (null: every row) and their order within it.
type Part = { match: (p: Params) => string | null; order: (p: Params) => string };
type Parts = (i: number) => Promise<Part | null>;

// Many empty parts in a row (people or linked rows with nothing here) end a page early; the next carries on.
const MAX_PARTS = 200;

const one = (order: (p: Params) => string): Parts => async (i) => (i === 0 ? { match: () => null, order } : null);

// The values of a step, choice, person or linked row in the column's order (dir), each a part, then the values no
// longer offered (a step or choice taken out), then the rows without one.
function valueParts(call: Call, app: LoadedApp, sheet: Sheet, c: Column, dir: "asc" | "desc", within: (p: Params) => string): Parts {
  const g: GroupBy = { column: c.id };
  const keyed = (key: string): Part => ({ match: (p) => groupMatchSql(sheet, g, key, p), order: within });
  const empty: Part = { match: () => `${columnSql(c)} is null`, order: within };
  if (c.type === "step" || c.type === "choice") {
    const known = dir === "desc" ? orderOf(sheet, c).reverse() : orderOf(sheet, c);
    const other: Part = { match: (p) => `${columnSql(c)} is not null and ${columnSql(c)} <> all(${p.add(known)}::text[])`, order: (p) => [columnSql(c), within(p)].filter(Boolean).join(", ") };
    const list = [...known.map(keyed), other, empty];
    return async (i) => list[i] ?? null;
  }
  // People and linked rows, by name: read a batch at a time, so a sheet linked to many rows starts at once.
  const ids: string[] = [];
  let done = false;
  const batch = async () => {
    if (c.type === "person") {
      const people = await call.tx.unsafe<{ id: string }[]>(`select id::text as id from ${q(call.setup.schema)}.people order by name ${dir}, id`);
      ids.push(...people.map((x) => x.id));
      done = true;
      return;
    }
    const t = linkTarget(call, app, c);
    if (!t) return void (done = true);
    const title = t.sheet.columns.find((x) => x.id === t.sheet.titleColumn);
    const by = title && ["text", "email", "phone", "url"].includes(title.type) ? `lower(${q(title.id)}) ${dir} nulls last, __seq` : "__seq";
    const got = await call.tx.unsafe<{ id: string }[]>(`select __id::text as id from ${tableOf(call.setup, t.app, t.sheet)} order by ${by} limit 500 offset ${ids.length}`);
    ids.push(...got.map((x) => x.id));
    if (got.length < 500) done = true;
  };
  return async (i) => {
    while (i >= ids.length && !done) await batch();
    if (i < ids.length) return keyed(ids[i]!);
    return i === ids.length ? empty : null;
  };
}

// The months a date column's rows fall in, first to last, each a part, then the rows without a date.
async function monthParts(call: Call, app: LoadedApp, sheet: Sheet, c: Column, within: (p: Params) => string): Promise<Parts> {
  const [r] = await call.tx.unsafe<{ a: string | null; b: string | null }[]>(`select to_char(min(${q(c.id)}), 'YYYY-MM') as a, to_char(max(${q(c.id)}), 'YYYY-MM') as b from ${tableOf(call.setup, app, sheet)}`);
  const months: string[] = [];
  if (r?.a && r.b) for (let [y, m] = r.a.split("-").map(Number) as [number, number]; `${y}-${String(m).padStart(2, "0")}` <= r.b; m === 12 ? ((y += 1), (m = 1)) : (m += 1)) months.push(`${y}-${String(m).padStart(2, "0")}`);
  const g: GroupBy = { column: c.id, by: "month" };
  const list: Part[] = [...months.map((k) => ({ match: (p: Params) => groupMatchSql(sheet, g, k, p), order: within })), { match: () => `${columnSql(c)} is null`, order: within }];
  return async (i) => list[i] ?? null;
}

// People's teams by name, each a part, then the rows whose person has no team (G5).
async function teamParts(call: Call, sheet: Sheet, g: GroupBy, within: (p: Params) => string): Promise<Parts> {
  const teams = await call.tx.unsafe<{ team: string }[]>(`select distinct team from ${q(call.setup.schema)}.people where coalesce(team, '') <> '' order by team`);
  const keyed = (key: string): Part => ({ match: (p) => groupMatchSql(sheet, g, key, p, call.setup.schema), order: within });
  const list = [...teams.map((t) => keyed(t.team)), keyed("")];
  return async (i) => list[i] ?? null;
}

// The parts a sort reads: by a named value, one value at a time; from high to low, the rows with a value, then the
// rest; else one part in the sort's order (or the sheet's own).
function sortParts(call: Call, app: LoadedApp, sheet: Sheet, sort: Sort | undefined, group: GroupBy | null | undefined): Parts {
  const seq = () => "r.__seq";
  if (!sort) return one((p) => orderSql(call, app, sheet, undefined, p));
  const c = columnOf(sheet, sort.column);
  mustBeInDatabase(sheet, c, "sorted");
  if (group && group.column === c.id && !group.by) return one(seq);
  if (enumerable(c)) return valueParts(call, app, sheet, c, sort.dir, seq);
  if (sort.dir === "asc") return one((p) => orderSql(call, app, sheet, sort, p));
  const key = (p: Params) => sortKey(call, app, sheet, c, p);
  const list: Part[] = [
    { match: (p) => `${key(p)} is not null`, order: (p) => `${key(p)} desc nulls first, r.__seq` },
    { match: (p) => `${key(p)} is null`, order: seq },
  ];
  return async (i) => list[i] ?? null;
}

async function groupParts(call: Call, app: LoadedApp, sheet: Sheet, group: GroupBy | null | undefined, sort: Sort | undefined): Promise<Parts> {
  const none = (p: Params) => (void p, "");
  if (!group) return one(none);
  const c = columnOf(sheet, group.column);
  if (!groupable(sheet, group)) return one(none);
  if (group.by === "team") return teamParts(call, sheet, group, none);
  return group.by === "month" ? monthParts(call, app, sheet, c, monthByDate(sheet, sort) ? () => columnSql(c) : none) : valueParts(call, app, sheet, c, "asc", none);
}

// One page of the sheet's rows the person may see, from where the cursor is; next: where the next page starts, or
// null at the end.
export async function pageRows(call: Call, app: LoadedApp, sheet: Sheet, qy: PageQuery, at: Cursor, limit: number): Promise<{ rows: Row[]; next: Cursor | null }> {
  if (!at.big) {
    const rows = await listRows(call, app.key, sheet.id, { ...qy, limit: limit + 1, offset: at.off });
    return { rows: rows.slice(0, limit), next: rows.length > limit ? { ...at, off: at.off + limit } : null };
  }
  const groups = await groupParts(call, app, sheet, qy.group, qy.sort);
  const sorts = sortParts(call, app, sheet, qy.sort, qy.group);
  const table = tableOf(call.setup, app, sheet);
  const found: Record<string, unknown>[] = [];
  let { g, s, off } = at;
  let next: Cursor | null = null;
  for (let reads = 0; found.length < limit; reads++) {
    const gp = await groups(g);
    if (!gp) break;
    const sp = await sorts(s);
    if (!sp) {
      (g += 1), (s = 0), (off = 0);
      continue;
    }
    if (reads >= MAX_PARTS) {
      next = { big: true, g, s, off };
      break;
    }
    const p = new Params();
    const where = [await whereOf(call, app, sheet, { ...qy, sort: undefined }, p), gp.match(p), sp.match(p)].filter(Boolean).join(" and ");
    const prefix = gp.order(p);
    const order = `${prefix ? `${prefix}, ` : ""}${sp.order(p)}`;
    const want = limit - found.length;
    const got = await asThePerson(call, () => call.tx.unsafe(`select r.* from ${table} r where ${where} order by ${order} limit ${want + 1} offset ${off}`, p.list as never[]));
    if (got.length > want) {
      found.push(...got.slice(0, want));
      next = { big: true, g, s, off: off + want };
      break;
    }
    found.push(...got);
    (s += 1), (off = 0);
    if (found.length >= limit) next = { big: true, g, s, off: 0 };
  }
  return { rows: await finished(call, app, sheet, found.map((r) => rowOf(sheet, r))), next };
}

// The money a table adds up, as SQL over r.
const summed = (sheet: Sheet) => Object.fromEntries(summedColumns(sheet).map((c) => [c.id, `r.${q(c.id)}`]));
const moneyOf = (sheet: Sheet) => Object.fromEntries(sheet.columns.filter((c) => c.type === "money").map((c) => [c.id, `r.${q(c.id)}`]));

// How many of the sheet's rows match, and their money added up while the count is exact.
export async function countOf(call: Call, app: LoadedApp, sheet: Sheet, qy: PageQuery, sums = true): Promise<{ count: Count; sums: Record<string, number> | null }> {
  const p = new Params();
  const where = await whereOf(call, app, sheet, qy, p);
  return countRows(call, tableOf(call.setup, app, sheet), where, p, sums ? summed(sheet) : {});
}

export type GroupTotal = { count: Count; sums: Record<string, number> | null };

// Each group's count and money, in SQL: in one pass while the rows that match are few (big false), else each group
// asked for counted on its own, about when it is large.
export async function groupTotals(call: Call, app: LoadedApp, sheet: Sheet, qy: PageQuery, group: GroupBy, keys: string[], big: boolean): Promise<Map<string, GroupTotal>> {
  const out = new Map<string, GroupTotal>();
  const money = moneyOf(sheet);
  const table = tableOf(call.setup, app, sheet);
  if (!big) {
    const p = new Params();
    const where = await whereOf(call, app, sheet, qy, p);
    const ids = Object.keys(money);
    const sums = ids.map((id, i) => `, coalesce(sum(${money[id]}), 0)::numeric as s${i}`).join("");
    const rows = await asThePerson(call, () => call.tx.unsafe(`select coalesce(${groupKeySql(sheet, group, call.setup.schema)}, '') as k, count(*)::bigint as n${sums} from ${table} r where ${where} group by 1`, p.list as never[]));
    for (const r of rows) out.set(String(r.k), { count: { n: Number(r.n), about: false }, sums: Object.fromEntries(ids.map((id, i) => [id, Number(r[`s${i}`])])) });
    for (const k of keys) if (!out.has(k)) out.set(k, { count: { n: 0, about: false }, sums: {} });
    return out;
  }
  for (const k of new Set(keys)) {
    const p = new Params();
    const where = `${await whereOf(call, app, sheet, qy, p)} and ${groupMatchSql(sheet, group, k, p, call.setup.schema)}`;
    // A month holding more rows than are counted exactly, before anyone's access, is about (decided Dec 9): row
    // security would read each of them to count the person's.
    if (group.by === "month" && k) {
      const inside = new Params();
      const about = await aboutIfLarge(call, table, { sql: groupMatchSql(sheet, group, k, inside), p: inside }, where, p);
      if (about) {
        out.set(k, { count: about, sums: null });
        continue;
      }
    }
    out.set(k, await countRows(call, table, where, p, money));
  }
  return out;
}
