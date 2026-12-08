import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { ordersFile, PEOPLE, receiptsFile } from "../../test/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { saveDocument } from "./documents.ts";
import { write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/sheets.test.ts, "document + lines" (its "allocation" part is allocation.test.ts).
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-sheets";
const S = schemaFor(COMPANY);
const ADA = PEOPLE.wade;
const as: Ctx = { company: COMPANY, person: ADA, way: "screen", today: "2026-12-06" };

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [{ id: ADA, name: "Ada", email: "ada@sheets.example", admin: true }]);
  await installApp(sql, COMPANY, { key: "receipts", id: "receipts", file: receiptsFile([ADA]) });
  await installApp(sql, COMPANY, { key: "orders", id: "orders", file: ordersFile("receipts", [ADA]) });
});

type Line = { item: string; qty: number; price: number };
const order = async (ref: string, lines: Line[], id?: string, lineIds: (string | undefined)[] = []) =>
  (await saveDocument(sql, as, "orders", "orders", { id, values: { ref } }, lines.map((l, i) => ({ id: lineIds[i], values: l })))).rows[0]!;
const read = async (id: string) => {
  const [r] = await sql.unsafe(`select ref, total, open from ${S}.orders__orders where __id = $1`, [id]);
  return { ref: r!.ref as string, total: Number(r!.total ?? 0), open: Number(r!.open ?? 0) };
};
const linesOf = async (id: string) =>
  (await sql.unsafe(`select __id, amount from ${S}.orders__lines where __parent = $1 order by __seq`, [id])).map((l) => ({ id: l.__id as string, amount: Number(l.amount) }));
const count = async () => {
  const [r] = await sql.unsafe(`select (select count(*) from ${S}.orders__orders) + (select count(*) from ${S}.orders__lines) as n`);
  return Number(r!.n);
};

describe("document + lines", () => {
  it("is saved as one unit, with totals at both levels", async () => {
    const o = await order("PO-1", [
      { item: "Laptop", qty: 2, price: 150_000 },
      { item: "Dock", qty: 1, price: 25_000 },
    ]);
    expect((await linesOf(o)).map((l) => l.amount)).toEqual([300_000, 25_000]);
    expect(await read(o)).toMatchObject({ ref: "PO-1", total: 325_000, open: 325_000 });
  });

  it("recomputes the document when a line is added, changed or removed", async () => {
    const o = await order("PO-2", [{ item: "Monitor", qty: 1, price: 40_000 }]);
    const [line] = await linesOf(o);
    await write(sql, as, [{ kind: "change", app: "orders", sheet: "lines", row: line!.id, values: { qty: 3 } }]);
    expect((await read(o)).total).toBe(120_000);
    const extra = (await write(sql, as, [{ kind: "add", app: "orders", sheet: "lines", parent: o, values: { item: "Cable", qty: 2, price: 1_000 } }])).rows[0]!;
    expect((await read(o)).total).toBe(122_000);
    await write(sql, as, [{ kind: "delete", app: "orders", sheet: "lines", row: extra }]);
    expect((await read(o)).total).toBe(120_000);
    // Saving the document without a line removes it.
    await order("PO-2", [], o);
    expect((await read(o)).total).toBe(0);
    expect(await linesOf(o)).toEqual([]);
  });

  it("saves nothing when one line is wrong", async () => {
    const before = await count();
    await expect(order("PO-3", [{ item: "Desk", qty: 1, price: 30_000 }, { item: "Chair", qty: 0, price: 10_000 }])).rejects.toThrow("Quantity must be at least 1.");
    expect(await count()).toBe(before);

    const o = await order("PO-4", [{ item: "Desk", qty: 1, price: 30_000 }]);
    const [line] = await linesOf(o);
    await expect(order("PO-4 changed", [{ item: "Desk", qty: 2, price: 30_000 }, { item: "Bad", qty: -1, price: 1 }], o, [line!.id])).rejects.toThrow();
    expect(await read(o)).toMatchObject({ ref: "PO-4", total: 30_000 });
  });

  it("a line belongs to one document and can't move to another", async () => {
    const a = await order("PO-5", [{ item: "Phone", qty: 1, price: 80_000 }]);
    const b = await order("PO-6", [{ item: "Case", qty: 1, price: 2_000 }]);
    const [line] = await linesOf(a);
    await expect(order("PO-6", [{ item: "Phone", qty: 1, price: 80_000 }], b, [line!.id])).rejects.toThrow("A line can't move to another document.");
    await expect(write(sql, as, [{ kind: "add", app: "orders", sheet: "lines", values: { item: "Orphan", qty: 1, price: 1 } }])).rejects.toThrow("A line must belong to a document.");
    expect((await read(a)).total).toBe(80_000);
    // Only a document has lines to save with it.
    await expect(saveDocument(sql, as, "receipts", "receipts", { values: { payer: "X", received: 1 } }, [])).rejects.toThrow("Receipts isn't a document with lines.");
  });

  it("lines go with their document when it is deleted", async () => {
    const o = await order("PO-7", [{ item: "Mouse", qty: 1, price: 3_000 }]);
    const [line] = await linesOf(o);
    const w = await write(sql, as, [{ kind: "delete", app: "orders", sheet: "orders", row: o }]);
    expect(w.changes.map((c) => [c.op, c.sheet])).toEqual([
      ["delete", "lines"],
      ["delete", "orders"],
    ]);
    expect((await sql.unsafe(`select 1 from ${S}.orders__lines where __id = $1`, [line!.id])).length).toBe(0);
  });
});
