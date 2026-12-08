import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { validateFile } from "../appfile/validate.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { auditLog } from "./audit.ts";
import { installApp, setupCompany } from "./company.ts";
import { deletePreview } from "./delete-preview.ts";
import { asPerson, findRow } from "./reads.ts";
import { write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/pick.test.ts. G1: a pick from a list. Deleting a category empties the link on
// the rows that picked it, in its own app and in others, and those rows stay; rows that belong to it (its notes)
// still go with it.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-pick";
const S = schemaFor(COMPANY);
const ADA = "00000000-0000-4000-8000-000000000a01";
const NOW = new Date("2026-10-27T15:00:00Z");
const as: Ctx = { company: COMPANY, person: ADA, way: "screen", today: "2026-10-27", now: NOW };

const everyone = { id: "all", name: "Everyone", members: { kind: "everyone" as const }, can: ["see" as const, "add" as const, "edit" as const, "delete" as const], scope: "all" as const };

function listsFile(): CapabilityFile {
  return {
    name: "Lists",
    icon: "list",
    sheets: [
      {
        id: "categories",
        name: "Categories",
        kind: "list",
        row: { one: "category", many: "categories" },
        titleColumn: "name",
        columns: [
          { id: "name", name: "Name", type: "text", required: true },
          { id: "used", name: "Items", type: "computed", result: "number", expr: { sumOf: { sheet: "items", column: "qty", by: "category" } } },
        ],
      },
      {
        id: "items",
        name: "Items",
        kind: "list",
        row: { one: "item", many: "items" },
        titleColumn: "name",
        columns: [
          { id: "name", name: "Name", type: "text", required: true },
          { id: "qty", name: "Quantity", type: "number" },
          { id: "category", name: "Category", type: "link", link: { sheet: "categories", pick: true } },
        ],
      },
      {
        id: "notes",
        name: "Notes",
        kind: "list",
        row: { one: "note", many: "notes" },
        titleColumn: "text",
        columns: [
          { id: "text", name: "Note", type: "text", required: true },
          { id: "category", name: "Category", type: "link", link: { sheet: "categories" } },
        ],
      },
    ],
    roles: [everyone],
    rules: [],
    later: [],
  };
}

function requestsFile(listsId: string): CapabilityFile {
  return {
    name: "Requests",
    icon: "inbox",
    sheets: [
      {
        id: "requests",
        name: "Requests",
        kind: "list",
        row: { one: "request", many: "requests" },
        titleColumn: "what",
        columns: [
          { id: "what", name: "What", type: "text", required: true },
          { id: "category", name: "Category", type: "link", required: true, link: { capability: listsId, sheet: "categories", pick: true } },
        ],
      },
    ],
    roles: [everyone],
    rules: [],
    later: [],
  };
}

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [{ id: ADA, name: "Ada Admin", email: "ada@pick.example", admin: true }]);
  await installApp(sql, COMPANY, { key: "lists", id: "lists", file: listsFile() });
  await installApp(sql, COMPANY, { key: "requests", id: "requests", file: requestsFile("lists") });
});

const add = async (app: string, sheet: string, values: Record<string, unknown>) => (await write(sql, as, [{ kind: "add", app, sheet, values }])).rows[0]!;
const read = <T,>(fn: Parameters<typeof asPerson<T>>[4]) => asPerson(sql, COMPANY, ADA, NOW, fn);
const getRow = (id: string) => read((call) => findRow(call, id, call.setup.apps)).then((f) => f.row);
const deleteRows = async (app: string, sheet: string, rows: string[]) => {
  const w = await write(sql, as, rows.map((row) => ({ kind: "delete" as const, app, sheet, row })));
  const gone = w.changes.filter((c) => c.op === "delete").length;
  return { deleted: rows.length, alsoDeleted: gone - rows.length, alsoEmptied: w.changes.filter((c) => c.op === "change").length };
};

describe("a pick from a list", () => {
  it("is checked: never on a link to the row a row sits under", () => {
    const file = listsFile();
    const cats = file.sheets[0]!;
    cats.kind = "tree";
    cats.columns.push({ id: "under", name: "Under", type: "link", link: { sheet: "categories", pick: true } });
    cats.tree = { parent: "under" };
    const r = validateFile(file);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toMatch(/isn't a pick from a list/);
  });

  it("deleting the row it points to empties it, here and in other apps; rows that belong to it go", async () => {
    const travel = await add("lists", "categories", { name: "Travel" });
    const taxi = await add("lists", "items", { name: "Taxi", qty: 2, category: travel });
    const note = await add("lists", "notes", { text: "Keep receipts", category: travel });
    const trip = await add("requests", "requests", { what: "Trip to Lyon", category: travel });
    expect(Number((await getRow(travel)).data.used)).toBe(2);

    const preview = await deletePreview(sql, as, [travel]);
    expect(preview.alsoDeleted).toEqual([{ one: "note", many: "notes", count: 1 }]);
    expect(preview.alsoEmptied).toEqual([
      { one: "item", many: "items", column: "Category", count: 1 },
      { one: "request", many: "requests", column: "Category", count: 1 },
    ]);

    expect(await deleteRows("lists", "categories", [travel])).toEqual({ deleted: 1, alsoDeleted: 1, alsoEmptied: 2 });
    expect((await getRow(taxi)).data.category).toBeUndefined();
    expect((await getRow(trip)).data.category).toBeUndefined();
    await expect(getRow(note)).rejects.toThrow("doesn't exist");
    const { entries } = await read((call) => auditLog(call));
    expect(entries).toEqual(expect.arrayContaining([expect.objectContaining({ app: "Lists", event: "row.deleted", details: { sheet: "Categories", row: "Travel" } })]));
  });

  it("a required pick is emptied too, and its row stays", async () => {
    const office = await add("lists", "categories", { name: "Office" });
    const desk = await add("requests", "requests", { what: "Desk", category: office });
    await deleteRows("lists", "categories", [office]);
    expect((await sql.unsafe(`select category from ${S}.requests__requests where __id = $1`, [desk]))[0]).toEqual({ category: null });
  });

  it("an entry of a ledger is kept as it is, so the row it picked can't be deleted", async () => {
    await installApp(sql, COMPANY, {
      key: "stock",
      id: "stock",
      file: {
        name: "Stock",
        icon: "box",
        sheets: [
          {
            id: "items",
            name: "Items",
            kind: "list",
            row: { one: "item", many: "items" },
            titleColumn: "name",
            columns: [{ id: "name", name: "Name", type: "text", required: true }],
          },
          {
            id: "moves",
            name: "Moves",
            kind: "ledger",
            row: { one: "move", many: "moves" },
            ledger: { account: "item", amount: "qty", balance: "after", reverses: "reverses" },
            titleColumn: "what",
            columns: [
              { id: "what", name: "What", type: "text", required: true },
              { id: "item", name: "Item", type: "link", required: true, link: { sheet: "items", pick: true } },
              { id: "qty", name: "Quantity", type: "number", required: true },
              { id: "reverses", name: "Reverses", type: "link", link: { sheet: "moves" } },
              { id: "after", name: "Balance after", type: "number" },
            ],
          },
        ],
        roles: [{ ...everyone, sheets: ["items"] }, { ...everyone, id: "moves", name: "Everyone (moves)", can: ["see", "add"], sheets: ["moves"] }],
        rules: [],
        later: [],
      } satisfies CapabilityFile,
    });
    const paper = await add("stock", "items", { name: "Paper" });
    await add("stock", "moves", { what: "Delivery", item: paper, qty: 10 });
    await expect(deleteRows("stock", "items", [paper])).rejects.toThrow("Paper has moves, which are only added, so it can't be deleted.");
  });

  it("deleting a row with nothing picking it is as before", async () => {
    const solo = await add("lists", "categories", { name: "Unused" });
    expect(await deleteRows("lists", "categories", [solo])).toEqual({ deleted: 1, alsoDeleted: 0, alsoEmptied: 0 });
  });
});
