import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { commandIndex, findRows } from "./commands.ts";
import { installApp, setupCompany } from "./company.ts";
import { asPerson } from "./reads.ts";
import { write } from "./write.ts";

// ⌘K (Bike 1's server/kernel/commands.test.ts) reaches only what the person may see: apps, the rows they can add, the
// sidebar's pages (admins' pages for admins), and rows found by a few letters inside each sheet's own access.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-commands";
const NOW = new Date("2026-11-01T09:00:00Z");
const ID = { ada: "00000000-0000-4000-8000-0000000005a1", rita: "00000000-0000-4000-8000-0000000005a2", maya: "00000000-0000-4000-8000-0000000005a3" };
type Who = keyof typeof ID;
const as = <T>(who: Who, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(sql, C, ID[who], NOW, fn);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@commands.example", admin: true },
    { id: ID.rita, name: "Rita Patel", email: "rita@commands.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@commands.example" },
  ]);
  await installApp(sql, C, { key: "contracts", id: "contracts", file: contractsFile([ID.ada]) }, ID.ada);
  const add = (customer: string, owner: string) => ({ kind: "add" as const, app: "contracts", sheet: "contracts", values: { customer, value: 1_000_000, owner } });
  await write(sql, { company: C, person: ID.ada, way: "screen", today: "2026-11-01", now: NOW }, [add("Northwind", ID.rita), add("Northgate", ID.ada), add("Kova", ID.rita)]);
});

describe("what ⌘K lists", () => {
  it("an admin gets the capability, its add action and every page", async () => {
    const i = await as("ada", commandIndex);
    expect(i.apps.map((c) => [c.name, c.sheets.map((s) => s.name)])).toEqual([["Customer contracts", ["Contracts"]]]);
    expect(i.actions.map((a) => a.label)).toContain("Add a person");
    expect(i.pages.map((p) => p.label)).toEqual(["Home", "Inbox", "Chats", "People", "Audit log", "Ontology", "Settings"]);
  });

  it("an owner sees the capability but can't add; a person outside it sees neither; neither gets admins' pages", async () => {
    const rita = await as("rita", commandIndex);
    expect(rita.apps.map((c) => c.name)).toEqual(["Customer contracts"]);
    expect(rita.actions).toEqual([]);
    // Chats is in everyone's sidebar in Freewheel (plan §9j, F9 decision 2).
    expect(rita.pages.map((p) => p.label)).toEqual(["Home", "Inbox", "Chats", "People"]);
    const maya = await as("maya", commandIndex);
    expect(maya.apps).toEqual([]);
  });
});

describe("rows found by ⌘K", () => {
  const find = (who: Who, q: string) => as(who, (call) => findRows(call, q)).then((r) => r.map((x) => x.title).sort());
  it("finds by a few letters, with the capability, sheet and step", async () => {
    expect(await find("ada", "north")).toEqual(["Northgate", "Northwind"]);
    const [one] = await as("ada", (call) => findRows(call, "kova"));
    expect(one).toMatchObject({ title: "Kova", app: "Customer contracts", sheet: "Contracts", step: "Draft" });
  });
  it("finds only rows the person may see", async () => {
    expect(await find("rita", "north")).toEqual(["Northwind"]);
    expect(await find("maya", "north")).toEqual([]);
  });
  it("needs two letters", async () => {
    expect(await find("ada", "n")).toEqual([]);
  });
});
