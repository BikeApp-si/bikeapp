// What one kernel call works from: the company's apps as they are now (each compiled to its tables), its people and
// who manages whom, and today's date. Loaded once per call, inside its transaction.
import type postgres from "postgres";
import type { CapabilityFile, Column, Sheet } from "../appfile/file.ts";
import { schemaFor } from "../tables/apply.ts";
import { compileCompany, isStored, tableName, type TableSpec } from "../tables/compile.ts";
import { q } from "../tables/ddl.ts";
import type { CompanyRule } from "../appfile/company.ts";
import { KernelError } from "./company.ts";
import { companyRuleSet, ruleSet, type RuleEntry } from "./rule-set.ts";
import { asking } from "./asking.ts";

export type LoadedApp = { id: string; key: string; version: number; file: CapabilityFile };
export type Setup = {
  company: string;
  schema: string;
  today: string;
  apps: LoadedApp[];
  tables: Map<string, TableSpec>;
  people: Map<string, { name: string; email: string; manager: string | null; admin: boolean }>;
  // Every rule the kernel runs: each app's own in file order, then the company rules' parts.
  rules: RuleEntry[];
};

export async function loadSetup(tx: postgres.TransactionSql, company: string, today: string): Promise<Setup> {
  const schema = schemaFor(company);
  await asking(tx, company);
  const apps = await tx.unsafe<LoadedApp[]>(
    `select a.id, a.key, a.version, v.file from ${q(schema)}.apps a join ${q(schema)}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`,
  );
  const people = await tx.unsafe<{ id: string; name: string; email: string; manager: string | null; admin: boolean }[]>(`select id, name, email, manager, admin from ${q(schema)}.people`);
  const [saved] = await tx.unsafe<{ version: number; rules: CompanyRule[] }[]>(`select version, rules from ${q(schema)}.company_rules order by version desc limit 1`);
  return {
    company,
    schema,
    today,
    apps,
    tables: new Map(compileCompany(apps).map((t) => [t.name, t])),
    people: new Map(people.map((p) => [p.id, { name: p.name, email: p.email, manager: p.manager, admin: p.admin }])),
    rules: [...ruleSet(new Map(apps.map((a) => [a.id, { version: a.version, file: a.file }]))), ...companyRuleSet(saved ?? null)],
  };
}

export function appOf(setup: Setup, ref: string): LoadedApp {
  const app = setup.apps.find((a) => a.id === ref || a.key === ref);
  if (!app) throw new KernelError("That app no longer exists.");
  return app;
}

export function sheetOf(app: LoadedApp, sheetId: string): Sheet {
  const sheet = app.file.sheets.find((s) => s.id === sheetId);
  if (!sheet) throw new KernelError(`${app.file.name} has no such sheet.`);
  return sheet;
}

export const tableOf = (setup: Setup, app: LoadedApp, sheet: Sheet) => `${q(setup.schema)}.${q(tableName(app.key, sheet.id))}`;

// The people at or below someone in the manager chain: a team scope's rows.
export function teamOf(setup: Setup, personId: string): Set<string> {
  const team = new Set([personId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [id, p] of setup.people) if (p.manager && team.has(p.manager) && !team.has(id)) (team.add(id), (grew = true));
  }
  return team;
}

// The columns a row's values live in, and back: a money range is two columns; computed columns that aren't stored
// have none.
export function toColumns(sheet: Sheet, data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const c of sheet.columns) {
    if (!(c.id in data)) continue;
    const v = data[c.id];
    if (c.type === "money_range") {
      const r = (v ?? null) as { from?: number | null; to?: number | null } | null;
      out[`${c.id}__from`] = r?.from ?? null;
      out[`${c.id}__to`] = r?.to ?? null;
    } else if (c.type === "computed" && !isStored(sheet, c)) continue;
    else out[c.id] = c.type === "file" && v != null ? JSON.stringify(v) : (v ?? null);
  }
  return out;
}

export function fromColumns(sheet: Sheet, row: Record<string, unknown>): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const c of sheet.columns) {
    const v = c.type === "money_range" ? (row[`${c.id}__from`] == null && row[`${c.id}__to`] == null ? null : { from: num(row[`${c.id}__from`]), to: num(row[`${c.id}__to`]) }) : read(c, row[c.id]);
    if (v !== null && v !== undefined) data[c.id] = v;
  }
  return data;
}

const num = (v: unknown) => (v == null ? null : Number(v));
function read(c: Column, v: unknown): unknown {
  if (v == null) return null;
  const type = c.type === "computed" ? (c.result ?? "number") : c.type;
  if (["number", "money", "percent", "days"].includes(type)) return Number(v);
  if (type === "date" && v instanceof Date) return v.toISOString().slice(0, 10);
  if (type === "datetime" && v instanceof Date) return v.toISOString();
  // A file is kept as JSON text: read back the id it was written as.
  if (type === "file" && typeof v === "string" && v.startsWith('"')) return JSON.parse(v);
  return v;
}
