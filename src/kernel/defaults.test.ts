import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/linked-defaults.test.ts (E1): a candidate's Hiring manager comes from its opening
// when it is added, before its access is checked, so a manager who sees candidates by Hiring manager can add one to
// their own opening.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-defaults";
const S = schemaFor(COMPANY);
const ID = { ada: "00000000-0000-4000-8000-0000000000a1", priya: "00000000-0000-4000-8000-0000000000a2", rita: "00000000-0000-4000-8000-0000000000a3" };
const as = (who: keyof typeof ID): Ctx => ({ company: COMPANY, person: ID[who], way: "screen", today: "2026-12-06" });

const hiringFile = (required = false): CapabilityFile => ({
  name: "Hiring",
  icon: "briefcase-business",
  sheets: [
    { id: "openings", name: "Openings", kind: "list", titleColumn: "role", columns: [{ id: "role", name: "Role", type: "text", required: true }, { id: "manager", name: "Hiring manager", type: "person" }] },
    {
      id: "candidates",
      name: "Candidates",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "opening", name: "Opening", type: "link", link: { sheet: "openings" } },
        { id: "manager", name: "Hiring manager", type: "person", required, default: { kind: "expr", expr: { col: "manager", via: "opening" } } },
      ],
    },
  ],
  roles: [
    { id: "recruiters", name: "Recruiters", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit", "delete"], scope: "all" },
    { id: "managers", name: "Hiring managers", members: { kind: "everyone" }, can: ["see", "add"], scope: "own", scopeColumns: { openings: { column: "manager" }, candidates: { column: "manager" } } },
  ],
  rules: [],
  later: [],
});

const opening: Record<string, string> = {};
const add = async (who: keyof typeof ID, app: string, sheet: string, values: Record<string, unknown>) => (await write(sql, as(who), [{ kind: "add", app, sheet, values }])).rows[0]!;
const managerOf = async (app: string, id: string) => (await sql.unsafe(`select manager from ${S}.${app}__candidates where __id = $1`, [id]))[0]!.manager;

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ID.ada, name: "Ada", email: "ada@hiring.example", admin: true },
    { id: ID.priya, name: "Priya", email: "priya@hiring.example" },
    { id: ID.rita, name: "Rita", email: "rita@hiring.example" },
  ]);
  await installApp(sql, COMPANY, { key: "hiring", id: "hiring", file: hiringFile() });
  for (const [role, who] of [["Designer", "priya"], ["Engineer", "rita"]] as const) opening[who] = await add("ada", "hiring", "openings", { role, manager: ID[who] });
});

describe("a default that reads a linked row", () => {
  it("is filled from the linked row when the row is added", async () => {
    expect(await managerOf("hiring", await add("ada", "hiring", "candidates", { name: "Lea", opening: opening.priya }))).toBe(ID.priya);
  });

  it("is filled before access is checked, so a manager adds to their own opening (another's they can't even pick)", async () => {
    expect(await managerOf("hiring", await add("priya", "hiring", "candidates", { name: "Ivo", opening: opening.priya }))).toBe(ID.priya);
    await expect(add("priya", "hiring", "candidates", { name: "Ana", opening: opening.rita })).rejects.toThrow("Opening must be a row you can see.");
  });

  it("keeps a value given by hand", async () => {
    expect(await managerOf("hiring", await add("ada", "hiring", "candidates", { name: "Tom", opening: opening.priya, manager: ID.rita }))).toBe(ID.rita);
  });

  it("stays empty with no linked row, and a required one is then refused in plain words", async () => {
    expect(await managerOf("hiring", await add("ada", "hiring", "candidates", { name: "Eva" }))).toBeNull();
    await installApp(sql, COMPANY, { key: "strict", id: "strict", file: hiringFile(true) });
    const o = await add("ada", "strict", "openings", { role: "Writer", manager: ID.priya });
    await expect(add("ada", "strict", "candidates", { name: "Eva" })).rejects.toThrow("Hiring manager is required.");
    expect(await managerOf("strict", await add("ada", "strict", "candidates", { name: "Nik", opening: o }))).toBe(ID.priya);
  });
});
