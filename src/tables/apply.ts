// Puts a company's apps into its own Postgres schema, in one transaction: from nothing the first time, then each new
// version as a change from the tables the database holds (kept in the schema's __tables). All or nothing.
import type postgres from "postgres";
import { compileCompany, type App, type TableSpec } from "./compile.ts";
import { changeSql, companySql, createSql, q } from "./ddl.ts";
import { guardSql, lockSql, sheetPolicySql } from "./security.ts";
import { building } from "../tenancy.ts";

export const schemaFor = (company: string) => {
  if (!/^[a-z0-9-]{1,40}$/.test(company)) throw new Error("A company's address is lowercase letters, digits and -.");
  return `co_${company.replace(/-/g, "_")}`;
};

export async function applyApps(sql: postgres.Sql, company: string, apps: App[]): Promise<{ kept: string[]; statements: number }> {
  return building(sql).begin((tx) => applyAppsIn(tx, company, apps));
}

// The same, inside a transaction the caller holds (installing an app writes its version in the same one).
export async function applyAppsIn(tx: postgres.TransactionSql, company: string, apps: App[]): Promise<{ kept: string[]; statements: number }> {
  const schema = schemaFor(company);
  const next = withSearch(compileCompany(apps), await trigramSchema(tx));
  {
    for (const s of [...companySql(schema), ...guardSql(schema)]) await tx.unsafe(s);
    await tx.unsafe(`create table if not exists ${q(schema)}.__tables (name text primary key, spec jsonb not null)`);
    const rows = await tx.unsafe<{ spec: TableSpec }[]>(`select spec from ${q(schema)}.__tables`);
    const before = rows.map((r) => r.spec);
    const change = before.length ? changeSql(schema, before, next) : { sql: createSql(schema, next), kept: [], applied: next };
    for (const s of change.sql) await tx.unsafe(s);
    await tx.unsafe(`delete from ${q(schema)}.__tables`);
    for (const tb of change.applied) await tx.unsafe(`insert into ${q(schema)}.__tables (name, spec) values ($1, $2)`, [tb.name, tx.json(tb as never)]);
    // Row security on the new tables, and each sheet's policies made again from its roles as they are now.
    await tx.unsafe([lockSql(schema), ...sheetPolicySql(schema, apps)].join(";\n")).simple();
    return { kept: change.kept, statements: change.sql.length };
  }
}

// Search indexes need Postgres's pg_trgm, which a database owner may add without being a superuser (it is trusted
// since Postgres 13). Added here when it can be; where it can't, tables are made without search indexes, and they
// are added the next time the apps change once it is there. The schema it lives in, or null.
async function trigramSchema(tx: postgres.TransactionSql): Promise<string | null> {
  await tx.unsafe(`do $fw$ begin create extension if not exists pg_trgm; exception when others then null; end $fw$`);
  const [x] = await tx.unsafe<{ schema: string }[]>(`select n.nspname as schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm'`);
  return x?.schema ?? null;
}

function withSearch(tables: TableSpec[], trgm: string | null): TableSpec[] {
  return tables.map((tb) => ({
    ...tb,
    indexes: tb.indexes.filter((i) => !i.search || trgm).map((i) => (i.search ? { ...i, on: i.on.replace(/gin_trgm_ops$/, `${q(trgm!)}.gin_trgm_ops`) } : i)),
  }));
}
