import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../../appfile/file.ts";
import { connect } from "../../db.ts";
import { schemaFor } from "../../tables/apply.ts";
import { installApp, setupCompany } from "../company.ts";
import { asPerson } from "../reads.ts";
import { write, type Ctx } from "../write.ts";
import { runReport } from "./run.ts";
import type { ReportQuery } from "./schema.ts";

// The report runner (11a–11g), from Bike 1's server/kernel/report/run.test.ts: sources read with the asking admin's
// access and as of a time, each filtered by its own conditions, the first grouped, the others added up through their
// joins, the same every run.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-report";
const ID = { ada: "00000000-0000-4000-8000-0000000005a1", maya: "00000000-0000-4000-8000-0000000005a2" };
const AT = new Date("2026-10-26T15:00:00Z");
const LATER = new Date("2026-10-27T15:00:00Z");
const TEAMS = [{ id: "eng", name: "Engineering" }, { id: "sales", name: "Sales" }];

const spend = (): CapabilityFile => ({
  name: "Spend",
  icon: "wallet",
  sheets: [
    {
      id: "purchases",
      name: "Purchases",
      kind: "list",
      titleColumn: "what",
      columns: [
        { id: "what", name: "What", type: "text", required: true },
        { id: "team", name: "Team", type: "choice", options: TEAMS },
        { id: "date", name: "Date", type: "date" },
        { id: "amount", name: "Amount", type: "money" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "submitted", name: "Submitted", start: true },
        { id: "approved", name: "Approved", end: "final" },
        { id: "rejected", name: "Rejected", end: "exit" },
      ],
    },
  ],
  roles: [{ id: "admins", name: "Admins", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit", "move_steps"], scope: "all" }],
  rules: [],
  later: [],
});

const budgets = (): CapabilityFile => ({
  name: "Tools and budgets",
  icon: "wrench",
  sheets: [
    {
      id: "budgets",
      name: "Budgets",
      kind: "list",
      titleColumn: "quarter",
      columns: [
        { id: "team", name: "Team", type: "choice", options: TEAMS },
        { id: "quarter", name: "Quarter", type: "text", required: true },
        { id: "budget", name: "Budget", type: "money" },
      ],
    },
  ],
  roles: [{ id: "admins", name: "Admins", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit"], scope: "all" }],
  rules: [],
  later: [],
});

const hiring = (): CapabilityFile => ({
  name: "Hiring",
  icon: "briefcase",
  sheets: [
    {
      id: "candidates",
      name: "Candidates",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "start", name: "Start date", type: "date" },
      ],
    },
    {
      id: "plans",
      name: "Plans",
      kind: "list",
      titleColumn: "starter",
      columns: [{ id: "starter", name: "Starter", type: "text", required: true }],
    },
    {
      id: "tasks",
      name: "Tasks",
      kind: "list",
      titleColumn: "task",
      columns: [
        { id: "task", name: "Task", type: "text", required: true },
        { id: "plan", name: "Plan", type: "link", link: { sheet: "plans" } },
        { id: "done", name: "Done", type: "choice", options: [{ id: "yes", name: "Yes" }, { id: "no", name: "No" }] },
      ],
    },
  ],
  roles: [{ id: "admins", name: "Admins", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit"], scope: "all" }],
  rules: [],
  later: [],
});

const ctx = (at: Date): Ctx => ({ company: C, person: ID.ada, way: "screen", today: at.toISOString().slice(0, 10), now: at });
const add = (app: string, sheet: string, values: Record<string, unknown>, at = AT) => write(sql, ctx(at), [{ kind: "add", app, sheet, values }]).then((r) => r.rows[0]!);
const purchase = (what: string, team: string, date: string, dollars: number, status = "approved", at = AT) =>
  add("spend", "purchases", { what, team, date, amount: dollars * 100 }, at).then(async (id) => {
    if (status !== "submitted") await write(sql, ctx(at), [{ kind: "move", app: "spend", sheet: "purchases", row: id, step: status }]);
    return id;
  });

const q = (over: Partial<ReportQuery>): ReportQuery => ({ from: [], join: [], where: null, groupBy: [], measures: [], computed: [], orderBy: [], limit: null, ...over });
const sum = (source: string, column: string, as: string) => ({ fn: "sum" as const, source, column, where: null, as, hidden: false });
const run = (query: ReportQuery, asOf = AT, who: "ada" | "maya" = "ada") => asPerson(sql, C, ID[who], asOf, (call) => runReport(call, query, { asOf }));

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@report.example", admin: true },
    { id: ID.maya, name: "Maya Chen", email: "maya@report.example" },
  ]);
  await installApp(sql, C, { key: "spend", id: "spend", file: spend() }, ID.ada);
  await installApp(sql, C, { key: "budgets", id: "budgets", file: budgets() }, ID.ada);
  await installApp(sql, C, { key: "hiring", id: "hiring", file: hiring() }, ID.ada);
  await purchase("Laptops", "eng", "2026-07-10", 3000);
  await purchase("Servers", "eng", "2026-08-02", 2000);
  await purchase("Licenses", "eng", "2026-10-05", 5000);
  await purchase("CRM seats", "sales", "2026-10-07", 1500);
  await purchase("Booth", "sales", "2026-10-09", 900, "rejected");
  await add("budgets", "budgets", { team: "eng", quarter: "Q4", budget: 6_000_00 });
  await add("budgets", "budgets", { team: "sales", quarter: "Q4", budget: 3_000_00 });
  await add("budgets", "budgets", { team: "eng", quarter: "Q3", budget: 5_000_00 });
  for (const [name, start] of [["Ana Ruiz", "2026-11-02"], ["Leo Grant", "2026-11-10"], ["Tom Hale", "2026-12-01"]] as const) await add("hiring", "candidates", { name, start });
  const ana = await add("hiring", "plans", { starter: "Ana Ruiz" });
  for (const done of ["yes", "yes", "no"]) await add("hiring", "tasks", { task: "Task", plan: ana, done });
  await purchase("Laptop for Ana Ruiz", "eng", "2026-10-20", 2400, "submitted");
  // Written after AT: counted as of later, not as of AT.
  await purchase("Monitors", "eng", "2026-10-26", 700, "approved", LATER);
});

describe("running a report", () => {
  const spentVsBudget = q({
    from: [{ capability: "Spend", sheet: "Purchases", as: null }, { capability: "Tools and budgets", sheet: "Budgets", as: null }],
    join: [{ source: "Budgets", on: { equal: ["Budgets.Team", "Purchases.Team"] } }],
    where: { op: "and", args: [{ op: "in", args: [{ col: "Purchases.Status" }, "Approved"] }, { op: "between", args: [{ col: "Purchases.Date" }, "2026-10-01", { ref: "today" }] }, { op: "eq", args: [{ col: "Budgets.Quarter" }, "Q4"] }] },
    groupBy: [{ column: "Purchases.Team" }],
    measures: [sum("Budgets", "Budgets.Budget", "Budget"), sum("Purchases", "Purchases.Amount", "Spent")],
    computed: [
      { as: "Left", expr: { op: "sub", args: [{ col: "Budget" }, { col: "Spent" }] }, template: null, empty: null, format: "money" },
      { as: "Used", expr: { op: "mul", args: [{ op: "div", args: [{ col: "Spent" }, { col: "Budget" }] }, 100] }, template: null, empty: null, format: "percent" },
    ],
    orderBy: [{ column: "Spent", dir: "desc" }],
  });

  it("adds up each source once per group: a team's budget isn't counted once per purchase", async () => {
    const r = await run(spentVsBudget);
    expect(r.columns.map((c) => [c.name, c.format])).toEqual([["Team", "text"], ["Budget", "money"], ["Spent", "money"], ["Left", "money"], ["Used", "percent"]]);
    expect(r.rows).toEqual([
      ["Engineering", 6000, 5000, 1000, 83],
      ["Sales", 3000, 1500, 1500, 50],
    ]);
    const purchases = r.sources.find((s) => s.sheet === "Purchases")!;
    expect([purchases.read, purchases.leftOut]).toEqual([2, 4]);
  });

  it("counts rows as of a time, and today as of then", async () => {
    expect((await run(spentVsBudget, LATER)).rows[0]).toEqual(["Engineering", 6000, 5700, 300, 95]);
  });

  it("groups by month, in order", async () => {
    const r = await run(
      q({
        from: [{ capability: "Spend", sheet: "Purchases", as: null }],
        where: { op: "and", args: [{ op: "eq", args: [{ col: "Purchases.Team" }, "Engineering"] }, { op: "eq", args: [{ col: "Purchases.Status" }, "Approved"] }] },
        groupBy: [{ month: "Purchases.Date" }],
        measures: [sum("Purchases", "Purchases.Amount", "Spent"), { fn: "count", source: "Purchases", column: null, where: null, as: "Purchases", hidden: false }],
      }),
    );
    expect(r.columns[0]).toEqual({ name: "Month", format: "month" });
    expect(r.rows).toEqual([["2026-07", 3000, 1], ["2026-08", 2000, 1], ["2026-10", 5000, 1]]);
  });

  it("joins a list across a link and by names, with words for what's empty", async () => {
    const r = await run(
      q({
        from: [{ capability: "Hiring", sheet: "Candidates", as: null }, { capability: "Hiring", sheet: "Plans", as: null }, { capability: "Hiring", sheet: "Tasks", as: null }, { capability: "Spend", sheet: "Purchases", as: null }],
        join: [
          { source: "Plans", on: { equal: ["Plans.Starter", "Candidates.Name"] } },
          { source: "Tasks", on: { link: "Tasks.Plan" } },
          { source: "Purchases", on: { names: ["Purchases.What", "Candidates.Name"] } },
        ],
        where: { op: "between", args: [{ col: "Candidates.Start date" }, "2026-11-01", "2026-11-30"] },
        groupBy: [{ column: "Candidates.Name" }, { column: "Candidates.Start date" }],
        measures: [
          { fn: "count", source: "Tasks", column: null, where: null, as: "Tasks", hidden: true },
          { fn: "count", source: "Tasks", column: null, where: { op: "eq", args: [{ col: "Tasks.Done" }, "Yes"] }, as: "Done", hidden: true },
          { fn: "first", source: "Purchases", column: "Purchases.Status", where: null, as: "Laptop status", hidden: true },
        ],
        computed: [
          { as: "Onboarding", expr: null, template: "{Done} of {Tasks} tasks done", empty: "Not started", format: "text" },
          { as: "Laptop", expr: null, template: "{Laptop status}", empty: "No request", format: "text" },
        ],
      }),
    );
    expect(r.rows).toEqual([
      ["Ana Ruiz", "2026-11-02", "2 of 3 tasks done", "Submitted"],
      ["Leo Grant", "2026-11-10", "Not started", "No request"],
    ]);
  });
});

describe("refusals", () => {
  it("only admins get reports", async () => {
    await expect(run(q({ from: [{ capability: "Spend", sheet: "Purchases", as: null }], measures: [sum("Purchases", "Purchases.Amount", "Spent")] }), AT, "maya")).rejects.toThrow();
  });

  it("names that don't exist are refused, with what's wrong", async () => {
    await expect(run(q({ from: [{ capability: "Payroll", sheet: "Runs", as: null }], measures: [] }))).rejects.toThrow("no app “Payroll”");
    await expect(run(q({ from: [{ capability: "Spend", sheet: "Purchases", as: null }], measures: [sum("Purchases", "Purchases.Cost", "Spent")] }))).rejects.toThrow("Purchases has no column “Cost”");
    await expect(
      run(q({ from: [{ capability: "Spend", sheet: "Purchases", as: null }, { capability: "Tools and budgets", sheet: "Budgets", as: null }], where: { op: "eq", args: [{ col: "Purchases.Team" }, { col: "Budgets.Team" }] }, measures: [sum("Purchases", "Purchases.Amount", "Spent")], join: [{ source: "Budgets", on: { equal: ["Budgets.Team", "Purchases.Team"] } }] })),
    ).rejects.toThrow("Each condition must be about one source");
  });
});
