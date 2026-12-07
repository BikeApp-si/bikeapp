import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { PEOPLE } from "../../test/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { waitOnGaps } from "./plans/build-waits.ts";
import { checkImport, peopleKeys } from "./plans/import-check.ts";
import { waitingFor } from "./waiting.ts";
import { importIn, write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/import-gaps.test.ts. 4c's "Leave them for Lena to check": rows an import brings
// with required columns empty come in at the first step, wait on the person named until each is filled, and can't
// move on before. In Freewheel the build imports the rows with what they miss, then waits on the person for each gap
// (plans/build-waits.ts), in the same transaction.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-import-gaps";
const S = schemaFor(COMPANY);
const ADA = PEOPLE.wade;
const RITA = PEOPLE.krishna;
const AT = new Date("2026-12-06T12:00:00Z");
const as = (person: string): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-12-06" });

const spendFile = (): CapabilityFile => ({
  name: "Spend",
  icon: "wallet",
  sheets: [
    {
      id: "expenses",
      name: "Expenses",
      kind: "list",
      titleColumn: "what",
      columns: [
        { id: "what", name: "What for", type: "text", required: true },
        { id: "category", name: "Category", type: "choice", required: true, options: [{ id: "travel", name: "Travel" }, { id: "other", name: "Other" }] },
        { id: "amount", name: "Amount", type: "money", required: true },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "submitted", name: "Submitted", start: true },
        { id: "approved", name: "Approved" },
        { id: "paid", name: "Paid", end: "final" },
      ],
    },
  ],
  roles: [{ id: "admins", name: "Admins", members: { kind: "people", people: [ADA, RITA] }, can: ["see", "add", "edit", "move_steps"], scope: "all" }],
  rules: [],
  later: [],
});

const TABLE = [
  ["What", "Category", "Amount", "Status"],
  ["Taxi", "Travel", "40", "Paid"],
  ["Lunch", "", "25", "Paid"],
  ["Hotel", "", "abc", "Paid"], // unreadable amount: left out, not a gap
];
const MAPPING = [
  { from: "What", to: "What for", format: null, values: [] },
  { from: "Category", to: "Category", format: null, values: [] },
  { from: "Amount", to: "Amount", format: null, values: [] },
  { from: "Status", to: "Status", format: null, values: [] },
];

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ADA, name: "Ada", email: "ada@spend.example", admin: true },
    { id: RITA, name: "Rita", email: "rita@spend.example" },
  ]);
  await installApp(sql, COMPANY, { key: "spend", id: "spend", file: spendFile() });
});

// An import with gaps, as a build makes it: the rows, then a wait on the person for each gap, in one transaction.
const importWithGaps = (rows: { values: Record<string, unknown>; missing?: string[] }[], gaps: { personId: string; label: string; columns: string[] }) =>
  sql.begin(async (tx) => {
    const done = await importIn(tx, as(ADA), "spend", "expenses", rows);
    await waitOnGaps(tx, { company: COMPANY, today: "2026-12-06", now: AT }, "spend", "expenses", gaps);
    return done;
  });
const one = async (id: string) => (await sql.unsafe(`select * from ${S}.spend__expenses where __id = $1`, [id]))[0]!;

describe("rows with empty required columns from an import", () => {
  it("the import check keeps them apart, at the first step, from rows it can't read", () => {
    const out = checkImport(spendFile().sheets[0]!, TABLE, MAPPING, peopleKeys([]));
    expect(out.rows.map((r) => r.values.what)).toEqual(["Taxi"]);
    expect(out.gaps).toEqual([{ row: "Lunch", values: { what: "Lunch", amount: 2500, status: "submitted" }, missing: ["category"] }]);
  });

  it("come in waiting on the person named, fill one column at a time, and move on once filled", async () => {
    const out = checkImport(spendFile().sheets[0]!, TABLE, MAPPING, peopleKeys([]));
    const { rows } = await importWithGaps([...out.rows, ...out.gaps.map((g) => ({ values: g.values, missing: g.missing }))], { personId: RITA, label: "Fill in the category", columns: ["category"] });
    const lunch = rows[1]!;
    expect((await sql.unsafe(`select 1 from ${S}.spend__expenses`)).length).toBe(2);
    const rita = await waitingFor(sql, COMPANY, RITA, { at: AT });
    expect(rita.map((w) => [w.title, w.label, w.step])).toEqual([["Lunch", "Fill in the category", "Submitted"]]);

    // Another edit works while the category is still empty; moving on doesn't.
    await write(sql, as(RITA), [{ kind: "change", app: "spend", sheet: "expenses", row: lunch, values: { amount: 2600 } }]);
    await expect(write(sql, as(RITA), [{ kind: "move", app: "spend", sheet: "expenses", row: lunch, step: "approved" }])).rejects.toThrow("Lunch needs Category filled in before it moves on.");

    await write(sql, as(RITA), [{ kind: "change", app: "spend", sheet: "expenses", row: lunch, values: { category: "other" } }]);
    expect(await waitingFor(sql, COMPANY, RITA, { at: AT })).toEqual([]);
    await write(sql, as(RITA), [{ kind: "move", app: "spend", sheet: "expenses", row: lunch, step: "approved" }]);
    expect((await one(lunch)).status).toBe("approved");
  });

  it("an ordinary edit still can't leave a required column empty", async () => {
    const [taxi] = await sql.unsafe(`select __id from ${S}.spend__expenses where what = 'Taxi'`);
    await expect(write(sql, as(ADA), [{ kind: "change", app: "spend", sheet: "expenses", row: taxi!.__id, values: { category: null } }])).rejects.toThrow("Category is required.");
  });

  it("refuses someone who isn't in People", async () => {
    await expect(importWithGaps([], { personId: randomUUID(), label: "Fill in", columns: ["category"] })).rejects.toThrow("isn't in People");
  });
});

describe("a link column and a file", () => {
  it("can't be filled from a file's text: the mapping is sent back, and rows miss it as a gap", () => {
    const sheet = { ...spendFile().sheets[0]!, columns: [...spendFile().sheets[0]!.columns, { id: "trip", name: "Trip", type: "link" as const, required: true, link: { sheet: "trips" } }] };
    const table = [["What", "Category", "Amount", "Trip"], ["Taxi", "Travel", "40", "Berlin offsite"]];
    const out = checkImport(sheet, table, [...MAPPING.slice(0, 3), { from: "Trip", to: "Trip", format: null, values: [] }], peopleKeys([]));
    expect(out.problems).toEqual(["Trip links to another sheet, so a file can't fill it; leave it unmapped."]);
    expect(out.gaps.map((g) => g.missing)).toEqual([["trip"]]);
  });

  it("nor can a file column: a Yes / No receipt column isn't a receipt", () => {
    const sheet = { ...spendFile().sheets[0]!, columns: [...spendFile().sheets[0]!.columns, { id: "receipt", name: "Receipt", type: "file" as const }] };
    const table = [["What", "Category", "Amount", "Receipt"], ["Taxi", "Travel", "40", "Yes"]];
    const out = checkImport(sheet, table, [...MAPPING.slice(0, 3), { from: "Receipt", to: "Receipt", format: null, values: [] }], peopleKeys([]));
    expect(out.problems).toEqual(["Receipt holds an uploaded file, so a file's text can't fill it; leave it unmapped."]);
    expect(out.rows).toHaveLength(1);
  });
});

describe("a build's history", () => {
  it("comes in without starting rules; an ordinary import still starts them", async () => {
    const file = spendFile();
    const withRule: CapabilityFile = {
      ...file,
      name: "Spend with approvals",
      rules: [{ id: "approve", text: "Rita approves each new expense.", reading: { when: "w", then: "t" }, trigger: { kind: "row_created", sheet: "expenses" }, actions: [{ kind: "ask_person", person: RITA, step: "submitted", label: "Approve" }], enabled: true }],
    };
    await installApp(sql, COMPANY, { key: "approvals", id: "approvals", file: withRule });
    const rows = [{ values: { what: "Taxi", category: "travel", amount: 4000, status: "submitted" } }];
    await sql.begin((tx) => importIn(tx, as(ADA), "approvals", "expenses", rows, { history: true }));
    expect((await waitingFor(sql, COMPANY, RITA, { app: "approvals", at: AT })).length).toBe(0);
    await sql.begin((tx) => importIn(tx, as(ADA), "approvals", "expenses", rows));
    expect((await waitingFor(sql, COMPANY, RITA, { app: "approvals", at: AT })).length).toBe(1);
  });
});
