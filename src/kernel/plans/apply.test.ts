import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedFernwood } from "../../../test/fernwood-db.ts";
import type { CapabilityFile } from "../../appfile/file.ts";
import { connect } from "../../db.ts";
import { schemaFor } from "../../tables/apply.ts";
import { installApp } from "../company.ts";
import { eventsOf } from "../events.ts";
import { asPerson, findRow, listRows } from "../reads.ts";
import { write, type Ctx, type Op } from "../write.ts";
import { applyPlan, type Apply } from "./apply.ts";
import { planContext } from "./context.ts";
import type { DraftAlsoChange, DraftCapability } from "./draft.ts";
import { alsoChanges, billRules, bills, col, contractRules, contracts, J } from "./fixtures.ts";
import { checkPlan, type PlanInput } from "./plan.ts";

// Create: a checked plan applied as one change set (5h, 5j), on a Fernwood without Customer contracts. From Bike 1's
// server/kernel/changesets.test.ts. In Freewheel the change set holds every row it adds or moves; the apps it adds
// to are listed with it (app_changes), and the Audit log's entries name it and the chat.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-plan-apply";
const S = `"${schemaFor(C)}"`;
const NOW = new Date("2026-08-12T15:00:00Z");
let ids: Map<string, string>;
let apps: Map<string, string>;

const ctx = (n: string): Ctx => ({ company: C, person: ids.get(n)!, way: "screen", today: "2026-08-12", now: NOW });
const apply = (n: string, a: Omit<Apply, "email">) => sql.begin((tx) => applyPlan(tx, ctx(n), { ...a, email: false }));
const read = <T>(n: string, fn: Parameters<typeof asPerson<T>>[4]) => asPerson<T>(sql, C, ids.get(n)!, NOW, fn);
const rows = (n: string, app: string, sheet: string) => read(n, (call) => listRows(call, app, sheet));
const row = (n: string, id: string) => read(n, async (call) => (await findRow(call, id, call.setup.apps)).row);
const one = async (n: string, op: Op) => (await write(sql, ctx(n), [op])).rows[0]!;
const fileOf = async (id: string) => (await sql.unsafe<{ file: CapabilityFile; version: number }[]>(`select v.file, a.version from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where a.id = $1`, [id]))[0];
const appNamed = async (name: string) => (await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).find((a) => a.file.name === name)?.id;

// The plan checked against the company as Wade sees it now.
const checked = (input: PlanInput, newId: string) =>
  read("wade", async (call) => {
    const pc = await planContext(call);
    return checkPlan(input, { newId, files: pc.files, people: pc.peopleByEmail, companyRules: pc.companyRules });
  });

beforeAll(async () => {
  ({ ids, apps } = await seedFernwood(sql, C, { contracts: false }));
});

describe("Create, as one change set", () => {
  const contractsId = crypto.randomUUID();
  let contractsKey: string;

  it("creates Customer contracts with its imported rows; the Audit log points to the change set and the chat", async () => {
    const chatId = crypto.randomUUID();
    const plan = await checked({ capability: contracts, rules: contractRules, alsoChanges: [] }, contractsId);
    const r = (customer: string, value: number, owner: string, status: string) => ({ values: { customer, value_a_year: value, start: "2026-03-01", owner: ids.get(owner), status } });
    const out = await apply("wade", { plan, newId: contractsId, chatId, changes: new Map(), imports: [{ sheetId: "contracts", fileName: "contracts.csv", rows: [r("Northwind", 3_840_000, "krishna", "active"), r("Kova", 1_200_000, "rita", "signed")] }] });
    expect(out.app).toBe(contractsId);
    contractsKey = out.key;
    const list = await rows("wade", contractsId, "contracts");
    expect(list.map((x) => [x.data.customer, x.data.status, x.data.renews_on])).toEqual([["Northwind", "active", "2027-03-01"], ["Kova", "signed", "2027-03-01"]]);
    const changes = await sql.unsafe(`select op, app from ${S}.changes where change_set = $1 order by n`, [out.changeSet]);
    expect([...changes]).toEqual([{ op: "add", app: out.key }, { op: "add", app: out.key }]);
    const entries = (await eventsOf(sql, C, { chat: chatId })).filter((e) => e.details.changeSet === out.changeSet || e.event === "import.done");
    expect(entries.map((e) => [e.event, e.chat])).toEqual([["capability.created", chatId], ["import.done", chatId]]);
    expect(entries[0]!.details).toMatchObject({ version: 1, changeSet: out.changeSet, source: "plan" });
    expect(entries[1]!.details).toEqual({ file: "contracts.csv", rows: 2, changeSet: out.changeSet });
  });

  it("is refused when it is created twice", async () => {
    const plan = await checked({ capability: { ...contracts, name: "Contracts again" }, rules: [], alsoChanges: [] }, contractsId);
    await expect(apply("wade", { plan, newId: contractsId, chatId: crypto.randomUUID(), changes: new Map() })).rejects.toThrow("Contracts again has already been created.");
  });

  it("creates Supplier bills with its 3 Also changes in Spend and Tools and budgets, and the rules then work across them", async () => {
    const [spendId, toolsId] = [apps.get("Spend")!, apps.get("Tools and budgets")!];
    // A budget that exists before Create: its new Spent is worked out in the same change set.
    const eng = await one("wade", { kind: "add", app: toolsId, sheet: "budgets", values: { team: "engineering", quarter: "Q4", budget: 5_000_000 } });
    const billsId = crypto.randomUUID();
    const plan = await checked({ capability: bills, rules: billRules, alsoChanges }, billsId);
    expect(plan.problems).toEqual([]);
    const changes = new Map([[spendId, ["Add a Received quantity column", "Add a Billed step after Received"]], [toolsId, ["Add a Spent column next to each budget"]]]);
    const out = await apply("wade", { plan, newId: billsId, chatId: crypto.randomUUID(), changes });

    const listed = await sql.unsafe<{ app: string }[]>(`select app from ${S}.app_changes where change_set = $1`, [out.changeSet]);
    expect(listed.map((x) => x.app).sort()).toEqual([spendId, toolsId].sort());
    const applied = (await eventsOf(sql, C, { event: ["changeset.applied"] })).filter((e) => e.details.changeSet === out.changeSet);
    expect(applied.find((e) => e.app === spendId)!.details).toMatchObject({ changes: "Add a Received quantity column; Add a Billed step after Received" });
    expect((await row("wade", eng)).data.spent).toBe(0);
    expect((await fileOf(spendId))!.version).toBe(2);

    // A purchase Wade asked for, approved, ordered and received by Krishna; its bill is matched, then paid.
    const po = await one("wade", { kind: "add", app: spendId, sheet: "purchases", values: { what: "Laptops", team: "engineering" } });
    await write(sql, ctx("wade"), [{ kind: "add", app: spendId, sheet: "purchase_lines", parent: po, values: { item: "Laptop", quantity: 2, unit_price: 150_000 } }]);
    for (const step of ["approved", "ordered", "received"]) await write(sql, ctx("krishna"), [{ kind: "move", app: spendId, sheet: "purchases", row: po, step }]);
    const bill = await one("lena", { kind: "add", app: billsId, sheet: "bills", values: { supplier: "Acme", bill_number: "INV-1", amount: 301_000, purchase: po, budget: eng } });
    expect((await row("lena", bill)).data.status).toBe("matched"); // within 2% of $3,000
    await write(sql, ctx("lena"), [{ kind: "move", app: billsId, sheet: "bills", row: bill, step: "approved" }]);
    await write(sql, ctx("lena"), [{ kind: "move", app: billsId, sheet: "bills", row: bill, step: "paid" }]);
    expect((await row("wade", po)).data.status).toBe("billed");
    expect((await row("wade", eng)).data.spent).toBe(301_000);
  });

  it("applies a plan whose parts read each other: a new app adds up rows by a link its Also change adds", async () => {
    const accountsId = crypto.randomUUID();
    const accounts: DraftCapability = {
      name: "Accounts", icon: "building-2",
      sheets: [{ name: "Accounts", kind: "list", parent_sheet: null, title_column: "Name", row_one: "account", row_many: "accounts", add_action: null, steps: [],
        columns: [col("Name", "text", { required: true }), col("Contract total", "computed", { result: "money", formula: J({ sumOf: { capability: "Customer contracts", sheet: "Contracts", column: "Value a year", by: "Account" } }) })] }],
      roles: [{ name: "Account managers", people: ["wade@fernwood.dev"], person_column: null, everyone: false, can: ["see", "add", "edit"], scope: "all", scope_columns: [], sheets: null }],
      later: [],
    };
    const link: DraftAlsoChange = { capability: "Customer contracts", sheet: "Contracts", change: "Add an Account column", reason: "So each contract points at its account", kind: "add",
      edits: [{ kind: "add_column", sheet: "Contracts", column: col("Account", "link", { link: { capability: "Accounts", sheet: "Accounts" } }), step: null, after: null, role: null, person: null, link: null }] };
    const plan = await checked({ capability: accounts, rules: [], alsoChanges: [link] }, accountsId);
    expect(plan.problems).toEqual([]);
    await apply("wade", { plan, newId: accountsId, chatId: crypto.randomUUID(), changes: new Map() });
    const acme = await one("wade", { kind: "add", app: accountsId, sheet: "accounts", values: { name: "Northwind" } });
    const nw = (await rows("wade", contractsId, "contracts")).find((x) => x.data.customer === "Northwind")!;
    await write(sql, ctx("wade"), [{ kind: "change", app: contractsId, sheet: "contracts", row: nw.id, values: { account: acme } }]);
    expect((await row("wade", acme)).data.contract_total).toBe(3_840_000);
  });

  it("creates Customers from the names typed on contracts and links each contract to its customer (5l, M27)", async () => {
    const customersId = crypto.randomUUID();
    const customers: DraftCapability = {
      name: "Customers", icon: "building-2",
      sheets: [{ name: "Customers", kind: "list", parent_sheet: null, title_column: "Name", row_one: "customer", row_many: "customers", add_action: null, steps: [],
        columns: [col("Name", "text", { required: true }), col("Yearly value", "computed", { result: "money", formula: J({ sumOf: { capability: "Customer contracts", sheet: "Contracts", column: "Value a year", by: "Customer" } }) })] }],
      roles: [{ name: "Customer managers", people: ["wade@fernwood.dev"], person_column: null, everyone: false, can: ["see", "add", "edit"], scope: "all", scope_columns: [], sheets: null }],
      later: [],
    };
    const move: DraftAlsoChange = { capability: "Customer contracts", sheet: "Contracts", change: "Turn each contract's typed customer into a link to its row in Customers", reason: "So a customer shows all its contracts", kind: "restructure",
      edits: [{ kind: "link_column", sheet: "Contracts", column: null, step: null, after: null, role: null, person: null, link: { column: "Customer", to_capability: "Customers", to_sheet: "Customers" } }] };
    const plan = await checked({ capability: customers, rules: [], alsoChanges: [move] }, customersId);
    expect(plan.problems).toEqual([]);
    expect(plan.restructures).toEqual([]);
    const typed = (await rows("wade", contractsId, "contracts")).map((x) => x.data.customer);
    const out = await apply("wade", { plan, newId: customersId, chatId: crypto.randomUUID(), changes: new Map([[contractsId, [move.change]]]) });
    const made = await rows("wade", customersId, "customers");
    expect(made.map((x) => x.data.name)).toEqual(["Northwind", "Kova"]);
    expect(made.find((x) => x.data.name === "Northwind")!.data.yearly_value).toBe(3_840_000);
    const linkId = (await fileOf(contractsId))!.file.sheets[0]!.titleColumn;
    const now = await rows("wade", contractsId, "contracts");
    expect(now.map((x) => x.data.customer)).toEqual(typed); // kept as typed
    expect(now.map((x) => made.find((m) => m.id === x.data[linkId])?.data.name)).toEqual(typed);
    // The move is in the change set, row by row: the customers added and each contract linked.
    const changes = await sql.unsafe<{ op: string; app: string }[]>(`select op, app from ${S}.changes where change_set = $1 order by n`, [out.changeSet]);
    expect(changes.map((x) => [x.op, x.app])).toEqual([["add", out.key], ["add", out.key], ["change", contractsKey], ["change", contractsKey]]);
    const events = (await eventsOf(sql, C)).filter((e) => e.details.changeSet === out.changeSet);
    expect(events.map((e) => e.event)).toEqual(["changeset.applied", "capability.created"]);
  });

  it("saves nothing when an app it adds to changed after the plan was made", async () => {
    const spendId = apps.get("Spend")!;
    const newId = crypto.randomUUID();
    const note = { ...alsoChanges[0]!, change: "Add a Bill note column", edits: [{ ...alsoChanges[0]!.edits[0]!, column: col("Bill note", "text") }] };
    const plan = await checked({ capability: { ...bills, name: "Bills two" }, rules: [], alsoChanges: [note] }, newId);
    expect(plan.problems).toEqual([]);
    const now = (await fileOf(spendId))!;
    await installApp(sql, C, { key: "spend", id: spendId, file: { ...now.file, description: "Changed meanwhile" } }, ids.get("wade")!);
    await expect(apply("wade", { plan, newId, chatId: crypto.randomUUID(), changes: new Map() })).rejects.toThrow("Spend has changed since this plan was made. Reply to make the plan again.");
    expect(await appNamed("Bills two")).toBeUndefined();
  });

  it("refuses a plan that still has problems, and admins only", async () => {
    const plan = await checked({ capability: { ...contracts, name: "Spend" }, rules: [], alsoChanges: [] }, crypto.randomUUID());
    await expect(apply("wade", { plan, newId: crypto.randomUUID(), chatId: crypto.randomUUID(), changes: new Map() })).rejects.toThrow("There is already an app called Spend.");
    const ok = await checked({ capability: { ...contracts, name: "Maya's contracts" }, rules: [], alsoChanges: [] }, crypto.randomUUID());
    await expect(apply("maya", { plan: ok, newId: crypto.randomUUID(), chatId: crypto.randomUUID(), changes: new Map() })).rejects.toThrow("Only admins can do that.");
  });

  it("refuses a data move it can't do, and an app the admin can't change", async () => {
    const plan = await checked({ capability: { ...contracts, name: "Moves" }, rules: [], alsoChanges: [] }, crypto.randomUUID());
    const restructure: DraftAlsoChange = { capability: "Spend", sheet: "Purchases", change: "Split each purchase in two", reason: "", kind: "restructure", edits: [] };
    await expect(apply("wade", { plan: { ...plan, restructures: [restructure] }, newId: crypto.randomUUID(), chatId: null, changes: new Map() })).rejects.toThrow("One change moves data in a way Bike can't do yet.");
    const spendId = apps.get("Spend")!;
    const f = (await fileOf(spendId))!.file;
    const hidden = { ...plan, edited: new Map([[crypto.randomUUID(), { before: f, after: f }], [spendId, { before: f, after: f }]]) };
    await expect(apply("wade", { plan: hidden, newId: crypto.randomUUID(), chatId: null, changes: new Map() })).rejects.toThrow("The plan changes an app you can't change.");
  });
});
