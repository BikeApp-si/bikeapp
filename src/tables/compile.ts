// An app file compiles to real Postgres tables: one table per sheet, a typed column per question, real links between
// rows, the checks the database can keep, and indexes for what is looked up. Pure: it returns what to create, and
// ddl.ts turns that into SQL. Column names are the app file's column ids, so renaming a question changes nothing in
// the database. The kernel's own columns start with "__", which no app column id does (checked here).
import { createHash } from "node:crypto";
import type { CapabilityFile, Column, Sheet } from "../appfile/file.ts";
import { stored } from "../expr/worked-out.ts";

export type App = { key: string; id: string; file: CapabilityFile };
export type Fk = { table: string; onDelete: "cascade" | "set null" | "no action" };
export type ColumnSpec = { name: string; sql: string; notNull?: boolean; default?: string; primaryKey?: boolean; references?: Fk; allowed?: string[]; from?: string };
// on: a column name, or an expression (already quoted) for the unique checks.
export type IndexSpec = { name: string; on: string; unique?: boolean };
export type TableSpec = { name: string; app: string; sheet: string; kind: Sheet["kind"]; columns: ColumnSpec[]; indexes: IndexSpec[]; appendOnly: boolean };

export class CompileError extends Error {}

export const PEOPLE = "people";
const MAX_NAME = 63;

// A table's name: the app's key and the sheet's id; shortened with a hash when Postgres's 63 characters run out.
export function tableName(appKey: string, sheetId: string): string {
  const full = `${appKey}__${sheetId}`;
  if (full.length <= MAX_NAME) return full;
  return `${full.slice(0, MAX_NAME - 9)}_${createHash("sha256").update(full).digest("hex").slice(0, 8)}`;
}

const indexName = (table: string, what: string) => tableName(table, what).replace(/__/, "_") + "_ix";

// What a stored value is in Postgres. Money is whole cents; a money range is two columns.
const SQL: Partial<Record<Column["type"], string>> = {
  text: "text",
  long_text: "text",
  email: "text",
  phone: "text",
  url: "text",
  number: "numeric",
  percent: "numeric",
  money: "bigint",
  days: "integer",
  date: "date",
  datetime: "timestamptz",
  person: "uuid",
  file: "jsonb",
  choice: "text",
  step: "text",
  link: "uuid",
};
const RESULT_SQL: Record<NonNullable<Column["result"]>, string> = { number: "numeric", money: "bigint", percent: "numeric", days: "integer", date: "date", text: "text" };

// A computed column is kept in its table when the kernel can work it out from this row and the rows that point at it
// (totals and ledger balances included). One that reads another row's value or today's date, or a column that does,
// is worked out when read, so it has no column.
export const isStored = (sheet: Sheet, c: Column) => c.type === "computed" && !!c.expr && stored(sheet, c);

// The app a link points at: this one when the link names none; another by its id (Bike 1's uuid, or "@app:key" in a
// gallery set).
export type Resolve = (ref: string) => string | null;

function linkTarget(app: App, column: Column, resolve: Resolve): { table: string; sameApp: boolean } {
  const link = column.link!;
  const key = link.capability === undefined || link.capability === app.id ? app.key : resolve(link.capability);
  if (!key) throw new CompileError(`${app.file.name}: ${column.name} links to an app that isn't there.`);
  return { table: tableName(key, link.sheet), sameApp: key === app.key };
}

function columnsOf(app: App, sheet: Sheet, resolve: Resolve): ColumnSpec[] {
  const out: ColumnSpec[] = [];
  for (const c of sheet.columns) {
    if (c.id.startsWith("__")) throw new CompileError(`${app.file.name}: a question's id can't start with "__" (${c.id}).`);
    if (c.type === "computed") {
      if (!isStored(sheet, c)) continue;
      out.push({ name: c.id, sql: RESULT_SQL[c.result ?? "number"] });
    } else if (c.type === "money_range") {
      out.push({ name: `${c.id}__from`, sql: "bigint", from: c.id }, { name: `${c.id}__to`, sql: "bigint", from: c.id });
    } else if (c.type === "link") {
      const t = linkTarget(app, c, resolve);
      // A pick from a list is emptied when the row it points at goes; a link within the app goes with it (G1).
      out.push({ name: c.id, sql: "uuid", references: { table: t.table, onDelete: c.link!.pick || !t.sameApp ? "set null" : "cascade" } });
    } else if (c.type === "person") {
      out.push({ name: c.id, sql: "uuid", references: { table: PEOPLE, onDelete: "no action" } });
    } else if (c.type === "choice") {
      out.push({ name: c.id, sql: "text", allowed: (c.options ?? []).map((o) => o.id) });
    } else if (c.type === "step") {
      out.push({ name: c.id, sql: "text", ...(sheet.steps?.length ? { allowed: sheet.steps.map((s) => s.id) } : {}) });
    } else {
      out.push({ name: c.id, sql: SQL[c.type]! });
    }
  }
  return out;
}

export function compileApp(app: App, resolve: Resolve): TableSpec[] {
  return app.file.sheets.map((sheet) => {
    const name = tableName(app.key, sheet.id);
    const own: ColumnSpec[] = [
      { name: "__id", sql: "uuid", primaryKey: true, default: "gen_random_uuid()" },
      { name: "__seq", sql: "bigint generated always as identity", notNull: true },
      { name: "__version", sql: "integer", notNull: true },
      { name: "__created_at", sql: "timestamptz", notNull: true, default: "now()" },
      { name: "__created_by", sql: "uuid", references: { table: PEOPLE, onDelete: "no action" } },
      { name: "__updated_at", sql: "timestamptz" },
    ];
    if (sheet.kind === "lines") {
      if (!sheet.parentSheet) throw new CompileError(`${app.file.name}: ${sheet.name} has lines but no document.`);
      own.push({ name: "__parent", sql: "uuid", notNull: true, references: { table: tableName(app.key, sheet.parentSheet), onDelete: "cascade" } });
    }
    const columns = [...own, ...columnsOf(app, sheet, resolve)];
    const indexes: IndexSpec[] = [];
    for (const c of columns) {
      if (c.references && c.name !== "__created_by") indexes.push({ name: indexName(name, c.name), on: c.name });
      else if (c.allowed && sheet.columns.find((x) => x.id === c.name)?.type === "step") indexes.push({ name: indexName(name, c.name), on: c.name });
    }
    // No two rows share this value, case and the spaces around it aside (N1, as Bike 1 compares: lower(btrim(...))).
    for (const c of sheet.columns.filter((x) => x.unique)) indexes.push({ name: indexName(name, `${c.id}_unique`), on: `lower(btrim("${c.id}"))`, unique: true });
    return { name, app: app.key, sheet: sheet.id, kind: sheet.kind, columns, indexes, appendOnly: sheet.kind === "ledger" };
  });
}

// Every app of a company at once, so links between apps resolve.
export function compileCompany(apps: App[]): TableSpec[] {
  const byId = new Map(apps.map((a) => [a.id, a.key]));
  const resolve: Resolve = (ref) => byId.get(ref) ?? (ref.startsWith("@app:") && apps.some((a) => a.key === ref.slice(5)) ? ref.slice(5) : null);
  return apps.flatMap((a) => compileApp(a, resolve));
}
