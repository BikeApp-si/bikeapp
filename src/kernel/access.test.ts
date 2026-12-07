import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import type postgres from "postgres";
import { connect } from "../db.ts";
import { appConnection } from "../../test/app-role.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { appsFor, asPerson, findRow, listRows, sheetTotals } from "./reads.ts";
import { write, type Ctx, type Op } from "./write.ts";

// Access by role and scope, from Bike 1's server/kernel/access.test.ts: all, own, team down the manager chain, and
// one link away; no role, no rows, whoever you are.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-access";
const S = schemaFor(C);
const NOW = new Date("2026-11-01T09:00:00Z");
const ID = {
  ada: "00000000-0000-4000-8000-0000000004a1",
  priya: "00000000-0000-4000-8000-0000000004a2",
  maya: "00000000-0000-4000-8000-0000000004a3",
  omar: "00000000-0000-4000-8000-0000000004a4",
  rita: "00000000-0000-4000-8000-0000000004a5",
};
type Name = keyof typeof ID;

// Expenses: everyone adds and works on their own; leads see their team's and move them out of Submitted
// only; Ada (finance) sees and does everything.
function expensesFile(finance: string): CapabilityFile {
  return {
    name: "Spend",
    icon: "wallet",
    sheets: [
      {
        id: "expenses",
        name: "Expenses",
        kind: "list",
        titleColumn: "what",
        columns: [
          { id: "what", name: "What for", type: "text", required: true },
          { id: "who", name: "Who", type: "person", default: { kind: "creator" } },
          { id: "amount", name: "Amount", type: "money" },
          { id: "status", name: "Status", type: "step" },
        ],
        steps: [
          { id: "submitted", name: "Submitted", start: true },
          { id: "approved", name: "Approved" },
          { id: "paid", name: "Paid", end: "final" },
          { id: "rejected", name: "Rejected", end: "exit" },
        ],
      },
    ],
    roles: [
      { id: "finance", name: "Finance", members: { kind: "people", people: [finance] }, can: ["see", "add", "edit", "delete", "move_steps"], scope: "all" },
      { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit", "delete"], scope: "own", scopeColumns: { expenses: { column: "who" } } },
      { id: "leads", name: "Team leads", members: { kind: "everyone" }, can: ["see", "move_steps"], moveFrom: ["submitted"], scope: "team", scopeColumns: { expenses: { column: "who" } } },
    ],
    rules: [],
    later: [],
  };
}

// Openings with a hiring manager; candidates belong to an opening. Managers see their openings' candidates.
function hiringFile(recruiter: string): CapabilityFile {
  return {
    name: "Hiring",
    icon: "briefcase-business",
    sheets: [
      {
        id: "openings",
        name: "Openings",
        kind: "list",
        titleColumn: "role",
        columns: [
          { id: "role", name: "Role", type: "text", required: true },
          { id: "manager", name: "Hiring manager", type: "person" },
        ],
      },
      {
        id: "candidates",
        name: "Candidates",
        kind: "list",
        titleColumn: "name",
        columns: [
          { id: "name", name: "Name", type: "text", required: true },
          { id: "opening", name: "Opening", type: "link", link: { sheet: "openings" } },
        ],
      },
    ],
    roles: [
      { id: "recruiters", name: "Recruiters", members: { kind: "people", people: [recruiter] }, can: ["see", "add", "edit", "delete"], scope: "all" },
      {
        id: "managers",
        name: "Hiring managers",
        members: { kind: "column", sheet: "openings", column: "manager" },
        can: ["see", "edit"],
        scope: "own",
        scopeColumns: { openings: { column: "manager" }, candidates: { via: "opening", column: "manager" } },
      },
    ],
    rules: [],
    later: [],
  };
}

const as = (n: Name): Ctx => ({ company: C, person: ID[n], way: "screen", today: "2026-11-01", now: NOW });
// The kernel's writes and reads go through the app's own role, so Postgres's row security checks them too (F19).
let kernel: postgres.Sql;
afterAll(() => kernel?.end());
const run = (n: Name, op: Op) => write(kernel, as(n), [op]);
const read = <T>(n: Name, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(kernel, C, ID[n], NOW, fn);
const getRow = (n: Name, id: string) => read(n, async (call) => findRow(call, id, await appsFor(call)));
const add = (app: string, sheet: string, values: Record<string, unknown>): Op => ({ kind: "add", app, sheet, values });

const expense: Record<string, string> = {};
const TITLE: Record<string, string> = { expenses: "what", openings: "role", candidates: "name" };
const titles = (n: Name, app: string, sheet: string) => read(n, (call) => listRows(call, app, sheet)).then((rs) => rs.map((r) => String(r.data[TITLE[sheet]!])).sort());

beforeAll(async () => {
  kernel = await appConnection(sql);
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@access.example", admin: true },
    { id: ID.priya, name: "Priya Shah", email: "priya@access.example", manager: ID.ada },
    { id: ID.maya, name: "Maya Chen", email: "maya@access.example", manager: ID.priya },
    { id: ID.omar, name: "Omar Haddad", email: "omar@access.example", manager: ID.priya },
    { id: ID.rita, name: "Rita Patel", email: "rita@access.example", manager: ID.ada },
  ]);
  await installApp(sql, C, { key: "spend", id: "spend", file: expensesFile(ID.ada) }, ID.ada);
  for (const n of ["maya", "omar", "rita", "priya"] as Name[]) expense[n] = (await run(n, add("spend", "expenses", { what: `${n} lunch`, amount: 4_000 }))).rows[0]!;
  await installApp(sql, C, { key: "hiring", id: "hiring", file: hiringFile(ID.ada) }, ID.ada);
});

const change = (row: string, values: Record<string, unknown>, app = "spend", sheet = "expenses"): Op => ({ kind: "change", app, sheet, row, values });
const move = (row: string, step: string): Op => ({ kind: "move", app: "spend", sheet: "expenses", row, step });
const del = (row: string, app = "spend", sheet = "expenses"): Op => ({ kind: "delete", app, sheet, row });

describe("scope all", () => {
  it("sees, edits, moves and deletes every row", async () => {
    expect(await titles("ada", "spend", "expenses")).toEqual(["maya lunch", "omar lunch", "priya lunch", "rita lunch"]);
    await run("ada", change(expense.rita!, { amount: 4_500 }));
    await run("ada", move(expense.rita!, "approved"));
    const extra = (await run("rita", add("spend", "expenses", { what: "rita taxi" }))).rows[0]!;
    await run("ada", del(extra));
  });
});

describe("scope own", () => {
  it("sees only their own rows", async () => {
    expect(await titles("rita", "spend", "expenses")).toEqual(["rita lunch"]);
    expect((await read("rita", (call) => sheetTotals(call, "spend", "expenses"))).count).toBe(1);
  });

  it("edits and deletes their own, and is told nothing about anyone else's", async () => {
    await run("omar", change(expense.omar!, { amount: 4_200 }));
    for (const fn of [() => getRow("omar", expense.rita!), () => run("omar", change(expense.rita!, { amount: 1 })), () => run("omar", del(expense.rita!))])
      await expect(fn()).rejects.toThrow("That row doesn't exist, or you can't see it.");
    const extra = (await run("omar", add("spend", "expenses", { what: "omar taxi" }))).rows[0]!;
    await run("omar", del(extra));
  });

  it("can't add a row that isn't theirs, or hand their row to someone else", async () => {
    await expect(run("maya", add("spend", "expenses", { what: "for Omar", who: ID.omar }))).rejects.toThrow("You can't do that here.");
    await expect(run("maya", change(expense.maya!, { who: ID.omar }))).rejects.toThrow("You can't do that here.");
  });
});

describe("scope team: the manager chain from People", () => {
  it("Priya sees hers, Maya's and Omar's, not Rita's", async () => {
    expect(await titles("priya", "spend", "expenses")).toEqual(["maya lunch", "omar lunch", "priya lunch"]);
  });

  it("moves her team's rows only from the steps her role lists", async () => {
    await run("priya", move(expense.maya!, "approved"));
    await expect(run("priya", move(expense.maya!, "paid"))).rejects.toThrow("You can't do that here.");
    await expect(run("priya", move(expense.rita!, "approved"))).rejects.toThrow("doesn't exist");
  });

  it("sees but can't edit or delete them (her team role can only see and move)", async () => {
    await expect(run("priya", change(expense.omar!, { amount: 1 }))).rejects.toThrow("You can't do that here.");
    await expect(run("priya", del(expense.omar!))).rejects.toThrow("You can't do that here.");
  });

  it("follows People: a new manager sees the rows at once", async () => {
    await sql.unsafe(`update ${S}.people set manager = $1 where id = $2`, [ID.priya, ID.rita]);
    expect(await titles("priya", "spend", "expenses")).toContain("rita lunch");
    await sql.unsafe(`update ${S}.people set manager = $1 where id = $2`, [ID.ada, ID.rita]);
    expect(await titles("priya", "spend", "expenses")).not.toContain("rita lunch");
  });
});

describe("scope one hop through a link", () => {
  let backend: string;
  let frontend: string;
  beforeAll(async () => {
    const opening = (role: string, manager: string) => run("ada", add("hiring", "openings", { role, manager })).then((w) => w.rows[0]!);
    backend = await opening("Senior backend", ID.priya);
    frontend = await opening("Frontend", ID.rita);
    for (const n of ["Sam Okafor", "Tom Weiss", "Jordan Lee"]) await run("ada", add("hiring", "candidates", { name: n, opening: backend }));
    for (const n of ["Grace Kim", "Eli Brooks"]) await run("ada", add("hiring", "candidates", { name: n, opening: frontend }));
  });

  it("Priya sees exactly the candidates for her openings", async () => {
    expect(await titles("priya", "hiring", "openings")).toEqual(["Senior backend"]);
    expect(await titles("priya", "hiring", "candidates")).toEqual(["Jordan Lee", "Sam Okafor", "Tom Weiss"]);
    expect(await titles("rita", "hiring", "candidates")).toEqual(["Eli Brooks", "Grace Kim"]);
  });

  it("changing an opening's hiring manager changes who sees its candidates at once, with no write to them", async () => {
    const stamps = () => sql.unsafe(`select __id, __version, __updated_at from ${S}.hiring__candidates order by __seq`);
    const before = await stamps();
    await run("ada", change(frontend, { manager: ID.priya }, "hiring", "openings"));
    expect(await titles("priya", "hiring", "candidates")).toEqual(["Eli Brooks", "Grace Kim", "Jordan Lee", "Sam Okafor", "Tom Weiss"]);
    expect(await titles("rita", "hiring", "candidates")).toEqual([]);
    expect(await stamps()).toEqual(before);
    await run("ada", change(frontend, { manager: ID.rita }, "hiring", "openings"));
  });

  it("a scope two hops away is refused when the file is saved", async () => {
    const file = hiringFile(ID.ada);
    file.sheets.push({
      id: "interviews",
      name: "Interviews",
      kind: "list",
      titleColumn: "candidate",
      columns: [{ id: "candidate", name: "Candidate", type: "link", link: { sheet: "candidates" } }],
    });
    file.roles[1]!.scopeColumns!.interviews = { via: "candidate", column: "manager" };
    await expect(installApp(sql, C, { key: "hiring", id: "hiring", file }, ID.ada)).rejects.toThrow(/at most one link away/);
  });
});

describe("no role", () => {
  it("sees nothing and is refused, even with a real row id", async () => {
    const f = expensesFile(ID.ada);
    await installApp(sql, C, { key: "private", id: "private", file: { ...f, roles: [f.roles[0]!] } }, ID.ada);
    const row = (await run("ada", add("private", "expenses", { what: "Private", who: ID.ada }))).rows[0]!;
    expect(await read("maya", (call) => listRows(call, "private", "expenses"))).toEqual([]);
    expect((await read("maya", (call) => sheetTotals(call, "private", "expenses"))).count).toBe(0);
    await expect(getRow("maya", row)).rejects.toThrow("That row doesn't exist, or you can't see it.");
    await expect(run("maya", change(row, { what: "Mine" }, "private"))).rejects.toThrow("doesn't exist");
    await expect(run("maya", add("private", "expenses", { what: "x" }))).rejects.toThrow("You can't do that here.");
  });

  it("being an admin gives no rows by itself", async () => {
    const f = expensesFile(ID.priya);
    await installApp(sql, C, { key: "notada", id: "notada", file: { ...f, roles: [f.roles[0]!] } }, ID.ada);
    await run("priya", add("notada", "expenses", { what: "Priya's", who: ID.priya }));
    expect(await read("ada", (call) => listRows(call, "notada", "expenses"))).toEqual([]);
  });
});
