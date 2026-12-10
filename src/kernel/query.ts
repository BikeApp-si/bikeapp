// Filter, sort, search and group a sheet's rows in Postgres, over its real table under the alias "r", from Bike 1's
// server/kernel/query.ts. They run inside the person's access (accessSql), so they cover every matching row, not
// only the ones loaded, and the totals and the export agree with the table. Values are always parameters.
import { columnsUsed, isSumOf, usesToday, walk } from "../appfile/expr.ts";
import { datedOf, ledgerOf, type Column, type Permission, type Sheet } from "../appfile/file.ts";
import { workedOut } from "../expr/worked-out.ts";
import { q } from "../tables/ddl.ts";
import { tableName } from "../tables/compile.ts";
import { rolesOf } from "./access.ts";
import { asThePerson } from "./asking.ts";
import { linkTarget, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { sheetOf, tableOf, teamOf, type LoadedApp } from "./setup.ts";

export type Filter =
  | { column: string; op: "in"; values: string[] } // a step, choice, person or linked row
  | { column: string; op: "contains"; text: string } // text
  | { column: string; op: "between"; from?: number | string | null; to?: number | string | null }; // number, money, date
export type Sort = { column: string; dir: "asc" | "desc" };
export type GroupBy = { column: string; by?: "month" | "team" };

// The parameters of one statement, numbered as they are added.
export class Params {
  readonly list: unknown[] = [];
  add(v: unknown): string {
    this.list.push(v);
    return `$${this.list.length}`;
  }
}

const NUMERIC = new Set(["number", "money", "percent", "days"]);
const TEXT = new Set(["text", "long_text", "email", "phone", "url"]);
const PICKED = new Set(["step", "choice", "person", "link"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A computed column that isn't kept in the table (it uses today, or reads other rows) is worked out when read, so
// the database can't filter or sort by it.
const inDatabase = (sheet: Sheet, c: Column) => c.type !== "computed" || workedOut(sheet).get(c.id) === "stored";
const daily = (c: Column) => c.type === "computed" && !!c.expr && usesToday(c.expr);
const isNumeric = (c: Column) => NUMERIC.has(c.type) || (c.type === "computed" && c.result !== "date" && c.result !== "text");
const isDate = (c: Column) => c.type === "date" || c.type === "datetime" || (c.type === "computed" && c.result === "date");

function columnOf(sheet: Sheet, id: string): Column {
  const c = sheet.columns.find((col) => col.id === id);
  if (!c) throw new KernelError(`${sheet.name} has no such column.`);
  return c;
}

function mustBeInDatabase(sheet: Sheet, c: Column, what: "filtered" | "sorted") {
  if (inDatabase(sheet, c)) return;
  throw new KernelError(daily(c) ? `${c.name} changes every day, so rows can't be ${what} by it.` : `${c.name} is worked out from other rows, so rows can't be ${what} by it.`);
}

const col = (c: Column, alias = "r") => (c.type === "money_range" ? `${alias}.${q(`${c.id}__from`)}` : `${alias}.${q(c.id)}`);

// --- access ------------------------------------------------------------------------------------------------------

// Which rows of the sheet the person may see (or do perm to), as SQL over alias: the same rules as access.ts. Lines
// go with their document.
export async function accessSql(call: Call, app: LoadedApp, sheet: Sheet, p: Params, alias = "r", perm: Permission = "see"): Promise<string> {
  if (call.asRule) return "true";
  let roles = call.roles.get(app.id);
  if (!roles) call.roles.set(app.id, (roles = await rolesOf(call.tx, call.setup, app, call.ctx.person)));
  const lines = sheet.kind === "lines";
  const decider = lines ? sheetOf(app, sheet.parentSheet!) : sheet;
  const d = lines ? "d" : alias;
  const parts: string[] = [];
  const applies = roles.filter((role) => role.can.includes(perm) && (!role.sheets || role.sheets.includes(decider.id)));
  // A role over every row: no other role's people are asked for (a parameter left unused can't be typed).
  if (applies.some((role) => role.scope === "all")) parts.push("true");
  else for (const role of applies) {
    const sc = role.scopeColumns?.[decider.id];
    if (!sc) continue;
    const who = p.add(role.scope === "own" ? [call.ctx.person] : [...teamOf(call.setup, call.ctx.person)]);
    if (!sc.via) {
      parts.push(`${d}.${q(sc.column)} = any(${who}::uuid[])`);
      continue;
    }
    const via = decider.columns.find((c) => c.id === sc.via);
    const t = via && linkTarget(call, app, via);
    // Read past the person's own row security, as access.ts reads it (tables/security.ts).
    if (t) parts.push(`${q(call.setup.schema)}.fw_hop(${p.add(tableName(t.app.key, t.sheet.id))}::text, ${p.add(sc.column)}::text,${d}.${q(sc.via)}) = any(${who}::uuid[])`);
  }
  const pred = parts.length ? parts.join(" or ") : "false";
  if (!lines || pred === "false") return `(${pred})`;
  return `exists (select 1 from ${tableOf(call.setup, app, decider)} d where d.__id = ${alias}.__parent and (${pred}))`;
}

// --- filters, search and order -------------------------------------------------------------------------------------

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export function filterSql(sheet: Sheet, filters: Filter[], p: Params): string | null {
  if (!filters.length) return null;
  const parts = filters.map((f) => {
    const c = columnOf(sheet, f.column);
    mustBeInDatabase(sheet, c, "filtered");
    if (f.op === "in") {
      if (!PICKED.has(c.type)) throw new KernelError(`${c.name} isn't picked from a list.`);
      if (!f.values.length) return "false";
      // A person or a linked row is compared as itself, so its index is used; what isn't an id matches nothing.
      if (c.type === "person" || c.type === "link") {
        const ids = f.values.filter((v) => UUID.test(v));
        return ids.length ? `${col(c)} = any(${p.add(ids)}::uuid[])` : "false";
      }
      return `${col(c)} = any(${p.add(f.values)}::text[])`;
    }
    if (f.op === "contains") {
      if (!TEXT.has(c.type)) throw new KernelError(`${c.name} isn't text.`);
      return `${col(c)} ilike ${p.add(`%${escapeLike(f.text.trim())}%`)}`;
    }
    const num = isNumeric(c) || c.type === "money_range";
    if (!num && !isDate(c)) throw new KernelError(`${c.name} isn't a number or a date.`);
    // Compared as the column's own type, so its index is used: whole cents and days as whole numbers (a bound between
    // two of them moved in to the next, which matches the same rows).
    const whole = c.type === "money" || c.type === "money_range" || c.type === "days" || (c.type === "computed" && (c.result === "money" || c.result === "days"));
    const bound = (v: number | string, round: (x: number) => number) => {
      if (!num) return `${p.add(v)}::date`;
      const n = Number(v);
      return whole && Number.isFinite(n) ? `${p.add(round(n))}::bigint` : `${p.add(v)}::numeric`;
    };
    const ends = [
      f.from !== undefined && f.from !== null ? `${col(c)} >= ${bound(f.from, Math.ceil)}` : null,
      f.to !== undefined && f.to !== null ? `${col(c)} <= ${bound(f.to, Math.floor)}` : null,
    ].filter((x): x is string => !!x);
    return ends.length ? ends.join(" and ") : "true";
  });
  return `(${parts.join(" and ")})`;
}

// The column a linked sheet's rows are called by, when it is kept in its table.
function titleColumnOf(call: Call, app: LoadedApp, c: Column): { table: string; column: string } | null {
  const t = linkTarget(call, app, c);
  const title = t?.sheet.columns.find((x) => x.id === t.sheet.titleColumn);
  if (!t || !title || !TEXT.has(title.type)) return null;
  return { table: tableOf(call.setup, t.app, t.sheet), column: q(title.id) };
}

// Search within a sheet: a row matches when any of its text columns contains the words, or the name of its person,
// choice, step or linked row does. Case-insensitive, % and _ taken as themselves. Each part can be read from an index
// (a text column's trigram index; the people and linked rows whose names match, then this sheet's index on the
// column), so a search over millions of rows reads only the ones that match (G4).
export async function searchSql(call: Call, app: LoadedApp, sheet: Sheet, text: string, p: Params): Promise<string | null> {
  const s = text.trim();
  if (!s) return null;
  let at: string | null = null;
  const like = () => (at ??= p.add(`%${escapeLike(s)}%`));
  const low = s.toLowerCase();
  const parts: string[] = [];
  // The people and linked rows whose names match are found first and given as a list, so Postgres knows how few
  // there are and reads this sheet's rows for them from its index.
  const people = [...call.setup.people].filter(([, x]) => x.name.toLowerCase().includes(low)).map(([id]) => id);
  const texts = sheet.columns.filter((c) => TEXT.has(c.type));
  const found = await textMatches(call, app, sheet, texts, s);
  if (found) {
    if (found.length) parts.push(`r.__id = any(${p.add(found)}::uuid[])`);
  } else for (const c of texts) parts.push(`${col(c)} ilike ${like()}`);
  for (const c of sheet.columns) {
    if (c.type === "person") {
      if (people.length) parts.push(`${col(c)} = any(${p.add(people)}::uuid[])`);
    } else if (c.type === "choice" || c.type === "step") {
      const ids = (c.type === "step" ? (sheet.steps ?? []) : (c.options ?? [])).filter((o) => o.name.toLowerCase().includes(low)).map((o) => o.id);
      if (ids.length) parts.push(`${col(c)} = any(${p.add(ids)}::text[])`);
    } else if (c.type === "link") {
      const t = titleColumnOf(call, app, c);
      if (!t) continue;
      const found = await asThePerson(call, () => call.tx.unsafe<{ id: string }[]>(`select l.__id::text as id from ${t.table} l where l.${t.column} ilike $1 limit 10001`, [`%${escapeLike(s)}%`]));
      if (found.length > 10_000) parts.push(`${col(c)} = any((select coalesce(array_agg(l.__id), '{}') from ${t.table} l where l.${t.column} ilike ${like()})::uuid[])`);
      else if (found.length) parts.push(`${col(c)} = any(${p.add(found.map((x) => x.id))}::uuid[])`);
    }
  }
  return parts.length ? `(${parts.join(" or ")})` : "false";
}

// The rows whose text columns contain the words, by id, read from the trigram indexes past row security
// (tables/security.ts fw_search); null when they are many, and the words are read in each row instead, which is quick
// then (a page of matches is found early).
const FEW = 10_000;
export async function textMatches(call: Call, app: LoadedApp, sheet: Sheet, columns: Column[], text: string): Promise<string[] | null> {
  if (!columns.length) return [];
  const pattern = `%${escapeLike(text.trim())}%`;
  // On a big table, a sample of its pages says first whether the words are common, so a common word isn't looked up
  // row by row in the index.
  const table = `${q(call.setup.schema)}.${q(tableName(app.key, sheet.id))}`;
  const [t] = await call.tx.unsafe<{ n: number }[]>(`select reltuples::float8 as n from pg_class where oid = $1::regclass`, [table]);
  const rows = Number(t?.n ?? 0);
  if (rows > 100_000) {
    const pct = Math.max(0.001, (100 * 20_000) / rows);
    const [s] = await call.tx.unsafe<{ n: number }[]>(`select count(*)::int as n from ${table} tablesample system (${pct.toFixed(4)}) repeatable (7) where ${columns.map((c) => `${q(c.id)} ilike $1`).join(" or ")}`, [pattern]);
    if ((Number(s?.n ?? 0) * 100) / pct > FEW) return null;
  }
  const [r] = await call.tx.unsafe<{ ids: string[] }[]>(`select ${q(call.setup.schema)}.fw_search($1::text, $2::text[], $3::text, $4::int)::text[] as ids`, [tableName(app.key, sheet.id), columns.map((c) => c.id), pattern, FEW + 1]);
  const ids = r?.ids ?? [];
  return ids.length > FEW ? null : ids;
}

// What a column sorts by: numbers as numbers, steps and choices in their order, people and links by name.
function sortKey(call: Call, app: LoadedApp, sheet: Sheet, c: Column, p: Params): string {
  if (c.type === "step" || c.type === "choice") {
    const ids = (c.type === "step" ? (sheet.steps ?? []) : (c.options ?? [])).map((o) => o.id);
    return ids.length ? `array_position(${p.add(ids)}::text[], ${col(c)})` : col(c);
  }
  if (c.type === "person") return `(select pp.name from ${q(call.setup.schema)}.people pp where pp.id = ${col(c)})`;
  if (c.type === "link") {
    const t = titleColumnOf(call, app, c);
    return t ? `(select lower(l.${t.column}) from ${t.table} l where l.__id = ${col(c)})` : col(c);
  }
  if (TEXT.has(c.type) || (c.type === "computed" && c.result === "text")) return `lower(${col(c)})`;
  return col(c);
}

// A dated sheet's own order, when it names none: by its key, then the newest first.
function datedOrder(sheet: Sheet): Sheet["sort"] {
  const d = datedOf(sheet);
  if (!d) return undefined;
  const newest = { column: d.from, dir: "desc" as const };
  return d.key ? { column: d.key, dir: "asc", then: newest } : newest;
}

// With no sort of the person's or the sheet's own, a month's rows come by their date, then as written: a big table
// reads them straight from the date's index, where the order they were written in would read every row of the month
// to check whose each is (G5 on next, for speed).
export const monthByDate = (sheet: Sheet, sort: Sort | null | undefined) => !sort && !(sheet.sort ?? datedOrder(sheet));

// The order rows come in: the sort asked for, else the sheet's own, else the order they were written. Empty values
// last; ties keep the order they were written in.
export function orderSql(call: Call, app: LoadedApp, sheet: Sheet, sort: Sort | undefined, p: Params): string {
  const own = sheet.sort ?? datedOrder(sheet);
  const s = sort ?? own;
  if (!s) return "r.__seq";
  const key = (by: Sort) => {
    const c = columnOf(sheet, by.column);
    mustBeInDatabase(sheet, c, "sorted");
    return `${sortKey(call, app, sheet, c, p)} ${by.dir === "desc" ? "desc" : "asc"} nulls last`;
  };
  const then = !sort && own?.then ? `, ${key(own.then)}` : "";
  return `${key(s)}${then}, r.__seq`;
}

// --- totals and groups ---------------------------------------------------------------------------------------------

// A tree's column that adds up its own sheet through the row each sits under.
export const includesRowsUnder = (sheet: Sheet, c: Column) =>
  sheet.kind === "tree" && c.type === "computed" && !!c.expr && [...walk(c.expr)].some((n) => isSumOf(n) && n.sumOf.sheet === sheet.id && n.sumOf.by === sheet.tree?.parent);

// The money columns whose total shows under the table, and a ledger's amount; never a dated sheet's values (each
// applies in its own time), a tree's totals that include the rows under it, or a ledger's running balance.
export function summedColumns(sheet: Sheet): Column[] {
  if (datedOf(sheet)) return [];
  return sheet.columns.filter(
    (c) =>
      !c.hintFor &&
      inDatabase(sheet, c) &&
      (c.type === "money" || (c.type === "computed" && c.result === "money") || c.id === ledgerOf(sheet)?.amount) &&
      !includesRowsUnder(sheet, c) &&
      c.id !== ledgerOf(sheet)?.balance,
  );
}

// The line columns a document's record panel totals under its lines: the ones the document itself adds up (its
// Total's sumOf, an order's line Amount); when it adds none up, its lines' money columns, leaving out any that only
// feed another money column on the line (a Rate, which times a Quantity makes the Amount), since a sum of rates means
// nothing.
export function lineTotals(parent: Sheet, lines: Sheet): Column[] {
  const added = new Set(
    parent.columns.flatMap((c) => (c.type === "computed" && c.expr ? [...walk(c.expr)] : [])).flatMap((n) => (isSumOf(n) && !n.sumOf.capability && !n.sumOf.by && n.sumOf.sheet === lines.id ? [n.sumOf.column] : [])),
  );
  const summed = summedColumns(lines);
  const own = summed.filter((c) => added.has(c.id));
  if (own.length) return own;
  const feeds = new Set(summed.filter((c) => c.type === "computed" && c.expr).flatMap((c) => columnsUsed(c.expr!)));
  return summed.filter((c) => !feeds.has(c.id));
}

// Grouping a sheet's rows: by a step, choice, person or linked row, by the month of a date, or by the team of a
// person (People's Team, read in SQL beside the row; G5).
export function groupable(sheet: Sheet, g: GroupBy): boolean {
  const c = sheet.columns.find((x) => x.id === g.column);
  if (!c || c.hintFor) return false;
  if (g.by === "month") return c.type === "date" || c.type === "datetime";
  if (g.by === "team") return c.type === "person";
  return PICKED.has(c.type);
}

// A person column's team, as SQL over r: null when the person has none (or there is no person).
export const teamSql = (schema: string, c: Column) => `(select nullif(t.team, '') from ${q(schema)}.people t where t.id = ${col(c)})`;

// schema: the company's, for grouping by team.
export function groupKeySql(sheet: Sheet, g: GroupBy, schema = ""): string {
  const c = columnOf(sheet, g.column);
  if (!groupable(sheet, g)) throw new KernelError(`Rows can't be grouped by ${c.name}.`);
  if (g.by === "team") return teamSql(schema, c);
  return g.by === "month" ? `to_char(${col(c)}, 'YYYY-MM')` : `${col(c)}::text`;
}

// The order groups come in, as SQL over r: steps and choices as set (values no longer offered after them), people and
// linked rows by name, months in time, teams by name; rows without a value last.
export function groupOrderSql(call: Call, app: LoadedApp, sheet: Sheet, g: GroupBy, p: Params, sort?: Sort | null): string {
  const c = columnOf(sheet, g.column);
  if (!groupable(sheet, g)) throw new KernelError(`Rows can't be grouped by ${c.name}.`);
  if (g.by === "month") return `to_char(${col(c)}, 'YYYY-MM') asc nulls last${monthByDate(sheet, sort) ? `, ${col(c)}` : ""}`;
  if (g.by === "team") return `${teamSql(call.setup.schema, c)} asc nulls last`;
  const first = `(${col(c)} is null)`;
  if (c.type === "step" || c.type === "choice") return `${first}, array_position(${p.add(orderOf(sheet, c))}::text[], ${col(c)}) nulls last, ${col(c)}`;
  return `${first}, ${sortKey(call, app, sheet, c, p)} nulls last, ${col(c)}`;
}

// The rows of one group, by its key ("" for those without a value), as SQL over r.
export function groupMatchSql(sheet: Sheet, g: GroupBy, key: string, p: Params, schema = ""): string {
  const c = columnOf(sheet, g.column);
  if (g.by === "team") return key ? `${teamSql(schema, c)} = ${p.add(key)}::text` : `${teamSql(schema, c)} is null`;
  if (!key) return `${col(c)} is null`;
  if (g.by === "month") {
    const from = p.add(`${key}-01`);
    return c.type === "datetime"
      ? `${col(c)} >= ${from}::date::timestamptz and ${col(c)} < (${from}::date + interval '1 month')::timestamptz`
      : `${col(c)} >= ${from}::date and ${col(c)} < (${from}::date + interval '1 month')::date`;
  }
  if (c.type === "person" || c.type === "link") return UUID.test(key) ? `${col(c)} = ${p.add(key)}::uuid` : "false";
  return `${col(c)} = ${p.add(key)}::text`;
}

// The key a row is grouped under: its value, its month, or its person's team (teams: each person's); "" when it has
// none.
export function groupKeyOf(g: GroupBy, value: unknown, teams?: Map<string, string>): string {
  if (value === null || value === undefined || value === "") return "";
  if (g.by === "team") return teams?.get(String(value)) ?? "";
  return g.by === "month" ? String(value).slice(0, 7) : String(value);
}

// A step's or choice's values in their set order.
export const orderOf = (sheet: Sheet, c: Column) => (c.type === "step" ? (sheet.steps ?? []) : (c.options ?? [])).map((o) => o.id);

// Columns whose values are few and named (steps, choices, people, linked rows): a big table is sorted and grouped by
// them one value at a time (pages.ts).
export const enumerable = (c: Column) => PICKED.has(c.type);
export { col as columnSql, sortKey, columnOf, mustBeInDatabase };
