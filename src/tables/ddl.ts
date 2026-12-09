// SQL for compiled tables: everything to create a company's tables from nothing, and the change from one version of
// its apps to the next. A new app version only ever adds: new tables, new columns, wider lists of allowed values.
// Nothing is dropped (a question taken out keeps its column and values, read only, so nothing is lost), and a change
// that would move data (a new type, a link to somewhere else) is refused with a plain reason until the preview that
// shows every row first is built (F11).
import { PEOPLE, type ColumnSpec, type IndexSpec, type TableSpec } from "./compile.ts";

export class ChangeRefused extends Error {}

export const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const t = (schema: string, table: string) => `${q(schema)}.${q(table)}`;
const checkName = (table: string, column: string) => `${table}_${column}_allowed`.slice(0, 63);
const fkName = (table: string, column: string) => `${table}_${column}_fk`.slice(0, 63);
const onSql = (on: string) => (/^[a-z0-9_]+$/.test(on) ? q(on) : on);

function columnSql(c: ColumnSpec): string {
  return [q(c.name), c.sql, c.primaryKey ? "primary key" : "", c.notNull ? "not null" : "", c.default ? `default ${c.default}` : ""].filter(Boolean).join(" ");
}

const allowedSql = (schema: string, table: string, c: ColumnSpec, values: string[]) =>
  `alter table ${t(schema, table)} add constraint ${q(checkName(table, c.name))} check (${q(c.name)} in (${values.map(lit).join(", ")}))`;
const fkSql = (schema: string, table: string, c: ColumnSpec) =>
  `alter table ${t(schema, table)} add constraint ${q(fkName(table, c.name))} foreign key (${q(c.name)}) references ${t(schema, c.references!.table)} (${q(c.references!.table === PEOPLE ? "id" : "__id")}) on delete ${c.references!.onDelete}`;
const indexSql = (schema: string, table: string, i: IndexSpec) =>
  i.search
    ? `create index if not exists ${q(i.name)} on ${t(schema, table)} using gin (${i.on})`
    : `create ${i.unique ? "unique " : ""}index if not exists ${q(i.name)} on ${t(schema, table)} (${onSql(i.on)})${i.unique ? ` where ${onSql(i.on).match(/"[^"]+"/)?.[0] ?? q(i.on)} is not null` : ""}`;
const appendOnlySql = (schema: string, table: string) =>
  `create trigger ${q(`${table}_only_added`.slice(0, 63))} before update or delete on ${t(schema, table)} for each row execute function ${q(schema)}.only_added()`;

// The company's own schema: its people (whom person columns name) and the guard for ledgers.
export function companySql(schema: string): string[] {
  return [
    `create schema if not exists ${q(schema)}`,
    `create table if not exists ${t(schema, PEOPLE)} (id uuid primary key default gen_random_uuid(), name text not null, email text not null)`,
    `create or replace function ${q(schema)}.only_added() returns trigger language plpgsql as $$ begin raise exception 'Entries are only added; a wrong one is reversed.'; end $$`,
  ];
}

// Everything to create these tables from nothing: the tables first, then the links between them, so their order
// doesn't matter.
export function createSql(schema: string, tables: TableSpec[]): string[] {
  const out: string[] = [];
  for (const tb of tables) out.push(`create table ${t(schema, tb.name)} (${tb.columns.map(columnSql).join(", ")})`);
  for (const tb of tables) {
    for (const c of tb.columns) if (c.allowed?.length) out.push(allowedSql(schema, tb.name, c, c.allowed));
    for (const c of tb.columns) if (c.references) out.push(fkSql(schema, tb.name, c));
    for (const i of tb.indexes) out.push(indexSql(schema, tb.name, i));
    if (tb.appendOnly) out.push(appendOnlySql(schema, tb.name));
  }
  return out;
}

// sql: what to run. kept: the columns and tables the new version no longer has, kept with their values, read only.
// applied: the tables as the database now holds them (kept ones included, every value ever allowed still allowed),
// which the next change starts from.
export type Change = { sql: string[]; kept: string[]; applied: TableSpec[] };

// From one version of a company's apps to the next.
export function changeSql(schema: string, before: TableSpec[], next: TableSpec[]): Change {
  const after: TableSpec[] = structuredClone(next);
  const old = new Map(before.map((tb) => [tb.name, tb]));
  const added = after.filter((tb) => !old.has(tb.name));
  const sql = [...added.map((tb) => `create table ${t(schema, tb.name)} (${tb.columns.map(columnSql).join(", ")})`)];
  const later: string[] = [];
  const kept: string[] = [];
  for (const tb of added) {
    for (const c of tb.columns) if (c.allowed?.length) later.push(allowedSql(schema, tb.name, c, c.allowed));
    for (const c of tb.columns) if (c.references) later.push(fkSql(schema, tb.name, c));
    for (const i of tb.indexes) later.push(indexSql(schema, tb.name, i));
    if (tb.appendOnly) later.push(appendOnlySql(schema, tb.name));
  }
  for (const tb of after) {
    const was = old.get(tb.name);
    if (!was) continue;
    if (was.kind !== tb.kind) throw new ChangeRefused(`${tb.sheet} would change from a ${was.kind} to a ${tb.kind}, which moves its rows; that waits for the preview.`);
    const cols = new Map(was.columns.map((c) => [c.name, c]));
    for (const c of tb.columns) {
      const prev = cols.get(c.name);
      if (!prev) {
        sql.push(`alter table ${t(schema, tb.name)} add column ${columnSql({ ...c, notNull: false })}`);
        if (c.allowed?.length) later.push(allowedSql(schema, tb.name, c, c.allowed));
        if (c.references) later.push(fkSql(schema, tb.name, c));
        continue;
      }
      if (prev.sql !== c.sql) throw new ChangeRefused(`${c.from ?? c.name} in ${tb.sheet} would change from ${prev.sql} to ${c.sql}, which moves its values; that waits for the preview.`);
      if ((prev.references?.table ?? null) !== (c.references?.table ?? null)) throw new ChangeRefused(`${c.name} in ${tb.sheet} would link somewhere else, which moves its values; that waits for the preview.`);
      // A choice or step taken out stays allowed, so the rows that hold it stay as they are; the kernel stops offering it.
      const widened = [...new Set([...(prev.allowed ?? []), ...(c.allowed ?? [])])];
      if (c.allowed) c.allowed = widened;
      if (c.allowed && widened.length !== (prev.allowed ?? []).length) {
        if (prev.allowed?.length) later.push(`alter table ${t(schema, tb.name)} drop constraint ${q(checkName(tb.name, c.name))}`);
        later.push(allowedSql(schema, tb.name, c, widened));
      }
    }
    for (const c of was.columns) if (!tb.columns.some((x) => x.name === c.name)) kept.push(`${tb.name}.${c.name}`);
    const idx = new Set(was.indexes.map((i) => i.name));
    for (const i of tb.indexes) if (!idx.has(i.name)) later.push(indexSql(schema, tb.name, i));
  }
  for (const tb of before) if (!after.some((x) => x.name === tb.name)) kept.push(tb.name);
  const applied = [
    ...after.map((tb) => ({ ...tb, columns: [...tb.columns, ...(old.get(tb.name)?.columns.filter((c) => !tb.columns.some((x) => x.name === c.name)) ?? [])] })),
    ...before.filter((tb) => !after.some((x) => x.name === tb.name)),
  ];
  return { sql: [...sql, ...later], kept, applied };
}
