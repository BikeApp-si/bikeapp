import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../../appfile/file.ts";
import { PEOPLE } from "../../../test/fixtures.ts";
import { connect } from "../../db.ts";
import { schemaFor } from "../../tables/apply.ts";
import { installApp, setupCompany } from "../company.ts";
import { write, type Ctx } from "../write.ts";
import { applyCustomize } from "./apply.ts";
import { compileCustomize } from "./compile.ts";
import type { CustomizeChange } from "./draft.ts";

// From Bike 1's server/kernel/customize/n1.test.ts (N1, Dec 6): a choice made text is retyped in place on a sheet
// with no rows and kept beside it otherwise; a unique question refuses a second row with the same value from any
// write. The rest of Bike 1's N1 tests are in apply.test.ts and the chat's customize-n1 test.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-customize-n1";
const S = schemaFor(COMPANY);
const WADE = PEOPLE.wade;
const as = (person: string): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-12-06", now: new Date("2026-12-06T10:00:00Z") });

const pipeline = (wade: string): CapabilityFile => ({
  name: "Sales pipeline",
  icon: "briefcase",
  sheets: [
    {
      id: "deals",
      name: "Deals",
      kind: "list",
      row: { one: "deal", many: "deals" },
      titleColumn: "name",
      columns: [
        { id: "name", name: "Deal", type: "text", required: true },
        { id: "crm", name: "CRM id", type: "text" },
        { id: "plan", name: "Plan", type: "choice", options: [{ id: "starter", name: "Starter" }, { id: "growth", name: "Growth" }] },
        { id: "source", name: "Source", type: "text", required: true },
        { id: "note", name: "Note", type: "text" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "new", name: "New", start: true },
        { id: "trial", name: "Trial" },
        { id: "brief", name: "First brief" },
        { id: "won", name: "Won", end: "final" },
      ],
    },
  ],
  roles: [{ id: "sales", name: "Sales", members: { kind: "people", people: [wade] }, can: ["see", "add", "edit", "delete", "move_steps", "customize"], scope: "all" }],
  rules: [],
  later: [],
});

describe("on a sheet with no rows, anything goes", () => {
  it("compiles a choice made text in place when the sheet is empty, and kept beside it when it may hold rows", () => {
    const file = pipeline(WADE);
    const ask: CustomizeChange = { kind: "set_type", sheet: "Deals", retype: { column: "Plan", type: "text", options: null }, explain: "Plan becomes text", part: "Plan as text" } as CustomizeChange;
    const world = { capId: "x", files: new Map([["x", file]]), people: new Map<string, string>() };
    expect(compileCustomize([ask], { ...world, empty: new Set(["deals"]) }).changes).toEqual([{ kind: "set_type", sheet: "deals", column: "plan", type: "text" }]);
    expect(compileCustomize([ask], world).changes).toEqual([{ kind: "choice_as_text", sheet: "deals", column: "plan" }]);
  });
});

describe("a unique question", () => {
  beforeAll(async () => {
    await sql.unsafe(`drop schema if exists "${S}" cascade`);
    await setupCompany(sql, COMPANY, [{ id: WADE, name: "Wade Admin", email: "wade@n1.example", admin: true }]);
    await installApp(sql, COMPANY, { key: "pipeline", id: "pipeline", file: pipeline(WADE) });
    for (const [name, plan, crm] of [["Northwind", "starter", "N-1"], ["Kova", "growth", "K-1"], ["Orbit", null, "n-1 "]] as const)
      await write(sql, as(WADE), [{ kind: "add", app: "pipeline", sheet: "deals", values: { name, source: "Web", ...(plan ? { plan } : {}), crm } }]);
  });

  it("refuses a second row with the same value, from adding or changing a row, case and spaces aside", async () => {
    const deals = await sql.unsafe<{ __id: string }[]>(`select __id from "${S}".pipeline__deals order by __seq`);
    const change = (row: string, values: Record<string, unknown>) => write(sql, as(WADE), [{ kind: "change", app: "pipeline", sheet: "deals", row: String(row), values }]);
    // Orbit's CRM id clashes with Northwind's; it's changed, then the question is kept unique.
    await change(deals[2]!.__id, { crm: "O-1" });
    const version = (await sql.unsafe<{ version: number }[]>(`select version from "${S}".apps where id = 'pipeline'`))[0]!.version;
    await applyCustomize(sql, as(WADE), "pipeline", [{ kind: "set_unique", sheet: "deals", column: "crm", unique: true }], { basedOn: version });
    await expect(write(sql, as(WADE), [{ kind: "add", app: "pipeline", sheet: "deals", values: { name: "Lumen", source: "Web", crm: " k-1" } }])).rejects.toThrow("CRM id must be unique: another deal already has “k-1”.");
    await expect(change(deals[0]!.__id, { crm: "O-1" })).rejects.toThrow("CRM id must be unique: another deal already has “O-1”.");
    // A row keeps its own value; a new value is fine.
    await change(deals[0]!.__id, { crm: "N-1", name: "Northwind Labs" });
    await write(sql, as(WADE), [{ kind: "add", app: "pipeline", sheet: "deals", values: { name: "Lumen", source: "Web", crm: "L-1" } }]);
  });
});
