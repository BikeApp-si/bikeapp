import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { addForEach, forEachTargets, previewForEach } from "./for-each.ts";
import { write, type Ctx } from "./write.ts";

// Add one for every row of … (0.7, S2): a fee card for every student of 6 A, previewed, then added all or none.
// Ported from Bike 1's server/kernel/for-each.test.ts; Bike 1's one Audit entry is one change set here.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-for-each";
const S = schemaFor(COMPANY);
const ADA = "00000000-0000-4000-8000-0000000000a1";
const MAYA = "00000000-0000-4000-8000-0000000000a2";
const as = (person: string): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-12-07" });
const students: string[] = [];

const CLASSES = [
  { id: "6a", name: "6 A" },
  { id: "6b", name: "6 B" },
];

const schoolFile = (admins: string[]): CapabilityFile => ({
  name: "School",
  icon: "school",
  sheets: [
    {
      id: "students",
      name: "Students",
      kind: "list",
      row: { one: "student", many: "students" },
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "class", name: "Class", type: "choice", options: CLASSES },
        { id: "left", name: "Left on", type: "date" },
      ],
    },
    {
      id: "fee_cards",
      name: "Fee cards",
      kind: "list",
      row: { one: "fee card", many: "fee cards" },
      titleColumn: "student",
      columns: [
        { id: "student", name: "Student", type: "link", link: { sheet: "students" }, required: true },
        { id: "class", name: "Class", type: "choice", options: CLASSES },
        { id: "term", name: "Term", type: "text", required: true },
        { id: "amount", name: "Amount", type: "money", required: true },
      ],
    },
  ],
  roles: [{ id: "admins", name: "Admins", members: { kind: "people", people: admins }, can: ["see", "add", "edit", "delete"], scope: "all" }],
  rules: [],
  later: [],
});

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ADA, name: "Ada", email: "ada@school.example", admin: true },
    { id: MAYA, name: "Maya", email: "maya@school.example" },
  ]);
  await installApp(sql, COMPANY, { key: "school", id: "school", file: schoolFile([ADA, MAYA]) });
  const w = await write(
    sql,
    as(ADA),
    Array.from({ length: 32 }, (_, i) => ({ kind: "add" as const, app: "school", sheet: "students", values: { name: `Student ${i + 1}`, class: "6a" } })),
  );
  students.push(...w.rows);
  await write(sql, as(ADA), [{ kind: "add", app: "school", sheet: "students", values: { name: "Other class", class: "6b" } }]);
});

const input = (values: Record<string, unknown>, rowIds = students) => ({ rowIds, app: "school", sheet: "fee_cards", values });
const cards = () => sql.unsafe(`select * from ${S}.school__fee_cards order by __seq`);

describe("a fee card for every student of 6 A", () => {
  it("previews 32 cards, saying how each question is answered, and adds nothing", async () => {
    const p = await previewForEach(sql, as(ADA), input({ term: "Term 1", amount: 1_500_000 }));
    expect(p.rows).toHaveLength(32);
    expect(p.rows.every((r) => r.problem === null)).toBe(true);
    expect(p.rows[0]!.title).toBe("Student 1");
    expect(p.columns.map(({ column, ...c }) => (column ? { ...c, asks: column.name } : c))).toEqual([
      { id: "student", name: "Student", how: "row" },
      { id: "class", name: "Class", how: "copied", from: "Class" },
      { id: "term", name: "Term", how: "asked", asks: "Term" },
      { id: "amount", name: "Amount", how: "asked", asks: "Amount" },
    ]);
    expect(await cards()).toHaveLength(0);
  });

  it("names the rows that can't be added, with why", async () => {
    const p = await previewForEach(sql, as(ADA), input({ amount: 1_500_000 }));
    expect(p.rows[0]!.problem).toMatch(/Term/);
    expect(await cards()).toHaveLength(0);
  });

  it("adds nothing when one can't be added, and says which and why", async () => {
    await expect(addForEach(sql, as(ADA), input({ amount: 1_500_000 }))).rejects.toThrow(/^Nothing was added: Student 1: .*Term/);
    expect(await cards()).toHaveLength(0);
  });

  it("lists the sheets to add to, those that link to Students first", async () => {
    const t = await forEachTargets(sql, as(ADA), students.slice(0, 2));
    expect(t[0]).toMatchObject({ sheetName: "Fee cards", links: true });
    expect(t.some((x) => x.sheetName === "Students")).toBe(false);
  });

  it("an employee can't run it, even with a crafted request", async () => {
    await expect(addForEach(sql, as(MAYA), input({ term: "Term 1", amount: 1_500_000 }))).rejects.toThrow("Only admins can do that.");
    expect(await cards()).toHaveLength(0);
  });

  it("adds all 32, each linked to its student with its class copied, and one Audit entry", async () => {
    const r = await addForEach(sql, as(ADA), input({ term: "Term 1", amount: 1_500_000 }));
    expect(r.ids).toHaveLength(32);
    const all = await cards();
    expect(all).toHaveLength(32);
    expect(new Set(all.map((c) => c.student))).toEqual(new Set(students));
    expect(all.every((c) => c.class === "6a" && c.term === "Term 1" && Number(c.amount) === 1_500_000)).toBe(true);
    const sets = await sql.unsafe(`select distinct change_set from ${S}.changes where sheet = 'fee_cards'`);
    expect(sets).toEqual([{ change_set: r.changeSet }]);
    const [counted] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${S}.changes where change_set = $1`, [r.changeSet]);
    expect(counted!.n).toBe(32);
  });

  it("is the same every time: the same rows and answers give the same cards", async () => {
    const a = await previewForEach(sql, as(ADA), input({ term: "Term 2", amount: 1_000_000 }, students.slice(0, 3)));
    const b = await previewForEach(sql, as(ADA), input({ term: "Term 2", amount: 1_000_000 }, students.slice(0, 3)));
    expect(a).toEqual(b);
  });
});

describe("refusals", () => {
  it("says plainly what can't be done", async () => {
    await expect(previewForEach(sql, as(ADA), input({}, []))).rejects.toThrow("Pick at least one row.");
    await expect(previewForEach(sql, as(ADA), input({}, ["00000000-0000-4000-8000-00000000ffff"]))).rejects.toThrow("One of those rows doesn't exist, or you can't see it.");
    const card = ((await cards())[0]!.__id) as string;
    await expect(previewForEach(sql, as(ADA), input({}, [students[0]!, card]))).rejects.toThrow("The rows picked must all be in one sheet.");
    await expect(previewForEach(sql, as(ADA), { rowIds: students, app: "nowhere", sheet: "x", values: {} })).rejects.toThrow("That app doesn't exist, or you can't see it.");
  });
});
