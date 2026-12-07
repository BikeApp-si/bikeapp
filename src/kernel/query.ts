// Filter, sort, search and group a sheet's rows in Postgres, over its real table under the alias "r", from Bike 1's
// server/kernel/query.ts. They run inside the person's access (accessSql), so they cover every matching row, not
// only the ones loaded, and the totals and the export agree with the table. Values are always parameters.
import { isSumOf, usesToday, walk } from "../appfile/expr.ts";
import { datedOf, ledgerOf, type Column, type Permission, type Sheet } from "../appfile/file.ts";
import { workedOut } from "../expr/worked-out.ts";
import { q } from "../tables/ddl.ts";
import { tableName } from "../tables/compile.ts";
import { rolesOf } from "./access.ts";
import { linkTarget, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { sheetOf, tableOf, teamOf, type LoadedApp } from "./setup.ts";

export type Filter =
  | { column: string; op: "in"; values: string[] } // a step, choice, person or linked row
  | { column: string; op: "contains"; text: string } // text
  | { column: string; op: "between"; from?: number | string | null; to?: number | string | null }; // number, money, date
export type Sort = { column: string; dir: "asc" | "desc" };
export type GroupBy = { column: string; by?: "month" };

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
  for (const role of roles) {
    if (!role.can.includes(perm) || (role.sheets && !role.sheets.includes(decider.id))) continue;
    if (role.scope === "all") {
      parts.length = 0;
      parts.push("true");
      break;
    }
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
      return `${col(c)}::text = any(${p.add(f.values)}::text[])`;
    }
    if (f.op === "contains") {
      if (!TEXT.has(c.type)) throw new KernelError(`${c.name} isn't text.`);
      return `${col(c)} ilike ${p.add(`%${escapeLike(f.text.trim())}%`)}`;
    }
    const num = isNumeric(c) || c.type === "money_range";
    if (!num && !isDate(c)) throw new KernelError(`${c.name} isn't a number or a date.`);
    const cast = num ? "::numeric" : "::date";
    const ends = [
      f.from !== undefined && f.from !== null ? `${col(c)} >= ${p.add(f.from)}${cast}` : null,
      f.to !== undefined && f.to !== null ? `${col(c)} <= ${p.add(f.to)}${cast}` : null,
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
// choice, step or linked row does. Case-insensitive, % and _ taken as themselves.
export function searchSql(call: Call, app: LoadedApp, sheet: Sheet, text: string, p: Params): string | null {
  const s = text.trim();
  if (!s) return null;
  const like = p.add(`%${escapeLike(s)}%`);
  const low = s.toLowerCase();
  const people = `${q(call.setup.schema)}.people`;
  const parts: string[] = [];
  for (const c of sheet.columns) {
    if (TEXT.has(c.type)) parts.push(`${col(c)} ilike ${like}`);
    else if (c.type === "person") parts.push(`exists (select 1 from ${people} pp where pp.id = ${col(c)} and pp.name ilike ${like})`);
    else if (c.type === "choice" || c.type === "step") {
      const ids = (c.type === "step" ? (sheet.steps ?? []) : (c.options ?? [])).filter((o) => o.name.toLowerCase().includes(low)).map((o) => o.id);
      if (ids.length) parts.push(`${col(c)} = any(${p.add(ids)}::text[])`);
    } else if (c.type === "link") {
      const t = titleColumnOf(call, app, c);
      if (t) parts.push(`exists (select 1 from ${t.table} l where l.__id = ${col(c)} and l.${t.column} ilike ${like})`);
    }
  }
  return parts.length ? `(${parts.join(" or ")})` : "false";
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

// Grouping a sheet's rows: by a step, choice, person or linked row, or by the month of a date. (By a person's team
// comes with People, F12.)
export function groupable(sheet: Sheet, g: GroupBy): boolean {
  const c = sheet.columns.find((x) => x.id === g.column);
  if (!c || c.hintFor) return false;
  if (g.by === "month") return c.type === "date" || c.type === "datetime";
  return PICKED.has(c.type);
}

export function groupKeySql(sheet: Sheet, g: GroupBy): string {
  const c = columnOf(sheet, g.column);
  if (!groupable(sheet, g)) throw new KernelError(`Rows can't be grouped by ${c.name}.`);
  return g.by === "month" ? `to_char(${col(c)}, 'YYYY-MM')` : `${col(c)}::text`;
}
