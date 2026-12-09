import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { EXACT } from "./counts.ts";
import { countOf, cursorFrom, cursorText, firstPage, groupTotals, pageRows, type PageQuery } from "./pages.ts";
import { asPerson, listRows, type Row } from "./reads.ts";
import { appOf, sheetOf } from "./setup.ts";
import { write, type Ctx } from "./write.ts";

// A table a page at a time (G4): pages read in order give every row listRows gives, once, in its order, whether the
// rows are counted exactly (read from an offset) or about (read in parts, a value at a time); counts are about past
// the limit; groups are counted and added up in SQL; and every page stays inside the person's access.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-pages";
const ID = { ada: "00000000-0000-4000-8000-0000000004a1", rita: "00000000-0000-4000-8000-0000000004a2", priya: "00000000-0000-4000-8000-0000000004a3" };
const NOW = new Date("2026-11-01T09:00:00Z");
const upTo = EXACT.upTo;
afterEach(() => {
  EXACT.upTo = upTo;
});

const file: CapabilityFile = {
  name: "Deals",
  icon: "handshake",
  sheets: [
    {
      id: "deals",
      name: "Deals",
      kind: "list",
      titleColumn: "customer",
      columns: [
        { id: "customer", name: "Customer", type: "text", required: true },
        { id: "value", name: "Value", type: "money" },
        { id: "closes", name: "Closes on", type: "date" },
        { id: "owner", name: "Owner", type: "person" },
        { id: "kind", name: "Kind", type: "choice", options: [{ id: "new", name: "New" }, { id: "renewal", name: "Renewal" }] },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "open", name: "Open", start: true },
        { id: "won", name: "Won", end: "final" },
        { id: "lost", name: "Lost", end: "exit" },
      ],
    },
  ],
  roles: [
    { id: "managers", name: "Managers", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit", "move_steps"], scope: "all" },
    { id: "owners", name: "Owners", members: { kind: "column", sheet: "deals", column: "owner" }, can: ["see"], scope: "own", scopeColumns: { deals: { column: "owner" } } },
  ],
  rules: [],
  later: [],
};

const ctx: Ctx = { company: C, person: ID.ada, way: "screen", today: "2026-11-01", now: NOW };
const read = <T,>(who: keyof typeof ID, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(sql, C, ID[who], NOW, fn);
const all = (who: keyof typeof ID, qy: PageQuery) => read(who, (call) => listRows(call, "deals", "deals", qy));

// Every page from the first, as the table asks for them (the cursor through its text, as the address carries it).
async function pages(who: keyof typeof ID, qy: PageQuery, big: boolean, size = 4): Promise<Row[]> {
  const out: Row[] = [];
  let at = firstPage(big);
  for (let i = 0; i < 100; i++) {
    const got = await read(who, (call) => {
      const app = appOf(call.setup, "deals");
      return pageRows(call, app, sheetOf(app, "deals"), qy, at, size);
    });
    out.push(...got.rows);
    if (!got.next) return out;
    at = cursorFrom(cursorText(got.next))!;
  }
  throw new Error("Pages never ended.");
}
const ids = (rs: Row[]) => rs.map((r) => r.id);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@pages.example", admin: true },
    { id: ID.rita, name: "Rita Patel", email: "rita@pages.example" },
    { id: ID.priya, name: "Priya Nair", email: "priya@pages.example" },
  ]);
  await installApp(sql, C, { key: "deals", id: "deals", file }, ID.ada);
  const owners = [ID.rita, ID.priya, null] as const;
  const kinds = ["new", "renewal", null] as const;
  const ops = [];
  for (let i = 0; i < 23; i++)
    ops.push({
      kind: "add" as const,
      app: "deals",
      sheet: "deals",
      values: { customer: `Customer ${String.fromCharCode(65 + ((i * 7) % 23))}${i % 4 === 0 ? " health" : ""}`, value: i % 5 === 0 ? null : ((i * 37) % 11) * 100_000, closes: i % 6 === 0 ? null : `2026-${String(1 + (i % 4)).padStart(2, "0")}-${String(1 + i).padStart(2, "0")}`, owner: owners[i % 3], kind: kinds[i % 3] },
    });
  const w = await write(sql, ctx, ops);
  // Some move on, so the steps differ.
  await write(sql, ctx, w.rows.filter((_, i) => i % 3 === 1).map((row) => ({ kind: "move" as const, app: "deals", sheet: "deals", row, step: "won" })));
  await write(sql, ctx, w.rows.filter((_, i) => i % 5 === 2).map((row) => ({ kind: "move" as const, app: "deals", sheet: "deals", row, step: "lost" })));
  await sql.unsafe(`update ${schemaFor(C)}.people set team = case id::text when $1 then 'Sales' when $2 then 'Engineering' end`, [ID.rita, ID.priya]);
  await sql.unsafe(`analyze ${schemaFor(C)}.deals__deals`);
});

const queries: [string, PageQuery][] = [
  ["the sheet's own order", {}],
  ["money, high to low", { sort: { column: "value", dir: "desc" } }],
  ["money, low to high", { sort: { column: "value", dir: "asc" } }],
  ["text, Z to A", { sort: { column: "customer", dir: "desc" } }],
  ["a date, latest first", { sort: { column: "closes", dir: "desc" } }],
  ["a step", { sort: { column: "status", dir: "asc" } }],
  ["a step, backwards", { sort: { column: "status", dir: "desc" } }],
  ["a choice", { sort: { column: "kind", dir: "desc" } }],
  ["a person", { sort: { column: "owner", dir: "asc" } }],
  ["a search", { search: "health" }],
  ["a filter on a person", { filters: [{ column: "owner", op: "in", values: [ID.rita] }] }],
  ["grouped by step, money high to low", { group: { column: "status" }, sort: { column: "value", dir: "desc" } }],
  ["grouped by person", { group: { column: "owner" } }],
  ["grouped by choice, sorted by it", { group: { column: "kind" }, sort: { column: "kind", dir: "asc" } }],
  ["grouped by month, by person", { group: { column: "closes", by: "month" }, sort: { column: "owner", dir: "desc" } }],
  ["grouped by the owner's team, money high to low (G5)", { group: { column: "owner", by: "team" }, sort: { column: "value", dir: "desc" } }],
  ["grouped by month, unsorted: by the date within each (G5)", { group: { column: "closes", by: "month" } }],
];

describe("a table a page at a time", () => {
  it.each(queries)("reads every row once, in order, a page at a time: %s", async (_, qy) => {
    const whole = ids(await all("ada", qy));
    expect(whole.length).toBeGreaterThan(0);
    expect(ids(await pages("ada", qy, false))).toEqual(whole);
    // Read in parts, as a big table is: the same rows in the same order.
    expect(ids(await pages("ada", qy, true))).toEqual(whole);
  });

  it("keeps every page inside the person's access, read either way", async () => {
    for (const [, qy] of queries) {
      const hers = ids(await all("rita", qy));
      for (const big of [false, true]) {
        const got = await pages("rita", qy, big, 3);
        expect(ids(got)).toEqual(hers);
        expect(got.every((r) => r.data.owner === ID.rita)).toBe(true);
      }
    }
    // A filter on someone else's rows finds nothing, page by page.
    expect(await pages("rita", { filters: [{ column: "owner", op: "in", values: [ID.priya] }] }, true)).toEqual([]);
    // Her count is her rows, exact or about.
    expect((await read("rita", (call) => countOf(call, appOf(call.setup, "deals"), sheetOf(appOf(call.setup, "deals"), "deals"), {}))).count).toEqual({ n: 8, about: false });
  });

  it("refuses nothing it can't read: a filter with a value that isn't a person matches no row", async () => {
    expect(await pages("ada", { filters: [{ column: "owner", op: "in", values: ["not-a-person"] }] }, true)).toEqual([]);
  });
});

describe("counts", () => {
  const count = (who: keyof typeof ID, qy: PageQuery = {}) => read(who, (call) => countOf(call, appOf(call.setup, "deals"), sheetOf(appOf(call.setup, "deals"), "deals"), qy));

  it("counts exactly, with the money added up, while that is quick", async () => {
    const got = await count("ada");
    expect(got.count).toEqual({ n: 23, about: false });
    const rows = await all("ada", {});
    expect(got.sums).toEqual({ value: rows.reduce((t, r) => t + ((r.data.value as number | null) ?? 0), 0) });
  });

  it("counts about past the limit, and leaves the sums out", async () => {
    EXACT.upTo = 5;
    const got = await count("ada");
    expect(got.count.about).toBe(true);
    // A table this small is estimated from what Postgres last counted of it, so the estimate is the count.
    expect(got.count.n).toBe(23);
    expect(got.sums).toBeNull();
    // Up to the limit it stays exact.
    EXACT.upTo = 6;
    expect((await count("ada", { search: "health" })).count).toEqual({ n: 6, about: false });
    // About inside the person's access too.
    expect((await count("rita")).count).toEqual({ n: 8, about: true });
  });
});

describe("groups in SQL", () => {
  const totals = (big: boolean, keys: string[]) => read("ada", (call) => groupTotals(call, appOf(call.setup, "deals"), sheetOf(appOf(call.setup, "deals"), "deals"), {}, { column: "status" }, keys, big));

  it("counts each group and adds up its money in one pass", async () => {
    const rows = await all("ada", {});
    const got = await totals(false, []);
    for (const step of ["open", "won", "lost"]) {
      const mine = rows.filter((r) => r.data.status === step);
      expect(got.get(step)).toEqual({ count: { n: mine.length, about: false }, sums: { value: mine.reduce((t, r) => t + ((r.data.value as number | null) ?? 0), 0) } });
    }
  });

  it("counts a big table's groups one at a time, about when large", async () => {
    EXACT.upTo = 5;
    const rows = await all("ada", {});
    const got = await totals(true, ["open", "lost"]);
    const lost = rows.filter((r) => r.data.status === "lost");
    expect(lost.length).toBeLessThanOrEqual(5);
    expect(got.get("lost")).toEqual({ count: { n: lost.length, about: false }, sums: { value: lost.reduce((t, r) => t + ((r.data.value as number | null) ?? 0), 0) } });
    expect(got.get("open")?.count.about).toBe(true);
    expect(got.get("open")?.sums).toBeNull();
  });

  it("counts a big month about when it alone holds more rows than are counted exactly, with no sums (decided Dec 9)", async () => {
    const every = await all("ada", {});
    const mine = await all("rita", {});
    const month = (r: Row) => String(r.data.closes ?? "").slice(0, 7);
    const months = [...new Set(every.map(month).filter(Boolean))];
    EXACT.upTo = 5;
    const got = await read("rita", (call) => groupTotals(call, appOf(call.setup, "deals"), sheetOf(appOf(call.setup, "deals"), "deals"), {}, { column: "closes", by: "month" }, months, true));
    const big = months.filter((m) => every.filter((r) => month(r) === m).length > 5);
    expect(big.length).toBeGreaterThan(0);
    for (const m of months) {
      const t = got.get(m)!;
      if (big.includes(m)) expect(t).toMatchObject({ count: { about: true }, sums: null });
      else expect(t.count).toEqual({ n: mine.filter((r) => month(r) === m).length, about: false });
    }
  });

  it("counts by the owner's team, either way, those with no team as one group (G5)", async () => {
    const rows = await all("ada", {});
    const team = (owner: unknown) => (owner === ID.rita ? "Sales" : owner === ID.priya ? "Engineering" : "");
    for (const big of [false, true]) {
      const got = await read("ada", (call) => groupTotals(call, appOf(call.setup, "deals"), sheetOf(appOf(call.setup, "deals"), "deals"), {}, { column: "owner", by: "team" }, ["Sales", "Engineering", ""], big));
      for (const k of ["Sales", "Engineering", ""]) expect(got.get(k)?.count.n).toBe(rows.filter((r) => team(r.data.owner) === k).length);
    }
  });
});
