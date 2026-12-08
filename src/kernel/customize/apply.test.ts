import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../../appfile/file.ts";
import { contractsFile, PEOPLE } from "../../../test/fixtures.ts";
import { connect } from "../../db.ts";
import { schemaFor } from "../../tables/apply.ts";
import { installApp, setupCompany } from "../company.ts";
import { eventsOf } from "../events.ts";
import { undo, write, type Ctx } from "../write.ts";
import { applyCustomize, previewCustomize } from "./apply.ts";
import type { Change } from "./changes.ts";
import { keptName, linkInstead, movesOf } from "./link-instead.ts";
import { checkCustomize } from "./check.ts";

// Customize's preview and Apply over real tables (Bike 1's apply, move and N1 tests): a typed customer turned into a
// link to Customers, previewed with every row and refused while one can't be matched; applied as one change set
// that keeps what was typed; undone back to the earlier version. And what today's rows allow (N1).
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-customize";
const S = schemaFor(COMPANY);
const WADE = PEOPLE.wade;
const MAYA = "00000000-0000-4000-8000-0000000000c3";
const as = (person: string): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-10-27", now: new Date("2026-10-27T15:00:00Z") });

const customersFile = (wade: string): CapabilityFile => ({
  name: "Customers",
  icon: "building-2",
  sheets: [{ id: "customers", name: "Customers", kind: "list", row: { one: "customer", many: "customers" }, titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text", required: true }] }],
  roles: [{ id: "managers", name: "Customer managers", members: { kind: "people", people: [wade] }, can: ["see", "add", "edit", "delete", "customize"], scope: "all" }],
  rules: [],
  later: [],
});
const contracts = () => {
  const f = contractsFile([WADE]);
  f.sheets[0]!.row = { one: "contract", many: "contracts" };
  f.sheets[0]!.columns.push({ id: "tier", name: "Tier", type: "choice", options: [{ id: "small", name: "Small" }, { id: "large", name: "Large" }] });
  return f;
};
const link: Change = { kind: "link_column", sheet: "contracts", column: "customer", to: { capability: "customers", sheet: "customers" } };
const version = async (app: string) => (await sql.unsafe(`select version from ${S}.apps where id = $1`, [app]))[0]!.version as number;
const rowsOf = (table: string) => sql.unsafe(`select * from ${S}.${table} order by __seq`);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: WADE, name: "Wade Admin", email: "wade@c.example", admin: true },
    { id: MAYA, name: "Maya Chen", email: "maya@c.example" },
  ]);
  await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: contracts() });
  await installApp(sql, COMPANY, { key: "customers", id: "customers", file: customersFile(WADE) });
  for (const name of ["Northwind", "acme  health", "Pinecone Labs"]) await write(sql, as(WADE), [{ kind: "add", app: "customers", sheet: "customers", values: { name } }]);
  for (const [customer, tier] of [["Northwind", "large"], ["Acme Health", "small"], ["Pinecone Labs", "large"], ["Quill Media", null]] as const)
    await write(sql, as(WADE), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer, value: 1_000_000, ...(tier ? { tier } : {}) } }]);
});

describe("the file change", () => {
  it("puts a link in the typed column's place, name and title, and keeps the typed column read only", () => {
    const before = contracts();
    const after = linkInstead(before, { sheet: "contracts", column: "customer", to: { capability: "customers", sheet: "customers" } });
    const sheet = after.sheets[0]!;
    const link = sheet.columns[0]!;
    expect(link).toMatchObject({ name: "Customer", type: "link", required: true, link: { capability: "customers", sheet: "customers" } });
    expect(sheet.columns.at(-1)).toEqual({ id: "customer", name: keptName("Customer"), type: "text", replacedBy: link.id });
    expect(sheet.titleColumn).toBe(link.id);
    expect(movesOf("contracts", before, after)).toEqual([{ capabilityId: "contracts", sheet: "contracts", from: "customer", to: link.id }]);
    expect(movesOf("contracts", after, after)).toEqual([]);
    expect(before.sheets[0]!.columns[0]!.name).toBe("Customer");
  });

  it("only turns typed text into a link", () => {
    expect(() => linkInstead(contracts(), { sheet: "contracts", column: "value", to: { capability: "customers", sheet: "customers" } })).toThrow("isn't typed text");
  });
});

describe("Customer becomes a link to Customers", () => {
  it("can't be applied while one contract's customer isn't in Customers, and lists it", async () => {
    const p = await previewCustomize(sql, as(WADE), "contracts", [link]);
    expect(p.problems).toEqual([]);
    expect(p.moves[0]).toMatchObject({ capability: "Customer contracts", sheet: "Contracts", column: "Customer", kept: keptName("Customer"), target: "Customers", rows: 4, created: [], empty: 0 });
    expect(p.moves[0]!.linked).toHaveLength(3);
    expect(p.moves[0]!.cantMap).toEqual([{ row: "Quill Media", value: "Quill Media", why: "No customer is called “Quill Media”." }]);
    expect(p.moves[0]!.linked.find((l) => l.value === "Acme Health")!.toName).toBe("acme  health");
    await expect(applyCustomize(sql, as(WADE), "contracts", [link], { basedOn: 1 })).rejects.toThrow("1 contract can't be linked to Customers, so nothing was moved.");
    expect(await version("contracts")).toBe(1);
  });

  it("is for admins only, in the kernel, and the preview leaves nothing behind", async () => {
    await expect(previewCustomize(sql, as(MAYA), "contracts", [link])).rejects.toThrow("Only an admin");
    await expect(applyCustomize(sql, as(MAYA), "contracts", [link], { basedOn: 1 })).rejects.toThrow("Only an admin");
    const cols = await sql.unsafe(`select column_name from information_schema.columns where table_schema = $1 and table_name = 'contracts__contracts'`, [S]);
    expect(cols.map((c) => c.column_name)).not.toContain("customer_2");
  });

  it("can't link a name two customers share", async () => {
    await write(sql, as(WADE), [{ kind: "add", app: "customers", sheet: "customers", values: { name: "Quill Media" } }]);
    const twin = await write(sql, as(WADE), [{ kind: "add", app: "customers", sheet: "customers", values: { name: " NORTHWIND " } }]);
    const p = await previewCustomize(sql, as(WADE), "contracts", [link]);
    expect(p.moves[0]!.cantMap).toEqual([{ row: "Northwind", value: "Northwind", why: "2 customers are called “Northwind”." }]);
    await write(sql, as(WADE), [{ kind: "delete", app: "customers", sheet: "customers", row: twin.rows[0]! }]);
  });

  it("previews the same thing twice from the same rows", async () => {
    const a = await previewCustomize(sql, as(WADE), "contracts", [link]);
    const b = await previewCustomize(sql, as(WADE), "contracts", [link]);
    expect(a.moves).toEqual(b.moves);
    expect(a.moves[0]!.cantMap).toEqual([]);
  });

  it("moves every contract in one change set, keeps what was typed, and says so; the typed column stays read only", async () => {
    const before = await rowsOf("contracts__contracts");
    const { changeSet, version: v } = await applyCustomize(sql, as(WADE), "contracts", [link], { basedOn: 1, words: ["Customer becomes a link to Customers"] });
    expect(v).toBe(2);
    const names = new Map((await rowsOf("customers__customers")).map((r) => [r.__id, String(r.name).trim().toLowerCase().replace(/\s+/g, " ")]));
    const after = await rowsOf("contracts__contracts");
    for (const r of after) {
      expect(r.customer).toBe(before.find((b) => b.__id === r.__id)!.customer);
      expect(names.get(r.customer_2)).toBe(String(r.customer).toLowerCase());
    }
    const changes = await sql.unsafe(`select count(*)::int as n from ${S}.changes where change_set = $1`, [changeSet]);
    expect(changes[0]!.n).toBe(4);
    const [saved] = (await eventsOf(sql, COMPANY, { event: ["customize.saved"] })).slice(-1);
    expect(saved!.details).toMatchObject({ version: 2, changeSet, changes: "Customer becomes a link to Customers" });
    await expect(write(sql, as(WADE), [{ kind: "change", app: "contracts", sheet: "contracts", row: String(after[0]!.__id), values: { customer: "Renamed" } }])).rejects.toThrow("Customer, as typed is kept from before and can't be changed.");
  });

  it("refuses an Apply from a preview made before the change", async () => {
    await expect(applyCustomize(sql, as(WADE), "contracts", [{ kind: "rename", name: "Contracts" }], { basedOn: 1 })).rejects.toThrow("has changed since this preview");
  });

  it("is undone like any change: the links are cleared and the earlier version is back", async () => {
    const [set] = await sql.unsafe(`select change_set from ${S}.app_changes where app = 'contracts' and to_version = 2`);
    await undo(sql, as(WADE), set!.change_set);
    expect(await version("contracts")).toBe(3);
    const [file] = await sql.unsafe(`select file from ${S}.app_versions where app = 'contracts' and version = 3`);
    expect(file!.file.sheets[0].titleColumn).toBe("customer");
    // The link held nothing once undone, so its column is gone; what was typed is as it was.
    expect((await rowsOf("contracts__contracts")).map((r) => ["customer_2" in r, r.customer])).toEqual([[false, "Northwind"], [false, "Acme Health"], [false, "Pinecone Labs"], [false, "Quill Media"]]);
  });
});

// Bike 1's move test, on the kernel's check that both preview and Apply run: once moved, the kept column stays kept
// and the link stays pointed where it is.
describe("Customer contracts: Customer becomes a link to Customers", () => {
  it("never lets a later change drop the kept column or point the link elsewhere", () => {
    const moved = linkInstead(contracts(), { sheet: "contracts", column: "customer", to: { capability: "customers", sheet: "customers" } });
    const before = new Map([["contracts", moved], ["customers", customersFile(WADE)]]);
    const problems = (after: CapabilityFile) => checkCustomize(before, new Map([["contracts", after]]), new Set([WADE]), new Map()).join(" ");
    const dropped = structuredClone(moved);
    delete dropped.sheets[0]!.columns.find((c) => c.id === "customer")!.replacedBy;
    expect(problems(dropped)).toContain("Customer, as typed is kept from before and stays as it is.");
    const elsewhere = structuredClone(moved);
    elsewhere.sheets[0]!.columns.find((c) => c.id === moved.sheets[0]!.titleColumn)!.link = { sheet: "renewals" };
    expect(problems(elsewhere)).toContain("would point somewhere else");
  });
});

describe("a link to a sheet added in the same change", () => {
  it("adds one row per name, then links each contract to it", async () => {
    const changes: Change[] = [
      { kind: "add_sheet", sheet: { id: "accounts", name: "Accounts", kind: "list", row: { one: "account", many: "accounts" }, titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text", required: true }] } },
      { kind: "link_column", sheet: "contracts", column: "customer", to: { sheet: "accounts" } },
    ];
    const p = await previewCustomize(sql, as(WADE), "contracts", changes);
    expect(p.problems).toEqual([]);
    expect(p.moves[0]).toMatchObject({ rows: 4, created: ["Northwind", "Acme Health", "Pinecone Labs", "Quill Media"], cantMap: [] });
    await applyCustomize(sql, as(WADE), "contracts", changes, { basedOn: 3 });
    const made = await rowsOf("contracts__accounts");
    expect(made.map((r) => r.name)).toEqual(["Northwind", "Acme Health", "Pinecone Labs", "Quill Media"]);
  });
});

describe("what today's rows allow (N1)", () => {
  it("adds a choice and makes a question optional; refuses a choice in use, and required with empty rows, with how many", async () => {
    const v = await version("contracts");
    const p = await previewCustomize(sql, as(WADE), "contracts", [
      { kind: "remove_choices", sheet: "contracts", column: "tier", choices: ["large"] },
      { kind: "set_required", sheet: "contracts", column: "tier", required: true },
    ]);
    expect(p.problems).toEqual(expect.arrayContaining([
      "2 contracts have “Large” in Tier, so it can't be removed while they do. Change those first, or rename the choice.",
      "1 contract has no Tier, so it can't be required yet. Fill it in first.",
    ]));
    const added = await applyCustomize(sql, as(WADE), "contracts", [{ kind: "add_choices", sheet: "contracts", column: "tier", choices: [{ id: "mid", name: "Mid" }] }], { basedOn: v });
    expect(added.version).toBe(v + 1);
  });

  it("makes a choice plain text after its preview: each row's choice written as its name, the choice kept read only", async () => {
    const v = await version("contracts");
    const change: Change = { kind: "choice_as_text", sheet: "contracts", column: "tier" };
    const p = await previewCustomize(sql, as(WADE), "contracts", [change]);
    expect(p.moves[0]).toMatchObject({ as: "text", rows: 4, empty: 1, cantMap: [] });
    await applyCustomize(sql, as(WADE), "contracts", [change], { basedOn: v });
    const rows = await rowsOf("contracts__contracts");
    expect(rows.map((r) => r.tier_2)).toEqual(["Large", "Small", "Large", null]);
    expect(rows.map((r) => r.tier)).toEqual(["large", "small", "large", null]);
  });

  it("on a sheet with no rows, changes a question's type and removes a step", async () => {
    const v = await version("contracts");
    const changes: Change[] = [{ kind: "set_type", sheet: "accounts", column: "name", type: "email" }];
    await sql.unsafe(`delete from ${S}.contracts__contracts`);
    await sql.unsafe(`delete from ${S}.contracts__accounts`);
    const p = await previewCustomize(sql, as(WADE), "contracts", [...changes, { kind: "remove_step", sheet: "contracts", step: "legal" }]);
    expect(p.problems).toEqual([]);
    await applyCustomize(sql, as(WADE), "contracts", [...changes, { kind: "remove_step", sheet: "contracts", step: "legal" }], { basedOn: v });
    expect(await version("contracts")).toBe(v + 1);
  });
});

describe("removing a rule (decided Dec 6)", () => {
  it("is a change of its own that moves no rows, and undoing it brings the rule back", async () => {
    const f = contractsFile([WADE]);
    f.name = "Signed contracts";
    f.rules = [{ id: "signed_active", text: "When a contract is signed, move it on to Active.", reading: { when: "a contract is signed", then: "move it on to Active" }, trigger: { kind: "enters_step", sheet: "contracts", step: "signed" }, actions: [{ kind: "move_to_step", step: "active" }], enabled: true }];
    await installApp(sql, COMPANY, { key: "signed", id: "signed", file: f });
    const p = await previewCustomize(sql, as(WADE), "signed", [{ kind: "remove_rule", rule: "signed_active" }]);
    expect(p.problems).toEqual([]);
    expect(p.moves).toEqual([]);
    const done = await applyCustomize(sql, as(WADE), "signed", [{ kind: "remove_rule", rule: "signed_active" }], { basedOn: 1 });
    const n = await sql.unsafe(`select count(*)::int as n from ${S}.changes where change_set = $1`, [done.changeSet]);
    expect(n[0]!.n).toBe(0);
    await undo(sql, as(WADE), done.changeSet);
    const [back] = await sql.unsafe(`select v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where a.id = 'signed'`);
    expect(back!.file.rules.map((r: { id: string }) => r.id)).toEqual(["signed_active"]);
    await expect(previewCustomize(sql, as(WADE), "signed", [{ kind: "remove_rule", rule: "nope" }])).rejects.toThrow("Signed contracts has no rule “nope”.");
  });
});
