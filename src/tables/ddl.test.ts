import { describe, expect, it } from "vitest";
import type { CapabilityFile, Column } from "../appfile/file.ts";
import { compileApp, type App } from "./compile.ts";
import { changeSql, ChangeRefused, createSql } from "./ddl.ts";

const app = (columns: Column[], kind: "list" | "ledger" = "list"): App => ({
  key: "hr",
  id: "hr",
  file: { name: "HR", icon: "x", roles: [], rules: [], later: [], sheets: [{ id: "people_list", name: "People", kind, titleColumn: columns[0]!.id, columns, ...(kind === "ledger" ? { ledger: { account: "a", amount: "a", balance: "a", reverses: "a" } } : {}) }] } as CapabilityFile,
});
const tables = (columns: Column[], kind?: "list" | "ledger") => compileApp(app(columns, kind), () => null);
const name: Column = { id: "name", name: "Name", type: "text" };
const team: Column = { id: "team", name: "Team", type: "choice", options: [{ id: "ops", name: "Ops" }, { id: "eng", name: "Eng" }] };

describe("SQL for compiled tables", () => {
  it("creates the tables, then their checks, links and indexes, with every name quoted", () => {
    const sql = createSql("co_acme", tables([name, team]));
    expect(sql[0]).toMatch(/^create table "co_acme"."hr__people_list" \("__id" uuid primary key default gen_random_uuid\(\), /);
    expect(sql).toContain(`alter table "co_acme"."hr__people_list" add constraint "hr__people_list_team_allowed" check ("team" in ('ops', 'eng'))`);
  });

  it("adds a new question as a new column, empty for the rows already there", () => {
    const c = changeSql("co_acme", tables([name]), tables([name, { id: "phone", name: "Phone", type: "phone" }]));
    expect(c.sql).toEqual([
      `alter table "co_acme"."hr__people_list" add column "phone" text`,
      `create index if not exists "hr_people_list__phone_sort_ix" on "co_acme"."hr__people_list" (lower("phone"), "__seq")`,
      `create index if not exists "hr_people_list__phone_trgm_ix" on "co_acme"."hr__people_list" using gin ("phone" gin_trgm_ops)`,
    ]);
  });

  it("keeps a question that was taken out, with its values", () => {
    const c = changeSql("co_acme", tables([name, team]), tables([name]));
    expect(c.sql).toEqual([]);
    expect(c.kept).toEqual(["hr__people_list.team"]);
    expect(c.applied[0]!.columns.some((x) => x.name === "team")).toBe(true);
  });

  it("keeps a choice that was taken out allowed, so the rows that hold it stay as they are", () => {
    const fewer = changeSql("co_acme", tables([name, team]), tables([name, { ...team, options: [{ id: "ops", name: "Ops" }] }]));
    expect(fewer.sql).toEqual([]);
    const more = changeSql("co_acme", fewer.applied, tables([name, { ...team, options: [{ id: "ops", name: "Ops" }, { id: "sales", name: "Sales" }] }]));
    expect(more.sql.at(-1)).toContain(`check ("team" in ('ops', 'eng', 'sales'))`);
  });

  it("refuses a change that would move data, with a plain reason", () => {
    expect(() => changeSql("co_acme", tables([name, team]), tables([name, { id: "team", name: "Team", type: "number" }]))).toThrow(ChangeRefused);
    expect(() => changeSql("co_acme", tables([name, team]), tables([name, { id: "team", name: "Team", type: "number" }]))).toThrow("would change from text to numeric, which moves its values");
    expect(() => changeSql("co_acme", tables([{ id: "a", name: "A", type: "number" }]), tables([{ id: "a", name: "A", type: "number" }], "ledger"))).toThrow("moves its rows");
  });
});
