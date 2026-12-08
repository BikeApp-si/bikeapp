import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { asPerson, listRows, sheetTotals } from "./reads.ts";
import { deleteView, saveTablePrefs, saveView, tablePrefsFor, viewsFor, type ViewInput } from "./saved-views.ts";
import { write } from "./write.ts";

// Saved views, table preferences and search in a sheet (F7), from Bike 1's server/kernel/saved-views.test.ts: a
// person's own views are theirs alone, a shared one is an admin's to make or change, a view never shows a row the
// person couldn't see, and search covers text, people, choices, steps and linked names.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-views";
const ID = { ada: "00000000-0000-4000-8000-0000000004a1", rita: "00000000-0000-4000-8000-0000000004a2", maya: "00000000-0000-4000-8000-0000000004a3" };
type Who = keyof typeof ID;
const NOW = new Date("2026-11-01T09:00:00Z");
const w = (who: Who) => ({ company: C, person: ID[who], now: NOW });
const view = (v: Partial<ViewInput> = {}): ViewInput => ({ name: "Big deals", filters: [{ column: "value", op: "between", from: 2_000_000 }], sort: null, columns: null, shared: false, ...v });
const read = <T,>(who: Who, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(sql, C, ID[who], NOW, fn);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@views.example", admin: true },
    { id: ID.rita, name: "Rita Patel", email: "rita@views.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@views.example" },
  ]);
  await installApp(sql, C, { key: "contracts", id: "contracts", file: contractsFile([ID.ada]) }, ID.ada);
  const add = (customer: string, value: number, owner: string) => ({ kind: "add" as const, app: "contracts", sheet: "contracts", values: { customer, value, owner } });
  await write(sql, { company: C, person: ID.ada, way: "screen", today: "2026-11-01", now: NOW }, [add("Northwind", 3_840_000, ID.rita), add("Kova", 1_080_000, ID.rita), add("Brightline 100% renewals_q4", 5_760_000, ID.ada)]);
});

describe("saved views", () => {
  it("a person's own view is theirs alone", async () => {
    const mine = await saveView(sql, w("rita"), "contracts", "contracts", view({ name: "My big deals" }));
    expect(mine).toMatchObject({ name: "My big deals", mine: true, shared: false });
    expect((await viewsFor(sql, w("ada"), "contracts", "contracts")).map((v) => v.name)).not.toContain("My big deals");
    await expect(saveView(sql, w("ada"), "contracts", "contracts", view({ name: "Taken" }), mine.id)).rejects.toThrow(/doesn't exist, or you can't change it/);
    await expect(deleteView(sql, w("ada"), mine.id)).rejects.toThrow(/can't change it/);
    expect(await saveView(sql, w("rita"), "contracts", "contracts", view({ name: "Renamed" }), mine.id)).toMatchObject({ id: mine.id, name: "Renamed" });
  });

  it("only an admin of the app shares a view; everyone who sees the sheet gets it, with only their rows", async () => {
    await expect(saveView(sql, w("rita"), "contracts", "contracts", view({ shared: true }))).rejects.toThrow("Only an admin of this app can share a view.");
    const shared = await saveView(sql, w("ada"), "contracts", "contracts", view({ shared: true }));
    const ritas = await viewsFor(sql, w("rita"), "contracts", "contracts");
    expect(ritas[0]).toMatchObject({ id: shared.id, shared: true, mine: false });
    const open = (who: Who) => read(who, (call) => listRows(call, "contracts", "contracts", { filters: shared.filters })).then((r) => r.map((x) => x.data.customer).sort());
    expect(await open("ada")).toEqual(["Brightline 100% renewals_q4", "Northwind"]);
    expect(await open("rita")).toEqual(["Northwind"]);
    await expect(deleteView(sql, w("rita"), shared.id)).rejects.toThrow(/can't change it/);
    await deleteView(sql, w("ada"), shared.id);
    expect((await viewsFor(sql, w("rita"), "contracts", "contracts")).map((v) => v.shared)).toEqual([false]);
  });

  it("refuses names that aren't the sheet's, and people who can't see the sheet", async () => {
    await expect(saveView(sql, w("ada"), "contracts", "contracts", view({ filters: [{ column: "colour", op: "in", values: ["red"] }] }))).rejects.toThrow(/no such column/);
    await expect(saveView(sql, w("ada"), "contracts", "contracts", view({ columns: { order: ["ghost"], hidden: [] } }))).rejects.toThrow(/no such column/);
    await expect(saveView(sql, w("ada"), "contracts", "contracts", view({ name: " " }))).rejects.toThrow(/Give the view a name/);
    await expect(viewsFor(sql, w("maya"), "contracts", "contracts")).rejects.toThrow("That sheet doesn't exist, or you can't see it.");
    await expect(saveView(sql, w("ada"), "contracts", "contracts", view({ groupBy: { column: "customer" } }))).rejects.toThrow("Contracts's rows can't be grouped that way.");
    await expect(saveTablePrefs(sql, w("ada"), "contracts", "contracts", { order: [], hidden: [], widths: { customer: 5 }, frozen: false })).rejects.toThrow("Those column settings can't be saved.");
    await sql.unsafe(`update ${schemaFor(C)}.app_versions set file = jsonb_set(file, '{sheets,0,steps}', '[]') where app = 'contracts'`);
    await expect(saveView(sql, w("ada"), "contracts", "contracts", view({ layout: "board" }))).rejects.toThrow("Contracts has no steps, so it can't be shown as a board.");
    await sql.unsafe(`update ${schemaFor(C)}.app_versions set file = $1 where app = 'contracts'`, [sql.json(contractsFile([ID.ada]) as never)]);
  });
});

describe("table preferences", () => {
  it("are kept per person", async () => {
    const cols = { order: ["value", "customer"], hidden: ["notice"], widths: { customer: 240 }, frozen: true };
    await saveTablePrefs(sql, w("ada"), "contracts", "contracts", cols);
    expect(await tablePrefsFor(sql, w("ada"), "contracts", "contracts")).toEqual(cols);
    expect(await tablePrefsFor(sql, w("rita"), "contracts", "contracts")).toBeNull();
    await saveTablePrefs(sql, w("ada"), "contracts", "contracts", null);
    expect(await tablePrefsFor(sql, w("ada"), "contracts", "contracts")).toBeNull();
  });
});

describe("search in a sheet", () => {
  const find = (who: Who, s: string) => read(who, (call) => listRows(call, "contracts", "contracts", { search: s })).then((r) => r.map((x) => x.data.customer).sort());
  it("matches text, a person's name and a step's name, case-insensitively", async () => {
    expect(await find("ada", "NORTH")).toEqual(["Northwind"]);
    expect(await find("ada", "rita")).toEqual(["Kova", "Northwind"]);
    expect((await find("ada", "draft")).length).toBe(3);
  });
  it("takes % and _ as themselves, and counts what it finds", async () => {
    expect(await find("ada", "100%")).toEqual(["Brightline 100% renewals_q4"]);
    expect(await find("ada", "s_q")).toEqual(["Brightline 100% renewals_q4"]);
    expect(await find("ada", "%")).toEqual(["Brightline 100% renewals_q4"]);
    expect((await read("ada", (call) => sheetTotals(call, "contracts", "contracts", { search: "rita" }))).count).toBe(2);
  });
  it("never finds a row the person can't see", async () => {
    expect(await find("rita", "Brightline")).toEqual([]);
  });
});
