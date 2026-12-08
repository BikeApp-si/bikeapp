import { afterAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { companyRules, saveCompanyRules } from "./company-rules.ts";
import { runDateRules } from "./dates.ts";
import { write, type Ctx } from "./write.ts";

// Ported from Bike 1's tests/company-rules.test.ts: one policy applied across apps, run by the kernel like each app's
// own rules; checked when saved (admins only, each part against its app, no circles); the same writes give the same
// result. (Waiting on me's list comes later in F5; deleting an app, with the parts of company rules on it, with F11.)

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ID = { wade: "00000000-0000-4000-8000-0000000000a1", lena: "00000000-0000-4000-8000-0000000000a2", maya: "00000000-0000-4000-8000-0000000000a3" };
const SPEND = "10000000-0000-4000-8000-000000000001";
const CONTRACTS = "10000000-0000-4000-8000-000000000002";
const SAVED = new Date("2026-10-20T15:00:00Z");

const spend: CapabilityFile = {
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
        { id: "who", name: "Who", type: "person", required: true, default: { kind: "creator" } },
        { id: "amount", name: "Amount", type: "money" },
        { id: "date", name: "Date", type: "date" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "needs_receipt", name: "Needs a receipt", start: true }, { id: "paid", name: "Paid", end: "final" }],
    },
  ],
  roles: [
    { id: "finance", name: "Finance", members: { kind: "people", people: [ID.lena] }, can: ["see", "add", "edit", "delete", "move_steps"], scope: "all" },
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit"], scope: "own", scopeColumns: { expenses: { column: "who" } } },
  ],
  rules: [],
  later: [],
};

const contracts: CapabilityFile = {
  name: "Customer contracts",
  icon: "file-text",
  sheets: [
    {
      id: "contracts",
      name: "Contracts",
      kind: "list",
      titleColumn: "customer",
      columns: [
        { id: "customer", name: "Customer", type: "text", required: true },
        { id: "value", name: "Value", type: "money" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "draft", name: "Draft", start: true }, { id: "signed", name: "Signed", end: "final" }],
    },
  ],
  roles: [{ id: "managers", name: "Contract managers", members: { kind: "people", people: [ID.wade] }, can: ["see", "add", "edit", "delete", "move_steps"], scope: "all" }],
  rules: [],
  later: [],
};

// "Expenses and contracts over $10,000 need Lena's approval", on Spend's expenses and Customer contracts.
const bigSpend = () => [
  {
    id: "big_spend",
    text: "Expenses and contracts over $10,000 need Lena's approval.",
    reading: { when: "An expense or a contract over $10,000 is added", then: "It waits on Lena to approve it" },
    enabled: true,
    applications: [
      { id: "expenses", capabilityId: SPEND, trigger: { kind: "row_created", sheet: "expenses" }, condition: { op: "gt", args: [{ col: "amount" }, 1_000_000] }, actions: [{ kind: "ask_person", person: ID.lena, step: "needs_receipt", label: "Approve over $10,000" }] },
      { id: "contracts", capabilityId: CONTRACTS, trigger: { kind: "row_created", sheet: "contracts" }, condition: { op: "gt", args: [{ col: "value" }, 1_000_000] }, actions: [{ kind: "ask_person", person: ID.lena, step: "draft", label: "Approve over $10,000" }] },
    ],
  },
];

async function company(name: string) {
  await sql.unsafe(`drop schema if exists ${schemaFor(name)} cascade`);
  await setupCompany(sql, name, [
    { id: ID.wade, name: "Wade Admin", email: "wade@company-rules.example", admin: true },
    { id: ID.lena, name: "Lena Park", email: "lena@company-rules.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@company-rules.example" },
  ]);
  await installApp(sql, name, { key: "spend", id: SPEND, file: spend }, ID.wade, SAVED);
  await installApp(sql, name, { key: "contracts", id: CONTRACTS, file: contracts }, ID.wade, SAVED);
}
const as = (name: string, who: keyof typeof ID, now = new Date("2026-10-27T15:00:00Z")): Ctx => ({ company: name, person: ID[who], way: "screen", today: now.toISOString().slice(0, 10), now });
const add = async (name: string, who: keyof typeof ID, app: string, sheet: string, values: Record<string, unknown>, now?: Date) =>
  (await write(sql, as(name, who, now), [{ kind: "add", app, sheet, values }])).rows[0]!;
const waits = (name: string) => sql.unsafe<{ row_id: string; person: string; rule: string; label: string }[]>(`select row_id, person, rule, label from ${schemaFor(name)}.waits order by rule, created_at`);

describe("a company rule across two apps", () => {
  const C = "t-company-rules";
  it("is saved by an admin as version 1, and asks Lena about a big expense and a big contract, not a small one", async () => {
    await company(C);
    expect(await saveCompanyRules(sql, C, ID.wade, bigSpend())).toEqual({ version: 1 });
    expect((await companyRules(sql, C, ID.wade)).rules.map((r) => r.id)).toEqual(["big_spend"]);
    const big = await add(C, "maya", SPEND, "expenses", { what: "Conference sponsorship", amount: 1_250_000, date: "2026-10-27" });
    await add(C, "maya", SPEND, "expenses", { what: "Taxi", amount: 5_000, date: "2026-10-27" });
    const contract = await add(C, "wade", CONTRACTS, "contracts", { customer: "Big Co", value: 1_500_000 });
    expect((await waits(C)).map((w) => [w.row_id, w.person, w.rule, w.label])).toEqual([
      [contract, ID.lena, "company:big_spend/contracts", "Approve over $10,000"],
      [big, ID.lena, "company:big_spend/expenses", "Approve over $10,000"],
    ]);
    const runs = await sql.unsafe(`select rule, did from ${schemaFor(C)}.rule_runs order by rule`);
    expect([...runs]).toEqual([
      { rule: "company:big_spend/contracts", did: "asked Lena Park" },
      { rule: "company:big_spend/expenses", did: "asked Lena Park" },
    ]);
  });

  it("is admins' only: Maya can't save or read company rules", async () => {
    await expect(saveCompanyRules(sql, C, ID.maya, bigSpend())).rejects.toThrow("Only admins can do that.");
    await expect(companyRules(sql, C, ID.maya)).rejects.toThrow("Only admins can do that.");
  });

  it("refuses a part that doesn't fit its app, and saves nothing", async () => {
    const wrong = bigSpend();
    wrong[0]!.applications[0]!.condition = { op: "gt", args: [{ col: "no_such_column" }, 1] };
    await expect(saveCompanyRules(sql, C, ID.wade, wrong)).rejects.toThrow(/company rule/);
    await expect(saveCompanyRules(sql, C, ID.wade, [{ ...bigSpend()[0]!, id: "Big spend" }])).rejects.toThrow("The company rules aren't valid: Ids are lowercase letters, digits and _");
    expect((await companyRules(sql, C, ID.wade)).version).toBe(1);
  });

  it("refuses a loop through company rules, across apps", async () => {
    const loop = [
      {
        id: "ping_pong",
        text: "Each contract starts an expense, and each expense starts a contract.",
        reading: { when: "A contract or an expense is added", then: "The other is started" },
        enabled: true,
        applications: [
          { id: "contracts", capabilityId: CONTRACTS, trigger: { kind: "row_created", sheet: "contracts" }, actions: [{ kind: "create_row_in", target: { capability: SPEND, sheet: "expenses" }, map: { what: { col: "customer" } } }] },
          { id: "expenses", capabilityId: SPEND, trigger: { kind: "row_created", sheet: "expenses" }, actions: [{ kind: "create_row_in", target: { capability: CONTRACTS, sheet: "contracts" }, map: { customer: { col: "what" }, value: { col: "amount" } } }] },
        ],
      },
    ];
    await expect(saveCompanyRules(sql, C, ID.wade, loop)).rejects.toThrow();
    expect((await companyRules(sql, C, ID.wade)).version).toBe(1);
  });

  it("keeps an app's new version from breaking a company rule's part on it", async () => {
    const without = { ...spend, sheets: [{ ...spend.sheets[0]!, columns: spend.sheets[0]!.columns.filter((c) => c.id !== "amount") }] };
    await expect(installApp(sql, C, { key: "spend", id: SPEND, file: without }, ID.wade)).rejects.toThrow(/^The company rule “Expenses and contracts over \$10,000 need Lena's approval\.”/);
  });
});

describe("a company date rule", () => {
  it("runs once per row and date, and never for a date before it was saved", async () => {
    const C = "t-company-rules-d";
    await company(C);
    const before = await add(C, "wade", CONTRACTS, "contracts", { customer: "Before Co", value: 100_000 }, new Date("2026-10-26T15:00:00Z"));
    await saveCompanyRules(
      sql,
      C,
      ID.wade,
      [
        {
          id: "welcome",
          text: "Tell Lena about each new contract on the day it is added.",
          reading: { when: "The day a contract is added", then: "Lena is told" },
          enabled: true,
          applications: [{ id: "contracts", capabilityId: CONTRACTS, trigger: { kind: "date_reached", sheet: "contracts", from: "added", offsetDays: 0 }, actions: [{ kind: "notify", people: [ID.lena], message: "A new contract was added." }] }],
        },
      ],
      new Date("2026-10-27T12:00:00Z"),
    );
    const after = await add(C, "wade", CONTRACTS, "contracts", { customer: "After Co", value: 100_000 });
    for (let i = 0; i < 2; i++) await runDateRules(sql, C, new Date("2026-10-27T20:00:00Z"));
    const runs = await sql.unsafe(`select row_id from ${schemaFor(C)}.rule_runs where rule = 'company:welcome/contracts'`);
    expect(runs.map((r) => r.row_id)).toEqual([after]);
    expect(runs.map((r) => r.row_id)).not.toContain(before);
  });
});

describe("the same writes give the same result", () => {
  it("two companies with the same company rule and the same rows end up with the same waits and runs", async () => {
    const shape = async (name: string) => {
      await company(name);
      await saveCompanyRules(sql, name, ID.wade, bigSpend());
      await add(name, "maya", SPEND, "expenses", { what: "Conference sponsorship", amount: 1_250_000, date: "2026-10-27" });
      await add(name, "wade", CONTRACTS, "contracts", { customer: "Big Co", value: 1_500_000 });
      const ws = (await waits(name)).map((w) => [w.rule, w.label]);
      const ran = await sql.unsafe(`select rule, did from ${schemaFor(name)}.rule_runs r join ${schemaFor(name)}.change_sets c on c.id = r.change_set order by c.seq, r.n`);
      return { ws, ran: [...ran] };
    };
    const [a, b] = [await shape("t-company-rules-a"), await shape("t-company-rules-b")];
    expect(a).toEqual(b);
    expect(a.ws).toHaveLength(2);
  });
});
