import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { contractsFile, ordersFile, PEOPLE, receiptsFile } from "../../test/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, KernelError, setupCompany } from "./company.ts";
import { undo, write, type Ctx } from "./write.ts";

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-write";
const S = schemaFor(COMPANY);
const KRISHNA = PEOPLE.krishna;
const WADE = PEOPLE.wade;
const MAYA = "00000000-0000-4000-8000-000000000003";
const as = (person: string, extra: Partial<Ctx> = {}): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-12-06", ...extra });

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: WADE, name: "Wade", email: "wade@fernwood.example", admin: true },
    { id: KRISHNA, name: "Krishna", email: "krishna@fernwood.example", manager: WADE },
    { id: MAYA, name: "Maya", email: "maya@fernwood.example" },
  ]);
  await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: contractsFile() });
  await installApp(sql, COMPANY, { key: "receipts", id: "receipts", file: receiptsFile() });
  await installApp(sql, COMPANY, { key: "orders", id: "orders", file: ordersFile("receipts") });
});

const rows = (table: string) => sql.unsafe(`select * from ${S}.${table} order by __seq`);
const changesOf = (id: string) => sql.unsafe(`select op, row_id, before, after from ${S}.changes where change_set = $1 order by n`, [id]);

describe("the one door", () => {
  it("adds a row: values checked, defaults filled, the step at its start, recorded with who and how", async () => {
    const w = await write(sql, as(WADE), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 1_200_000, start: "2026-01-15" } }]);
    const [r] = await rows("contracts__contracts");
    expect(r).toMatchObject({ customer: "Northwind", value: 1_200_000, start: "2026-01-15", renews: "2027-01-15", notice: 30, owner: WADE, status: "draft", __created_by: WADE, __version: 1 });
    const [set] = await sql.unsafe(`select who, way, agent from ${S}.change_sets where id = $1`, [w.changeSet]);
    expect(set).toEqual({ who: WADE, way: "screen", agent: null });
    expect(await changesOf(w.changeSet)).toEqual([{ op: "add", row_id: w.rows[0], before: null, after: expect.objectContaining({ customer: "Northwind", status: "draft" }) }]);
  });

  it("refuses values the app file doesn't allow, with every reason, and writes nothing", async () => {
    const before = (await rows("contracts__contracts")).length;
    const err = await write(sql, as(WADE), [{ kind: "add", app: "contracts", sheet: "contracts", values: { value: "lots" } }]).catch((e: KernelError) => e);
    expect(err).toBeInstanceOf(KernelError);
    expect((err as KernelError).errors).toEqual(expect.arrayContaining(["Customer is required."]));
    expect((await rows("contracts__contracts")).length).toBe(before);
  });

  it("checks access in the kernel: no role, no rows; an owner may change their own row but not add, and a row they can't see isn't said to exist", async () => {
    await expect(write(sql, as(MAYA), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Acme", value: 1 } }])).rejects.toThrow("You can't do that here.");
    const mine = await write(sql, as(WADE), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Contoso", value: 500_000, owner: KRISHNA } }]);
    await write(sql, as(KRISHNA), [{ kind: "change", app: "contracts", sheet: "contracts", row: mine.rows[0]!, values: { notice: 60 } }]);
    const northwind = (await rows("contracts__contracts"))[0]!.__id as string;
    await expect(write(sql, as(KRISHNA), [{ kind: "change", app: "contracts", sheet: "contracts", row: northwind, values: { notice: 60 } }])).rejects.toThrow("That row doesn't exist, or you can't see it.");
  });

  it("moves along the steps the app allows: forward, back one, or to an exit; not into a step whose condition fails", async () => {
    const [, contoso] = await rows("contracts__contracts");
    const id = contoso!.__id as string;
    await expect(write(sql, as(WADE), [{ kind: "move", app: "contracts", sheet: "contracts", row: id, step: "legal" }])).rejects.toThrow("Contoso can't move from Draft to Legal review.");
    await expect(write(sql, as(WADE), [{ kind: "move", app: "contracts", sheet: "contracts", row: id, step: "renewed" }])).rejects.toThrow("Contoso can't move from Draft to Renewed.");
    // To an exit from anywhere, and back one step from it, as in Bike 1.
    await write(sql, as(WADE), [{ kind: "move", app: "contracts", sheet: "contracts", row: id, step: "ended" }]);
    await write(sql, as(WADE), [{ kind: "move", app: "contracts", sheet: "contracts", row: id, step: "active" }]);
    await expect(write(sql, as(WADE), [{ kind: "change", app: "contracts", sheet: "contracts", row: id, values: { status: "draft" } }])).rejects.toThrow("Status changes by moving the row to a step.");
  });

  it("writes many changes at once, all or nothing", async () => {
    const before = (await rows("contracts__contracts")).length;
    await expect(
      write(sql, as(WADE), [
        { kind: "add", app: "contracts", sheet: "contracts", values: { customer: "One", value: 1 } },
        { kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Two" } },
      ]),
    ).rejects.toThrow("Value a year is required.");
    expect((await rows("contracts__contracts")).length).toBe(before);
    const w = await write(sql, as(WADE), [
      { kind: "add", app: "contracts", sheet: "contracts", values: { customer: "One", value: 1 } },
      { kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Two", value: 2 } },
    ]);
    expect((await changesOf(w.changeSet)).length).toBe(2);
  });

  it("records the agent it came through", async () => {
    const w = await write(sql, as(WADE, { way: "mcp", agent: "Claude Code" }), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Agent Co", value: 3 } }]);
    const [set] = await sql.unsafe(`select who, way, agent from ${S}.change_sets where id = $1`, [w.changeSet]);
    expect(set).toEqual({ who: WADE, way: "mcp", agent: "Claude Code" });
  });
});

describe("totals", () => {
  let order: string;
  it("a document's total follows its lines, and the open amount follows payments from another app", async () => {
    const w = await write(sql, as(WADE), [{ kind: "add", app: "orders", sheet: "orders", values: { ref: "SO-1" } }]);
    order = w.rows[0]!;
    await write(sql, as(WADE), [
      { kind: "add", app: "orders", sheet: "lines", parent: order, values: { item: "Seats", qty: 3, price: 10_000 } },
      { kind: "add", app: "orders", sheet: "lines", parent: order, values: { item: "Setup", qty: 1, price: 5_000 } },
    ]);
    expect((await rows("orders__orders"))[0]).toMatchObject({ total: 35_000, paid: 0, open: 35_000 });
    const receipt = (await write(sql, as(WADE), [{ kind: "add", app: "receipts", sheet: "receipts", values: { payer: "Acme", received: 50_000 } }])).rows[0]!;
    await write(sql, as(WADE), [{ kind: "add", app: "orders", sheet: "payments", values: { receipt, order, amount: 20_000 } }]);
    expect((await rows("orders__orders"))[0]).toMatchObject({ total: 35_000, paid: 20_000, open: 15_000 });
  });

  it("a line can't be added without its document, and only lines belong to one", async () => {
    await expect(write(sql, as(WADE), [{ kind: "add", app: "orders", sheet: "lines", values: { item: "X", qty: 1, price: 1 } }])).rejects.toThrow("A line must belong to a document.");
    await expect(write(sql, as(WADE), [{ kind: "add", app: "orders", sheet: "orders", parent: order, values: { ref: "X" } }])).rejects.toThrow("Only lines belong to another row.");
  });

  it("deleting a document takes its lines and payments with it, every one in the change set, and undo puts them all back", async () => {
    const w = await write(sql, as(WADE), [{ kind: "delete", app: "orders", sheet: "orders", row: order }]);
    expect((await changesOf(w.changeSet)).map((c) => c.op)).toEqual(["delete", "delete", "delete", "delete"]);
    expect((await rows("orders__lines")).length).toBe(0);
    expect((await rows("orders__payments")).length).toBe(0);
    await undo(sql, as(WADE), w.changeSet);
    expect((await rows("orders__orders"))[0]).toMatchObject({ __id: order, total: 35_000, paid: 20_000, open: 15_000 });
    expect((await rows("orders__lines")).length).toBe(2);
  });
});

describe("undo", () => {
  it("puts back a change, as a new change set that points at it, once", async () => {
    const [northwind] = await rows("contracts__contracts");
    const id = northwind!.__id as string;
    const w = await write(sql, as(WADE), [{ kind: "change", app: "contracts", sheet: "contracts", row: id, values: { notice: 90 } }]);
    const u = await undo(sql, as(WADE), w.changeSet);
    expect((await rows("contracts__contracts"))[0]!.notice).toBe(30);
    const [set] = await sql.unsafe(`select undoes from ${S}.change_sets where id = $1`, [u.changeSet]);
    expect(set!.undoes).toBe(w.changeSet);
    await expect(undo(sql, as(WADE), w.changeSet)).rejects.toThrow("already been undone");
  });

  it("refuses when a row has changed since, and lets only its maker or an admin undo", async () => {
    const mine = (await rows("contracts__contracts")).find((r) => r.owner === KRISHNA)!.__id as string;
    const w = await write(sql, as(KRISHNA), [{ kind: "change", app: "contracts", sheet: "contracts", row: mine, values: { notice: 45 } }]);
    await expect(undo(sql, as(MAYA), w.changeSet)).rejects.toThrow("Only the person who made a change, or an admin");
    await write(sql, as(WADE), [{ kind: "change", app: "contracts", sheet: "contracts", row: mine, values: { notice: 50 } }]);
    await expect(undo(sql, as(KRISHNA), w.changeSet)).rejects.toThrow("has changed since");
  });

  it("the record itself is only added to", async () => {
    await expect(sql.unsafe(`delete from ${S}.changes`)).rejects.toThrow("Entries are only added");
    await expect(sql.unsafe(`update ${S}.change_sets set way = 'screen'`)).rejects.toThrow("Entries are only added");
  });
});

describe("same input, same result", () => {
  it("two companies given the same calls end with the same rows and the same record", async () => {
    const run = async (company: string) => {
      await sql.unsafe(`drop schema if exists ${schemaFor(company)} cascade`);
      await setupCompany(sql, company, [{ id: WADE, name: "Wade", email: "w@x.example", admin: true }]);
      await installApp(sql, company, { key: "contracts", id: "contracts", file: contractsFile() });
      let n = 0;
      const ctx: Ctx = { company, person: WADE, way: "screen", today: "2026-12-06", now: new Date("2026-12-06T10:00:00Z"), newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}` };
      const a = await write(sql, ctx, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "A", value: 10 } }]);
      await write(sql, ctx, [{ kind: "change", app: "contracts", sheet: "contracts", row: a.rows[0]!, values: { notice: 14 } }]);
      return {
        rows: await sql.unsafe(`select customer, value, notice, status, __id from ${schemaFor(company)}.contracts__contracts order by __seq`),
        record: await sql.unsafe(`select n, op, row_id, before, after from ${schemaFor(company)}.changes order by change_set, n`),
      };
    };
    expect(await run("t-same-a")).toEqual(await run("t-same-b"));
  });
});

describe("what a row points at", () => {
  it("a person must be in People, and a link a row the person can see", async () => {
    await expect(write(sql, as(WADE), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "X", value: 1, owner: "00000000-0000-4000-8000-000000000099" } }])).rejects.toThrow("Owner must be someone in People.");
    await expect(write(sql, as(WADE), [{ kind: "add", app: "orders", sheet: "payments", values: { receipt: "00000000-0000-4000-8000-000000000099", order: "00000000-0000-4000-8000-000000000098", amount: 1 } }])).rejects.toThrow("Receipt must be a row you can see.");
  });

  it("adding a line is editing its document (one you can't see isn't said to exist)", async () => {
    const order = (await rows("orders__orders"))[0]!.__id as string;
    await expect(write(sql, as(MAYA), [{ kind: "add", app: "orders", sheet: "lines", parent: order, values: { item: "X", qty: 1, price: 1 } }])).rejects.toThrow("That row doesn't exist, or you can't see it.");
  });
});
