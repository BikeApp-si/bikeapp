import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { findDuplicates, findGaps, mergeRows, previewMerge } from "./tidy.ts";
import { importRows, undo, write, type Ctx } from "./write.ts";

// Duplicates and gaps (0.7, S4): found by the kernel for admins; a merge is previewed, then moves every link and line
// to the row kept, fills its empty questions, deletes the other, and records it once. Ported from Bike 1's
// server/kernel/tidy.test.ts; Bike 1's one Audit entry is one change set here, which keeps the other row's values.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-tidy";
const S = schemaFor(COMPANY);
const ADA = "00000000-0000-4000-8000-0000000000b1";
const MAYA = "00000000-0000-4000-8000-0000000000b2";
const as = (person: string): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-12-07" });
const id: Record<string, string> = {};

const file = (): CapabilityFile => ({
  name: "Clients",
  icon: "users",
  sheets: [
    {
      id: "clients",
      name: "Clients",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "email", name: "Email", type: "email" },
        { id: "phone", name: "Phone", type: "phone" },
        { id: "city", name: "City", type: "text", required: true },
        { id: "billed", name: "Billed", type: "computed", result: "money", expr: { sumOf: { sheet: "jobs", column: "amount", by: "client" } } },
      ],
    },
    {
      id: "jobs",
      name: "Jobs",
      kind: "list",
      titleColumn: "what",
      columns: [
        { id: "what", name: "Job", type: "text", required: true },
        { id: "client", name: "Client", type: "link", link: { sheet: "clients" } },
        { id: "amount", name: "Amount", type: "money" },
      ],
    },
  ],
  roles: [{ id: "all", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit"], scope: "all" }],
  rules: [],
  later: [],
});

const notes = (): CapabilityFile => ({
  name: "Visits",
  icon: "map-pin",
  sheets: [{ id: "visits", name: "Visits", kind: "list", titleColumn: "what", columns: [{ id: "what", name: "Visit", type: "text", required: true }, { id: "client", name: "Client", type: "link", link: { capability: "clients", sheet: "clients" } }] }],
  roles: [{ id: "all", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "all" }],
  rules: [],
  later: [],
});

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ADA, name: "Ada", email: "ada@tidy.example", admin: true },
    { id: MAYA, name: "Maya", email: "maya@tidy.example" },
  ]);
  await installApp(sql, COMPANY, { key: "clients", id: "clients", file: file() });
  await installApp(sql, COMPANY, { key: "visits", id: "visits", file: notes() });
  const add = async (values: Record<string, unknown>) => (await write(sql, as(ADA), [{ kind: "add", app: "clients", sheet: "clients", values }])).rows[0]!;
  id.kaveri = await add({ name: "Kaveri Foods", email: "accounts@kaveri.in", city: "Mysuru" });
  id.kaveri2 = await add({ name: "kaveri foods.", phone: "+91 98450 12345", city: "Mysore" });
  id.asha = await add({ name: "Asha Traders", phone: "98450-12345 ", city: "Bengaluru" });
  id.lotus = await add({ name: "Lotus Labs", email: "ACCOUNTS@KAVERI.IN", city: "Pune" });
  // An import with a gap: the city left empty, waiting on someone to fill it.
  await importRows(sql, as(ADA), "clients", "clients", [{ values: { name: "Neel Bakers" }, missing: ["city"] }]);
  for (const [what, client, amount] of [["Website", id.kaveri, 50000_00], ["Menu cards", id.kaveri2, 12000_00], ["Signs", id.kaveri2, 8000_00]] as const)
    await write(sql, as(ADA), [{ kind: "add", app: "clients", sheet: "jobs", values: { what, client, amount } }]);
  await write(sql, as(ADA), [{ kind: "add", app: "visits", sheet: "visits", values: { what: "First visit", client: id.kaveri2 } }]);
});

const rowsOf = (table: string) => sql.unsafe(`select * from ${S}.${table} order by __seq`);

describe("finding them", () => {
  it("lists rows with the same name, email or phone written any way, each pair once", async () => {
    const found = await findDuplicates(sql, as(ADA), "clients");
    expect(found.map((g) => [g.why, g.rows.map((r) => r.title)])).toEqual([
      ["the same Name", ["Kaveri Foods", "kaveri foods."]],
      ["the same Email", ["Kaveri Foods", "Lotus Labs"]],
      ["the same Phone", ["kaveri foods.", "Asha Traders"]],
    ]);
  });

  it("lists rows with a required question left empty", async () => {
    expect(await findGaps(sql, as(ADA), "clients")).toMatchObject([{ sheet: "Clients", column: "City", rows: [{ title: "Neel Bakers" }] }]);
  });

  it("is for admins only", async () => {
    await expect(findDuplicates(sql, as(MAYA), "clients")).rejects.toThrow();
    await expect(findGaps(sql, as(MAYA), "clients")).rejects.toThrow();
    await expect(previewMerge(sql, as(MAYA), id.kaveri!, id.kaveri2!)).rejects.toThrow();
    await expect(mergeRows(sql, as(MAYA), id.kaveri!, id.kaveri2!)).rejects.toThrow();
  });
});

describe("a merge", () => {
  it("is shown first: the links that move, in any app, what fills the kept row, and what differs", async () => {
    const p = await previewMerge(sql, as(ADA), id.kaveri!, id.kaveri2!);
    expect(p).toEqual({
      keep: { id: id.kaveri, title: "Kaveri Foods" },
      drop: { id: id.kaveri2, title: "kaveri foods." },
      sheet: "Clients",
      moves: [
        { where: "Jobs › Client", count: 2 },
        { where: "Visits › Visits › Client", count: 1 },
      ],
      lines: 0,
      fills: [{ column: "Phone", value: "+91 98450 12345" }],
      differs: [
        { column: "Name", keep: "Kaveri Foods", drop: "kaveri foods." },
        { column: "City", keep: "Mysuru", drop: "Mysore" },
      ],
    });
    expect((await rowsOf("clients__clients")).find((r) => r.__id === id.kaveri2)?.name).toBe("kaveri foods.");
  });

  it("moves every link to the row kept, fills its empty questions, totals follow, and the other row goes", async () => {
    const m = await mergeRows(sql, as(ADA), id.kaveri!, id.kaveri2!);
    const clients = await rowsOf("clients__clients");
    expect(clients.find((r) => r.__id === id.kaveri)).toMatchObject({ name: "Kaveri Foods", city: "Mysuru", phone: "+91 98450 12345" });
    expect(Number(clients.find((r) => r.__id === id.kaveri)!.billed)).toBe(70000_00);
    expect(clients.some((r) => r.__id === id.kaveri2)).toBe(false);
    expect((await rowsOf("clients__jobs")).map((r) => r.client)).toEqual([id.kaveri, id.kaveri, id.kaveri]);
    expect((await rowsOf("visits__visits"))[0]!.client).toBe(id.kaveri);
    // One change set records it, with the other row's values as they were.
    const changes = await sql.unsafe(`select sheet, row_id, op, before from ${S}.changes where change_set = $1 order by n`, [m.changeSet]);
    expect(changes.filter((c) => c.sheet !== "clients").length).toBe(3);
    expect(changes.find((c) => c.op === "delete")).toMatchObject({ row_id: id.kaveri2, before: { name: "kaveri foods.", phone: "+91 98450 12345", city: "Mysore" } });
    expect((await findDuplicates(sql, as(ADA), "clients")).map((g) => g.why)).toEqual(["the same Email", "the same Phone"]);
    // The Audit log names it a merge.
    const [ev] = await sql.unsafe(`select details from ${S}.events where event = 'rows.merged'`);
    expect(ev!.details).toMatchObject({ kept: "Kaveri Foods", merged: "kaveri foods." });
  });

  it("is refused across sheets and for the same row", async () => {
    const job = (await rowsOf("clients__jobs"))[0]!.__id as string;
    await expect(mergeRows(sql, as(ADA), id.asha!, job)).rejects.toThrow("Only two rows of the same sheet can be merged.");
    await expect(mergeRows(sql, as(ADA), id.asha!, id.asha!)).rejects.toThrow("Pick two different rows to merge.");
    await expect(mergeRows(sql, as(ADA), id.asha!, "00000000-0000-4000-8000-00000000ffff")).rejects.toThrow("That row doesn't exist.");
  });

  it("can be undone, as any change", async () => {
    const [last] = await sql.unsafe(`select change_set from ${S}.changes where row_id = $1 and op = 'delete'`, [id.kaveri2!]);
    await undo(sql, as(ADA), last!.change_set as string);
    expect((await rowsOf("clients__clients")).some((r) => r.__id === id.kaveri2)).toBe(true);
    expect((await rowsOf("visits__visits"))[0]!.client).toBe(id.kaveri2);
  });
});
