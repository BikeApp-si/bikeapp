import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../test/fixtures.ts";
import { connect } from "./db.ts";
import { installApp, setupCompany } from "./kernel/company.ts";
import { write } from "./kernel/write.ts";
import { Live, type Changed } from "./live.ts";
import { schemaFor } from "./tables/apply.ts";

// Live updates (F7): a committed change set is announced to the pages of its company only, with where it changed and
// never its values; a change that is rolled back is never announced.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const live = new Live(sql);
afterAll(async () => {
  await live.close();
  await sql.end();
});
const C = "t-live";
const ADA = "00000000-0000-4000-8000-0000000009a1";
const ctx = { company: C, person: ADA, way: "screen" as const, today: "2026-12-07" };
const add = (customer: string) => ({ kind: "add" as const, app: "contracts", sheet: "contracts", values: { customer, value: 100 } });

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
  await setupCompany(sql, C, [{ id: ADA, name: "Ada Admin", email: "ada@live.example", admin: true }]);
  await installApp(sql, C, { key: "contracts", id: "contracts", file: contractsFile([ADA]) }, ADA);
  await live.start();
});

const until = async (cond: () => boolean) => {
  for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 20));
};

describe("live updates", () => {
  it("tells the company's open pages which sheets a committed change set changed", async () => {
    const heard: Changed[] = [];
    const elsewhere: Changed[] = [];
    const off = live.on(C, (c) => heard.push(c));
    const offOther = live.on("t-live-other", (c) => elsewhere.push(c));
    const done = await write(sql, ctx, [add("Northwind")]);
    await until(() => heard.length > 0);
    expect(heard).toEqual([{ company: C, changeSet: done.changeSet, sheets: ["contracts/contracts"] }]);
    expect(JSON.stringify(heard)).not.toContain("Northwind");
    expect(elsewhere).toEqual([]);

    await expect(write(sql, ctx, [add("Kova"), { kind: "add", app: "contracts", sheet: "contracts", values: {} }])).rejects.toThrow();
    off();
    await write(sql, ctx, [add("Orbit")]);
    await new Promise((r) => setTimeout(r, 100));
    expect(heard).toHaveLength(1);
    offOther();
  });
});
