import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { previewAdd } from "./preview-add.ts";
import { asPerson, listRows } from "./reads.ts";
import { importRows, write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/checks.test.ts.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-checks";
const S = schemaFor(COMPANY);
const NOW = new Date("2026-10-27T15:00:00Z");
const id = (n: number) => `00000000-0000-4000-8000-0000000008${String(n).padStart(2, "0")}`;
const P = { ada: id(1), priya: id(2), maya: id(4), omar: id(5) };
type Who = keyof typeof P;
const ctx = (who: Who): Ctx => ({ company: COMPANY, person: P[who], way: "screen", today: "2026-10-27", now: NOW });
const LEFT = { lookup: { sheet: "balances", where: "who", is: "who", value: "left" } };

// Requests checked against what is left in the person's balance, with the balance after shown when read.
const file = (): CapabilityFile => ({
  name: "Time off",
  icon: "calendar-days",
  sheets: [
    {
      id: "requests",
      name: "Requests",
      kind: "list",
      titleColumn: "who",
      columns: [
        { id: "who", name: "Who", type: "person", default: { kind: "creator" } },
        { id: "from", name: "From", type: "date", required: true },
        { id: "to", name: "To", type: "date", required: true },
        { id: "days", name: "Days", type: "computed", result: "number", expr: { op: "add", args: [{ op: "sub", args: [{ col: "to" }, { col: "from" }] }, 1] } },
        { id: "balance_after", name: "Balance after", type: "computed", result: "days", expr: { op: "sub", args: [LEFT, { col: "days" }] } },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "submitted", name: "Submitted", start: true }, { id: "taken", name: "Taken", end: "final" }],
      checks: [{ id: "balance", name: "Within your balance", condition: { op: "or", args: [{ op: "empty", args: [LEFT] }, { op: "lte", args: [{ col: "days" }, LEFT] }] } }],
    },
    {
      id: "balances",
      name: "Balances",
      kind: "list",
      titleColumn: "who",
      columns: [
        { id: "who", name: "Who", type: "person" },
        { id: "allowance", name: "Days a year", type: "days" },
        { id: "used", name: "Used", type: "days" },
        { id: "left", name: "Left", type: "computed", result: "days", expr: { op: "sub", args: [{ col: "allowance" }, { col: "used" }] } },
      ],
    },
  ],
  roles: [
    { id: "admins", name: "Admins", members: { kind: "people", people: [P.ada] }, can: ["see", "add"], scope: "all" },
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "own", scopeColumns: { requests: { column: "who" }, balances: { column: "who" } } },
  ],
  rules: [
    {
      id: "to_manager",
      text: "Requests go to the person’s manager.",
      reading: { when: "w", then: "t" },
      trigger: { kind: "enters_step", sheet: "requests", step: "submitted" },
      actions: [{ kind: "ask_person", managerOf: "who", step: "submitted" }],
      enabled: true,
    },
  ],
  later: [],
});

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: P.ada, name: "Ada Admin", email: "ada@checks.example", admin: true },
    { id: P.priya, name: "Priya Patel", email: "priya@checks.example", manager: P.ada },
    { id: P.maya, name: "Maya Chen", email: "maya@checks.example", manager: P.priya },
    { id: P.omar, name: "Omar Ali", email: "omar@checks.example", manager: P.priya },
  ]);
  await installApp(sql, COMPANY, { key: "timeoff", id: "timeoff", file: file() });
  await importRows(sql, ctx("ada"), "timeoff", "balances", [{ values: { who: P.maya, allowance: 20, used: 8 } }]);
});

const ask = async (from: string, to: string, who: Who = "maya") => (await write(sql, ctx(who), [{ kind: "add", app: "timeoff", sheet: "requests", values: { from, to } }])).rows[0]!;
const read = <T,>(who: Who, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(sql, COMPANY, P[who], NOW, fn);

describe("checks on a new row", () => {
  it("lets a request within the balance through, and shows the balance after it when read", async () => {
    const row = await ask("2026-11-23", "2026-11-25");
    const listed = await read("maya", (call) => listRows(call, "timeoff", "requests"));
    expect(listed.find((r) => r.id === row)!.data).toMatchObject({ days: 3, balance_after: 9 });
    expect(listed[0]!.data.balance_after).toBe(9);
  });

  it("refuses one over the balance, with the check's name in plain words", async () => {
    await expect(ask("2026-12-01", "2026-12-31")).rejects.toThrow(/^Within your balance: it needs .*Days at most Left in Balances for the same Who\.$/);
  });

  it("lets anyone without a balance row through", async () => {
    await expect(ask("2026-12-01", "2026-12-31", "omar")).resolves.toBeTruthy();
  });
});

describe("previewAdd (8f, 8g)", () => {
  it("says who a new row would wait on and how the checks come out, and keeps nothing", async () => {
    const counts = async () => {
      const [r] = await sql.unsafe(
        `select (select count(*) from ${S}.timeoff__requests)::int as rows, (select count(*) from ${S}.waits)::int as waits, (select count(*) from ${S}.change_sets)::int as sets`,
      );
      return r;
    };
    const before = await counts();
    const ok = await previewAdd(sql, ctx("maya"), "timeoff", "requests", { from: "2026-11-23", to: "2026-11-25" });
    expect(ok).toEqual({ goesTo: [{ id: P.priya, name: "Priya Patel", why: "your manager" }], checks: [{ name: "Within your balance", ok: true, reason: null }], problems: [] });
    const over = await previewAdd(sql, ctx("maya"), "timeoff", "requests", { from: "2026-12-01", to: "2026-12-31" });
    expect(over.checks[0]).toMatchObject({ ok: false });
    const missing = await previewAdd(sql, ctx("maya"), "timeoff", "requests", { from: "2026-12-01" });
    expect(missing.problems.join()).toMatch(/To/);
    expect(await counts()).toEqual(before);
  });
});
