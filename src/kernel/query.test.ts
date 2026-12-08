import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { groupKeySql } from "./query.ts";
import { asPerson, listRows, movesForAll, sheetTotals, type Query } from "./reads.ts";
import { write, type Ctx } from "./write.ts";

// Filters and sort (F7), from Bike 1's server/kernel/query.test.ts: in the database, inside access, a part at a time.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-query";
const ID = { ada: "00000000-0000-4000-8000-0000000003a1", rita: "00000000-0000-4000-8000-0000000003a2", priya: "00000000-0000-4000-8000-0000000003a3" };
const NOW = new Date("2026-11-01T09:00:00Z");

const file: CapabilityFile = {
  name: "Contracts",
  icon: "file-pen-line",
  sheets: [
    {
      id: "contracts",
      name: "Contracts",
      kind: "list",
      titleColumn: "customer",
      sort: { column: "renews", dir: "asc" },
      columns: [
        { id: "customer", name: "Customer", type: "text", required: true },
        { id: "value", name: "Value a year", type: "money" },
        { id: "renews", name: "Renews on", type: "date" },
        { id: "owner", name: "Owner", type: "person" },
        { id: "left", name: "Days left", type: "computed", result: "days", expr: { op: "days_until", args: [{ col: "renews" }] } },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "draft", name: "Draft", start: true },
        { id: "active", name: "Active" },
        { id: "ended", name: "Ended", end: "exit" },
      ],
    },
  ],
  roles: [
    { id: "managers", name: "Managers", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit", "move_steps"], scope: "all" },
    { id: "owners", name: "Owners", members: { kind: "column", sheet: "contracts", column: "owner" }, can: ["see"], scope: "own", scopeColumns: { contracts: { column: "owner" } } },
  ],
  rules: [],
  later: [],
};

const ctx = (who: keyof typeof ID): Ctx => ({ company: C, person: ID[who], way: "screen", today: "2026-11-01", now: NOW });
const list = (who: keyof typeof ID, qy: Query = {}) => asPerson(sql, C, ID[who], NOW, (call) => listRows(call, "contracts", "contracts", qy));
const names = (rs: { data: Record<string, unknown> }[]) => rs.map((r) => r.data.customer);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@query.example", admin: true },
    { id: ID.rita, name: "Rita Patel", email: "rita@query.example" },
    { id: ID.priya, name: "Priya Nair", email: "priya@query.example" },
  ]);
  await installApp(sql, C, { key: "contracts", id: "contracts", file }, ID.ada);
  const add = (customer: string, value: number, renews: string | null, owner: "rita" | "priya") => ({ kind: "add" as const, app: "contracts", sheet: "contracts", values: { customer, value, renews, owner: ID[owner] } });
  await write(sql, ctx("ada"), [
    add("Northwind", 3_840_000, "2026-11-14", "priya"),
    add("Kova", 1_080_000, "2027-03-09", "rita"),
    add("Quill Media", 1_200_000, null, "rita"),
    add("Acme Health", 2_880_000, "2026-11-28", "priya"),
    add("Orbit Health", 1_440_000, "2027-01-09", "rita"),
  ]);
});

describe("filters and sort", () => {
  it("sorts by the sheet's own order, empty values last", async () => {
    expect(names(await list("ada"))).toEqual(["Northwind", "Acme Health", "Orbit Health", "Kova", "Quill Media"]);
  });

  it("sorts by money and by person name either way", async () => {
    expect(names(await list("ada", { sort: { column: "value", dir: "desc" } }))).toEqual(["Northwind", "Acme Health", "Orbit Health", "Quill Media", "Kova"]);
    expect((await list("ada", { sort: { column: "owner", dir: "asc" } })).slice(0, 2).map((r) => r.data.owner)).toEqual([ID.priya, ID.priya]);
    expect((await list("ada", { sort: { column: "owner", dir: "desc" } })).slice(0, 3).map((r) => r.data.owner)).toEqual([ID.rita, ID.rita, ID.rita]);
  });

  it("combines filters with and", async () => {
    const rs = await list("ada", { filters: [{ column: "customer", op: "contains", text: "health" }, { column: "value", op: "between", from: 2_000_000 }] });
    expect(names(rs)).toEqual(["Acme Health"]);
    expect(names(await list("ada", { filters: [{ column: "renews", op: "between", from: "2026-12-01", to: "2027-12-31" }] }))).toEqual(["Orbit Health", "Kova"]);
  });

  it("treats % and _ in a search as plain text", async () => {
    expect(await list("ada", { filters: [{ column: "customer", op: "contains", text: "%" }] })).toEqual([]);
  });

  it("never reaches past access: Rita's filter on Priya's rows finds nothing", async () => {
    expect(await list("rita", { filters: [{ column: "owner", op: "in", values: [ID.priya] }] })).toEqual([]);
    expect(names(await list("rita"))).toEqual(["Orbit Health", "Kova", "Quill Media"]);
  });

  it("loads a part at a time, in the same order", async () => {
    const first = await list("ada", { limit: 2 });
    const rest = await list("ada", { limit: 2, offset: 2 });
    expect([...names(first), ...names(rest)]).toEqual(["Northwind", "Acme Health", "Orbit Health", "Kova"]);
    expect(first[0]!.data.left).toBe(13);
  });

  it("counts and adds up every matching row the person can see", async () => {
    const totals = (who: keyof typeof ID, qy: Query = {}) => asPerson(sql, C, ID[who], NOW, (call) => sheetTotals(call, "contracts", "contracts", qy));
    expect(await totals("ada")).toEqual({ count: 5, sums: { value: 10_440_000 } });
    expect(await totals("rita")).toEqual({ count: 3, sums: { value: 3_720_000 } });
    expect((await totals("ada", { filters: [{ column: "status", op: "in", values: ["draft"] }] })).count).toBe(5);
  });

  it("finds the steps several rows can all move to", async () => {
    const rs = await list("ada", { limit: 2 });
    const moves = () => asPerson(sql, C, ID.ada, NOW, (call) => movesForAll(call, rs.map((r) => r.id)));
    expect(await moves()).toEqual([
      { id: "active", name: "Active" },
      { id: "ended", name: "Ended" },
    ]);
    await write(sql, ctx("ada"), [{ kind: "move", app: "contracts", sheet: "contracts", row: rs[0]!.id, step: "active" }]);
    expect((await moves()).map((m) => m.id)).toEqual(["ended"]);
  });

  it("refuses a column that changes every day, or a filter that doesn't fit the column", async () => {
    await expect(list("ada", { sort: { column: "left", dir: "asc" } })).rejects.toThrow(/changes every day/);
    await expect(list("ada", { filters: [{ column: "value", op: "contains", text: "1" }] })).rejects.toThrow(/isn't text/);
    await expect(list("ada", { filters: [{ column: "nope", op: "in", values: [] }] })).rejects.toThrow(/no such column/);
    await expect(list("ada", { filters: [{ column: "customer", op: "in", values: ["x"] }] })).rejects.toThrow("Customer isn't picked from a list.");
    await expect(list("ada", { filters: [{ column: "customer", op: "between", from: 1 }] })).rejects.toThrow("Customer isn't a number or a date.");
    await expect(list("ada", { filters: [{ column: "left", op: "between", to: 30 }] })).rejects.toThrow("Days left changes every day, so rows can't be filtered by it.");
    expect(() => groupKeySql(file.sheets[0]!, { column: "customer" })).toThrow("Rows can't be grouped by Customer.");
    expect(groupKeySql(file.sheets[0]!, { column: "renews", by: "month" })).toBe(`to_char(r."renews", 'YYYY-MM')`);
  });
});
