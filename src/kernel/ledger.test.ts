import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Sheet } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { PEOPLE } from "../../test/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, KernelError, setupCompany } from "./company.ts";
import { importRows, write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/ledger.test.ts (M29), the stock moves: entries are only added. The kernel works
// out the balance after each entry and the balance on the row it counts toward in the same write, refuses any change
// or delete, reverses a wrong entry once, and keeps an account from going below the ledger's lowest balance.
// Not yet here: leave through a rule (F5), how a ledger reads (F7), its tutorial (F16).

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-ledger";
const S = schemaFor(COMPANY);
const ADA = PEOPLE.wade;
const MAYA = PEOPLE.krishna;
const as = (person: string): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-12-06" });

const moves: Sheet = {
  id: "moves",
  name: "Moves",
  kind: "ledger",
  ledger: { account: "item", amount: "qty", balance: "after", reverses: "reverses", min: 0 },
  titleColumn: "what",
  row: { one: "move", many: "moves" },
  columns: [
    { id: "what", name: "Move", type: "text", required: true },
    { id: "item", name: "Item", type: "link", link: { sheet: "items" }, required: true },
    { id: "qty", name: "Quantity", type: "number", required: true },
    { id: "after", name: "In stock after", type: "number" },
    { id: "reverses", name: "Reverses", type: "link", link: { sheet: "moves" } },
  ],
};
const stock: CapabilityFile = {
  name: "Stock",
  icon: "package",
  sheets: [
    {
      id: "items",
      name: "Items",
      kind: "list",
      titleColumn: "name",
      row: { one: "item", many: "items" },
      columns: [
        { id: "name", name: "Item", type: "text", required: true },
        { id: "stock", name: "In stock", type: "computed", result: "number", expr: { balanceOf: { sheet: "moves" } } },
      ],
    },
    moves,
  ],
  roles: [
    { id: "office", name: "Office", members: { kind: "people", people: [ADA] }, can: ["see", "add", "edit", "delete"], scope: "all" },
    { id: "staff", name: "Staff", members: { kind: "people", people: [MAYA] }, can: ["see"], scope: "all" },
  ],
  rules: [],
  later: [],
};

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ADA, name: "Ada", email: "ada@stock.example", admin: true },
    { id: MAYA, name: "Maya", email: "maya@stock.example" },
  ]);
  await installApp(sql, COMPANY, { key: "stock", id: "stock", file: stock });
});

const add = async (sheet: string, values: Record<string, unknown>, who = ADA) => (await write(sql, as(who), [{ kind: "add", app: "stock", sheet, values }])).rows[0]!;
const reverse = async (row: string, who = ADA) => (await write(sql, as(who), [{ kind: "reverse", app: "stock", sheet: "moves", row }])).rows[0]!;
const row = async (table: string, id: string) => (await sql.unsafe(`select * from ${S}.${table} where __id = $1`, [id]))[0]!;
const count = async () => Number((await sql.unsafe(`select count(*) as n from ${S}.stock__moves`))[0]!.n);
const refused = (p: Promise<unknown>) => p.then(() => "saved", (e: unknown) => (e instanceof KernelError ? e.message : Promise.reject(e)));

describe("stock moves", () => {
  let laptops: string;
  let bought: string;
  let given: string;

  beforeAll(async () => {
    laptops = await add("items", { name: "Laptops" });
    bought = await add("moves", { what: "Bought from the supplier", item: laptops, qty: 5 });
    given = await add("moves", { what: "Given to new starters", item: laptops, qty: -3 });
  });

  it("keeps the balance after each entry, and the item's balance, in the same save", async () => {
    expect(Number((await row("stock__moves", bought)).after)).toBe(5);
    expect(Number((await row("stock__moves", given)).after)).toBe(2);
    expect(Number((await row("stock__items", laptops)).stock)).toBe(2);
  });

  it("refuses a move below zero with a plain reason, writing nothing", async () => {
    const before = await count();
    expect(await refused(add("moves", { what: "Too many", item: laptops, qty: -3 }))).toBe("Laptops has 2, so 3 can't be taken.");
    expect(await count()).toBe(before);
    expect(Number((await row("stock__items", laptops)).stock)).toBe(2);
  });

  it("refuses it from an import too", async () => {
    expect(await refused(importRows(sql, as(ADA), "stock", "moves", [{ values: { what: "Old", item: laptops, qty: -9 } }]))).toBe("Row 1: Laptops has 2, so 9 can't be taken.");
  });

  it("never lets two moves at once take the same stock twice", async () => {
    const results = await Promise.all([1, 2].map(() => refused(add("moves", { what: "At once", item: laptops, qty: -2 }))));
    expect(results.sort()).toEqual(["Laptops has 0, so 2 can't be taken.", "saved"]);
    expect(Number((await row("stock__items", laptops)).stock)).toBe(0);
    await add("moves", { what: "Returned", item: laptops, qty: 2 });
  });

  it("refuses a change and a delete with the same plain reason", async () => {
    const reason = "Moves are only added. To correct one, reverse it.";
    expect(await refused(write(sql, as(ADA), [{ kind: "change", app: "stock", sheet: "moves", row: given, values: { qty: -1 } }]))).toBe(reason);
    expect(await refused(write(sql, as(ADA), [{ kind: "delete", app: "stock", sheet: "moves", row: given }]))).toBe(reason);
    expect(Number((await row("stock__moves", given)).qty)).toBe(-3);
  });

  it("refuses to delete an item that has moves", async () => {
    expect(await refused(write(sql, as(ADA), [{ kind: "delete", app: "stock", sheet: "items", row: laptops }]))).toBe("Laptops has moves, which are only added, so it can't be deleted.");
  });

  it("never lets a person type the balance or a reversal", async () => {
    expect(await refused(add("moves", { what: "x", item: laptops, qty: 1, after: 99 }))).toBe("In stock after is worked out by Bike.");
    expect(await refused(add("moves", { what: "x", item: laptops, qty: 1, reverses: given }))).toBe("Reverses is filled in when an entry is reversed.");
  });

  it("refuses a reversal that would take the stock below zero", async () => {
    expect(Number((await row("stock__items", laptops)).stock)).toBe(2);
    expect(await refused(reverse(bought))).toBe("Laptops has 2, so 5 can't be taken.");
  });

  it("reverses a move once, pointing back to it", async () => {
    const r = await reverse(given);
    expect(await row("stock__moves", r)).toMatchObject({ what: "Reverses Given to new starters", item: laptops, reverses: given });
    expect(Number((await row("stock__moves", r)).qty)).toBe(3);
    expect(Number((await row("stock__moves", r)).after)).toBe(5);
    expect(Number((await row("stock__items", laptops)).stock)).toBe(5);
    expect(await refused(reverse(given))).toBe("Given to new starters is already reversed.");
    expect(await refused(reverse(r))).toBe("This move reverses another, so it can't be reversed.");
  });

  it("lets only someone who may add moves reverse one", async () => {
    expect(await refused(reverse(bought, MAYA))).toBe("You can't do that here.");
  });
});
