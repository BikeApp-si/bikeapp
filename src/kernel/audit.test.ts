import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile, PEOPLE } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { auditCsv, auditLog, auditPeople } from "./audit.ts";
import { installApp, setupCompany } from "./company.ts";
import { asPerson } from "./reads.ts";
import { undo, write, type Ctx } from "./write.ts";

// The Audit log (Bike 1's 9a, F12): a view of the change sets and events, for admins only, newest first.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-audit";
const WADE = PEOPLE.wade;
const MAYA = "00000000-0000-4000-8000-0000000000d3";
const at = (min: number, ms = 0) => new Date(Date.UTC(2026, 9, 27, 15, min, 0, ms));
const as = (person: string, now: Date): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-10-27", now });
let northwind = "";

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: WADE, name: "Wade Admin", email: "wade@a.example", admin: true },
    { id: MAYA, name: "Maya Chen", email: "maya@a.example" },
  ]);
  await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: contractsFile([WADE]) });
  northwind = (await write(sql, as(WADE, at(1)), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000 } }])).rows[0]!;
  await write(sql, as(WADE, at(2)), [{ kind: "change", app: "contracts", sheet: "contracts", row: northwind, values: { value: 4_100_000 } }]);
});

const read = (person: string, fn: Parameters<typeof asPerson>[4]) => asPerson(sql, COMPANY, person, at(30), fn);
const log = (f: Parameters<typeof auditLog>[1] = {}, person = WADE) => read(person, (call) => auditLog(call, f)) as ReturnType<typeof auditLog>;

describe("Audit log", () => {
  it("lists entries newest first, as recorded, with the count of all", async () => {
    const { entries, matching, total } = await log();
    expect(entries[0]).toMatchObject({ who: "wade@a.example", app: "Customer contracts", event: "row.updated", text: "Contracts/Northwind · Value a year 38400 → 41000" });
    expect(entries[0]!.details).toMatchObject({ changes: [{ name: "Value a year", from: 38_400, to: 41_000 }] });
    expect(matching).toBe(total);
    expect(entries.map((e) => e.event)).toEqual(["row.updated", "row.created"]);
  });

  it("searches, and filters by app and person", async () => {
    const found = await log({ search: "northwind" });
    expect(found.entries.map((e) => e.event)).toEqual(["row.updated", "row.created"]);
    expect(found.matching).toBe(2);
    expect((await log({ app: "contracts" })).entries).toHaveLength(2);
    expect((await log({ app: "spend" })).entries).toEqual([]);
    expect((await log({ who: "maya@a.example" })).entries).toEqual([]);
    expect(await read(WADE, (call) => auditPeople(call))).toContain("wade@a.example");
    expect((await log({ search: "100%" })).entries).toEqual([]);
  });

  it("downloads the same rows as CSV", async () => {
    const csv = (await read(WADE, (call) => auditCsv(call, { app: "contracts" }))) as string;
    const lines = csv.trim().split(/\r?\n/);
    expect(lines[0]).toBe("Time (UTC),Who,App,Event,Details");
    expect(lines[1]).toBe("2026-10-27 15:02:00,wade@a.example,Customer contracts,row.updated,Contracts/Northwind · Value a year 38400 → 41000");
  });

  it("keeps the order things happened in, even within one millisecond", async () => {
    const same = at(10);
    const { rows } = await write(sql, as(WADE, same), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Same moment", value: 100 } }]);
    await write(sql, as(WADE, same), [{ kind: "change", app: "contracts", sheet: "contracts", row: rows[0]!, values: { value: 200 } }]);
    await write(sql, as(WADE, same), [{ kind: "change", app: "contracts", sheet: "contracts", row: rows[0]!, values: { value: 300 } }]);
    const { entries } = await log({ search: "same moment" });
    expect(entries.map((e) => e.event)).toEqual(["row.updated", "row.updated", "row.created"]);
    expect(entries.slice(0, 2).map((e) => (e.details as { changes: { to: number }[] }).changes[0]!.to)).toEqual([3, 2]);
  });

  it("offers each change set's undo, and records the undo", async () => {
    const [last] = (await log({ search: "same moment" })).entries;
    expect(last!.changeSet).toBeTruthy();
    await undo(sql, as(WADE, at(11)), last!.changeSet!);
    const { entries } = await log();
    expect(entries[0]).toMatchObject({ event: "change.undone", who: "wade@a.example", changeSet: null });
    expect(entries.find((e) => e.changeSet === last!.changeSet)!.undone).toBe(true);
  });

  it("says what a bulk change did in one entry", async () => {
    const kova = (await write(sql, as(WADE, at(12)), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Kova", value: 1_080_000 } }])).rows[0]!;
    await write(sql, as(WADE, at(13)), [northwind, kova].map((row) => ({ kind: "change" as const, app: "contracts", sheet: "contracts", row, values: { notice: 60 } })));
    expect((await log()).entries[0]).toMatchObject({ event: "rows.updated", text: "Contracts · 2 rows (Northwind, Kova)" });
  });

  it("is for admins only, in the kernel", async () => {
    await expect(log({}, MAYA)).rejects.toThrow(/Only admins/);
    await expect(read(MAYA, (call) => auditCsv(call))).rejects.toThrow(/Only admins/);
  });
});
