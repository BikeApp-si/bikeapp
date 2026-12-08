import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { validateFile } from "../appfile/validate.ts";
import { connect } from "../db.ts";
import { workedOut } from "../expr/worked-out.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { asPerson, listRows } from "./reads.ts";
import { write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/compute.test.ts. A sum across apps, limited to steps: a budget's Spent is the
// Amount of the Paid bills that link to it (Supplier bills and Tools and budgets, 5j). It follows every bill write in
// the same transaction.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-compute";
const ADA = "00000000-0000-4000-8000-000000000901";
const NOW = new Date("2026-10-27T15:00:00Z");
const as: Ctx = { company: COMPANY, person: ADA, way: "screen", today: "2026-10-27", now: NOW };

// Ada manages both; admins get rows only through a role.
const managers = (): CapabilityFile["roles"] => [
  { id: "managers", name: "Managers", members: { kind: "people", people: [ADA] }, can: ["see", "add", "edit", "delete", "move_steps"], scope: "all" },
];

const budgets = (spent: boolean, billsId = ""): CapabilityFile => ({
  name: "Budgets",
  icon: "wrench",
  sheets: [
    {
      id: "budgets",
      name: "Budgets",
      kind: "list",
      titleColumn: "team",
      columns: [
        { id: "team", name: "Team", type: "text", required: true },
        { id: "budget", name: "Budget", type: "money" },
        ...(spent
          ? [{ id: "spent", name: "Spent", type: "computed" as const, result: "money" as const, expr: { sumOf: { capability: billsId, sheet: "bills", column: "amount", by: "budget", steps: ["paid"] } } }]
          : []),
      ],
    },
  ],
  roles: managers(),
  rules: [],
  later: [],
});

const bills = (budgetsId: string): CapabilityFile => ({
  name: "Bills",
  icon: "receipt",
  sheets: [
    {
      id: "bills",
      name: "Bills",
      kind: "list",
      titleColumn: "supplier",
      columns: [
        { id: "supplier", name: "Supplier", type: "text", required: true },
        { id: "amount", name: "Amount", type: "money", required: true },
        { id: "budget", name: "Budget", type: "link", link: { capability: budgetsId, sheet: "budgets" } },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "received", name: "Received", start: true }, { id: "approved", name: "Approved" }, { id: "paid", name: "Paid", end: "final" }],
    },
  ],
  roles: managers(),
  rules: [],
  later: [],
});

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [{ id: ADA, name: "Ada Admin", email: "ada@compute.example", admin: true }]);
  await installApp(sql, COMPANY, { key: "budgets", id: "budgets", file: budgets(false) });
  await installApp(sql, COMPANY, { key: "bills", id: "bills", file: bills("budgets") });
  // Spent comes in a later version, as an Also change does.
  await installApp(sql, COMPANY, { key: "budgets", id: "budgets", file: budgets(true, "bills") });
});

const spentOf = async (id: string) =>
  Number((await asPerson(sql, COMPANY, ADA, NOW, (call) => listRows(call, "budgets", "budgets"))).find((r) => r.id === id)!.data.spent ?? 0);
const add = async (app: string, values: Record<string, unknown>) => (await write(sql, as, [{ kind: "add", app, sheet: app, values }])).rows[0]!;
const bill = (supplier: string, amount: number, budget: string) => add("bills", { supplier, amount, budget });
const change = (row: string, values: Record<string, unknown>) => write(sql, as, [{ kind: "change", app: "bills", sheet: "bills", row, values }]);
const pay = async (row: string) => {
  await write(sql, as, [{ kind: "move", app: "bills", sheet: "bills", row, step: "approved" }]);
  await write(sql, as, [{ kind: "move", app: "bills", sheet: "bills", row, step: "paid" }]);
};

describe("a sum limited to steps, across capabilities", () => {
  it("adds up only the Paid bills that link to the budget", async () => {
    const eng = await add("budgets", { team: "Engineering", budget: 1_000_000 });
    expect(await spentOf(eng)).toBe(0);
    const a = await bill("Acme", 20_000, eng);
    const b = await bill("Birch", 5_000, eng);
    expect(await spentOf(eng)).toBe(0); // Received, not Paid
    await pay(a);
    expect(await spentOf(eng)).toBe(20_000);
    await pay(b);
    expect(await spentOf(eng)).toBe(25_000);
  });

  it("follows an edit, a move to another budget, and a delete", async () => {
    const ops = await add("budgets", { team: "Operations" });
    const sales = await add("budgets", { team: "Sales" });
    const c1 = await bill("Cedar", 10_000, ops);
    await pay(c1);
    expect(await spentOf(ops)).toBe(10_000);
    await change(c1, { amount: 12_500 });
    expect(await spentOf(ops)).toBe(12_500);
    // Moved to another budget: both are worked out again.
    await change(c1, { budget: sales });
    expect(await spentOf(ops)).toBe(0);
    expect(await spentOf(sales)).toBe(12_500);
    await write(sql, as, [{ kind: "delete", app: "bills", sheet: "bills", row: c1 }]);
    expect(await spentOf(sales)).toBe(0);
  });

  it("gives the same totals when the same writes run again", async () => {
    const run = async (team: string) => {
      const b = await add("budgets", { team });
      for (const [s, n] of [["X", 300], ["Y", 700], ["Z", 1_100]] as const) {
        const id = await bill(s, n, b);
        if (s !== "Y") await pay(id);
      }
      return spentOf(b);
    };
    expect(await run("One")).toBe(1_400);
    expect(await run("Two")).toBe(1_400);
  });

  it("refuses a step the summed sheet doesn't have, and a link that doesn't point here", async () => {
    const others = new Map([["bills", bills("budgets")]]);
    const wrong = (sum: object) => {
      const f = budgets(true, "bills");
      f.sheets[0]!.columns[2] = { id: "spent", name: "Spent", type: "computed", result: "money", expr: { sumOf: { capability: "bills", sheet: "bills", column: "amount", ...sum } } };
      return validateFile(f, { selfId: "budgets", others });
    };
    expect(wrong({ by: "budget", steps: ["paid"] }).ok).toBe(true);
    expect(wrong({ by: "budget", steps: ["settled"] })).toEqual({ ok: false, errors: ["Budgets sheet › Spent: Bills has no step “settled” to add up at."] });
    expect(wrong({ by: "supplier", steps: ["paid"] })).toEqual({ ok: false, errors: ["Budgets sheet › Spent: Bills has no link to Budgets called “supplier”."] });
  });
});

// G3: a column is worked out no earlier than the columns it reads, so one built on a column that reads other rows
// or today is worked out when read, after it, never stored empty.
describe("when each computed column is worked out", () => {
  it("follows what it reads", () => {
    const sheet = {
      id: "cards",
      name: "Cards",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text" },
        { id: "fee", name: "Fee", type: "money" },
        { id: "double", name: "Double", type: "computed", result: "money", expr: { op: "mul", args: [{ col: "fee" }, 2] } },
        { id: "left", name: "Days left", type: "computed", result: "days", expr: { op: "days_until", args: ["2027-01-10"] } },
        { id: "half_left", name: "Half", type: "computed", result: "days", expr: { op: "div", args: [{ col: "left" }, 2] } },
        { id: "owner", name: "Owner's", type: "computed", result: "text", expr: { col: "name", via: "parent" } },
        { id: "both", name: "Both", type: "computed", result: "text", expr: { op: "if", args: [{ op: "gt", args: [{ col: "half_left" }, 0] }, { col: "owner" }, "none"] } },
      ],
    } as unknown as Parameters<typeof workedOut>[0];
    expect(Object.fromEntries(workedOut(sheet))).toEqual({ double: "stored", left: "today", half_left: "today", owner: "other", both: "other" });
  });
});
