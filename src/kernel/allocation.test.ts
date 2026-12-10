import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { ordersFile, PEOPLE, receiptsFile } from "../../test/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/sheets.test.ts, "allocation": a payment allocates a receipt to an order; the
// open amount stays right, and neither side ever has more allocated against it than it holds.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-alloc";
const S = schemaFor(COMPANY);
const ADA = PEOPLE.wade;
const as: Ctx = { company: COMPANY, person: ADA, way: "screen", today: "2026-12-06" };

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [{ id: ADA, name: "Ada", email: "ada@orders.example", admin: true }]);
  await installApp(sql, COMPANY, { key: "receipts", id: "receipts", file: receiptsFile([ADA]) });
  await installApp(sql, COMPANY, { key: "orders", id: "orders", file: ordersFile("receipts", [ADA]) });
});

const one = async (app: string, sheet: string, values: Record<string, unknown>, parent?: string) =>
  (await write(sql, as, [{ kind: "add", app, sheet, values, ...(parent ? { parent } : {}) }])).rows[0]!;
const order = async (ref: string, lines: { item: string; qty: number; price: number }[]) => {
  const id = await one("orders", "orders", { ref });
  if (lines.length) await write(sql, as, lines.map((l) => ({ kind: "add" as const, app: "orders", sheet: "lines", values: l, parent: id })));
  return id;
};
const receipt = (payer: string, received: number) => one("receipts", "receipts", { payer, received });
const pay = (from: string, to: string, amount: number) => one("orders", "payments", { receipt: from, order: to, amount });
const read = async (id: string) => {
  const [r] = await sql.unsafe(`select total, paid, open from ${S}.orders__orders where __id = $1`, [id]);
  return { total: Number(r!.total ?? 0), paid: Number(r!.paid ?? 0), open: Number(r!.open ?? 0) };
};

describe("allocation", () => {
  it("keeps the open amount right as allocations are added, changed and removed", async () => {
    const o = await order("INV-1", [{ item: "Licence", qty: 1, price: 80_000 }]);
    const r = await receipt("Northwind", 100_000);
    const p = await pay(r, o, 60_000);
    expect(await read(o)).toMatchObject({ total: 80_000, paid: 60_000, open: 20_000 });
    await write(sql, as, [{ kind: "change", app: "orders", sheet: "payments", row: p, values: { amount: 50_000 } }]);
    expect(await read(o)).toMatchObject({ paid: 50_000, open: 30_000 });
    await write(sql, as, [{ kind: "delete", app: "orders", sheet: "payments", row: p }]);
    expect(await read(o)).toMatchObject({ total: 80_000, open: 80_000 });
  });

  it("never allocates more than the source, or more than the target's total", async () => {
    const big = await order("INV-2", [{ item: "Servers", qty: 1, price: 1_000_000 }]);
    const r = await receipt("Acme Health", 50_000);
    await pay(r, big, 30_000);
    await expect(pay(r, big, 30_000)).rejects.toThrow("That allocates $600 against this receipt, more than its $500.");
    const small = await order("INV-3", [{ item: "Seat", qty: 1, price: 10_000 }]);
    const r2 = await receipt("Kova", 100_000);
    await expect(pay(r2, small, 15_000)).rejects.toThrow("That allocates $150 against this order, more than its $100.");
    await expect(pay(r2, small, -1)).rejects.toThrow("Amount can't be below zero.");
  });

  it("refuses a change on either side that would leave more allocated than there is", async () => {
    const o = await order("INV-4", [{ item: "Training", qty: 2, price: 20_000 }]);
    const [line] = await sql.unsafe(`select __id from ${S}.orders__lines where __parent = $1`, [o]);
    const r = await receipt("Orbit Health", 50_000);
    await pay(r, o, 40_000);
    await expect(write(sql, as, [{ kind: "change", app: "receipts", sheet: "receipts", row: r, values: { received: 30_000 } }])).rejects.toThrow("$400 is already allocated against Received, more than its $300.");
    await expect(write(sql, as, [{ kind: "change", app: "orders", sheet: "lines", row: line!.__id, values: { qty: 1 } }])).rejects.toThrow("is already allocated against Total");
    expect(await read(o)).toMatchObject({ total: 40_000, open: 0 });
  });

  it("two allocations made at the same moment can't go over the source together", async () => {
    const r = await receipt("Lumen Retail", 50_000);
    const a = await order("INV-5", [{ item: "A", qty: 1, price: 100_000 }]);
    const b = await order("INV-6", [{ item: "B", qty: 1, price: 100_000 }]);
    const results = await Promise.allSettled([pay(r, a, 30_000), pay(r, b, 30_000)]);
    expect(results.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await read(a)).paid + (await read(b)).paid).toBe(30_000);
  });

  it("says the amounts in the company's own money: rupees, grouped the Indian way", async () => {
    await sql.unsafe(`update ${S}.company set currency = 'INR', number_grouping = 'indian'`);
    try {
      const o = await order("INV-7", [{ item: "Sinks", qty: 1, price: 1_00_000_00 }]);
      const r = await receipt("Cochin Home Centre", 2_00_000_00);
      await expect(pay(r, o, 1_50_000_00)).rejects.toThrow("That allocates ₹1,50,000 against this order, more than its ₹1,00,000.");
    } finally {
      await sql.unsafe(`update ${S}.company set currency = null, number_grouping = null`);
    }
  });
});
