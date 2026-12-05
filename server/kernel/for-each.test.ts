import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { auditEntries } from "@/db/schema";
import { kernelWorkspace } from "@/tests/kernel";
import { addForEach, forEachTargets, previewForEach } from "./for-each";
import { createRow, listRows } from "./rows";

// Add one for every row of … (0.7, S2): a fee card for every student of 6 A, previewed, then added all or none.

let k: Awaited<ReturnType<typeof kernelWorkspace>>;
let school: string;
let students: string[] = [];

const CLASSES = [
  { id: "6a", name: "6 A" },
  { id: "6b", name: "6 B" },
];

function schoolFile(admins: string[]) {
  return {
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
  };
}

beforeAll(async () => {
  k = await kernelWorkspace();
  school = await k.create(schoolFile([k.id.ada, k.id.maya]));
  for (let i = 1; i <= 32; i++) students.push((await k.as("ada", (tx, c) => createRow(tx, c, school, "students", { values: { name: `Student ${i}`, class: "6a" } }))).id);
  await k.as("ada", (tx, c) => createRow(tx, c, school, "students", { values: { name: "Other class", class: "6b" } }));
});

const input = (values: Record<string, unknown>, rowIds = students) => ({ rowIds, capId: school, sheetId: "fee_cards", values });
const cards = () => k.as("ada", (tx, c) => listRows(tx, c, school, "fee_cards"));

describe("a fee card for every student of 6 A", () => {
  it("previews 32 cards, saying how each question is answered, and adds nothing", async () => {
    const p = await k.as("ada", (tx, c) => previewForEach(tx, c, input({ term: "Term 1", amount: 1_500_000 })));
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
    const p = await k.as("ada", (tx, c) => previewForEach(tx, c, input({ amount: 1_500_000 })));
    expect(p.rows[0]!.problem).toMatch(/Term/);
    expect(await cards()).toHaveLength(0);
  });

  it("adds nothing when one can't be added, and says which and why", async () => {
    await expect(k.as("ada", (tx, c) => addForEach(tx, c, input({ amount: 1_500_000 })))).rejects.toThrow(/^Nothing was added: Student 1: .*Term/);
    expect(await cards()).toHaveLength(0);
  });

  it("lists the sheets to add to, those that link to Students first", async () => {
    const t = await k.as("ada", (tx, c) => forEachTargets(tx, c, students.slice(0, 2)));
    expect(t[0]).toMatchObject({ sheetName: "Fee cards", links: true });
    expect(t.some((x) => x.sheetName === "Students")).toBe(false);
  });

  it("an employee can't run it, even with a crafted request", async () => {
    await expect(k.as("maya", (tx, c) => addForEach(tx, c, input({ term: "Term 1", amount: 1_500_000 })))).rejects.toThrow("Only admins can do that.");
    expect(await cards()).toHaveLength(0);
  });

  it("adds all 32, each linked to its student with its class copied, and one Audit entry", async () => {
    const r = await k.as("ada", (tx, c) => addForEach(tx, c, input({ term: "Term 1", amount: 1_500_000 })));
    expect(r.ids).toHaveLength(32);
    const all = await cards();
    expect(all).toHaveLength(32);
    expect(new Set(all.map((c) => c.data.student))).toEqual(new Set(students));
    expect(all.every((c) => c.data.class === "6a" && c.data.term === "Term 1" && c.data.amount === 1_500_000)).toBe(true);
    const entries = await k.as("ada", (tx) => tx.select().from(auditEntries).where(and(eq(auditEntries.capabilityId, school), eq(auditEntries.event, "rows.added_for_each"))));
    expect(entries).toHaveLength(1);
    expect(entries[0]!.details).toMatchObject({ sheet: "Fee cards", rows: 32, from: "Students" });
    expect(entries[0]!.rowIds).toHaveLength(32);
  });

  it("is the same every time: the same rows and answers give the same cards", async () => {
    const a = await k.as("ada", (tx, c) => previewForEach(tx, c, input({ term: "Term 2", amount: 1_000_000 }, students.slice(0, 3))));
    const b = await k.as("ada", (tx, c) => previewForEach(tx, c, input({ term: "Term 2", amount: 1_000_000 }, students.slice(0, 3))));
    expect(a).toEqual(b);
  });
});
