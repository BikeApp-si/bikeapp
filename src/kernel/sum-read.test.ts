import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { asPerson, findRow } from "./reads.ts";
import { write, type Ctx } from "./write.ts";

// A total over a computed column that reads another row through a link (Onboarding's Seats › Counts, which reads its
// plan's step, summed on Tools). That column has no column in its table, so each row's value is worked out, then added.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-sum-read";
const S = schemaFor(COMPANY);
const ADA = "00000000-0000-4000-8000-000000000a01";
const NOW = new Date("2026-10-27T15:00:00Z");
const as: Ctx = { company: COMPANY, person: ADA, way: "screen", today: "2026-10-27", now: NOW };
const everyone = { id: "all", name: "Everyone", members: { kind: "everyone" as const }, can: ["see" as const, "add" as const, "edit" as const, "delete" as const], scope: "all" as const };

const file = (): CapabilityFile => ({
  name: "Seats",
  icon: "list",
  sheets: [
    {
      id: "plans",
      name: "Plans",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "factor", name: "Factor", type: "number" },
      ],
    },
    {
      id: "tools",
      name: "Tools",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "seats", name: "Seats", type: "number" },
        { id: "with", name: "With new starters", type: "computed", result: "number", expr: { op: "add", args: [{ col: "seats" }, { sumOf: { sheet: "seats", column: "counts", by: "tool" } }] } },
      ],
    },
    {
      id: "seats",
      name: "Seats",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Seat", type: "text", required: true },
        { id: "plan", name: "Plan", type: "link", link: { sheet: "plans" } },
        { id: "tool", name: "Tool", type: "link", link: { sheet: "tools", pick: true } },
        { id: "counts", name: "Counts", type: "computed", result: "number", expr: { col: "factor", via: "plan" } },
      ],
    },
  ],
  roles: [everyone],
  rules: [],
  later: [],
});

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [{ id: ADA, name: "Ada Admin", email: "ada@seats.example", admin: true }]);
  await installApp(sql, COMPANY, { key: "seats", id: "seats", file: file() });
});

const add = async (sheet: string, values: Record<string, unknown>) => (await write(sql, as, [{ kind: "add", app: "seats", sheet, values }])).rows[0]!;
const getRow = (id: string) => asPerson(sql, COMPANY, ADA, NOW, (call) => findRow(call, id, call.setup.apps)).then((f) => f.row);

describe("a total over a column worked out from a linked row", () => {
  it("adds up each row's value as it is read", async () => {
    const figma = await add("tools", { name: "Figma", seats: 10 });
    const two = await add("plans", { name: "Ana", factor: 2 });
    const three = await add("plans", { name: "Jon", factor: 3 });
    await add("seats", { name: "Ana's seat", plan: two, tool: figma });
    await add("seats", { name: "Jon's seat", plan: three, tool: figma });
    expect(Number((await getRow(figma)).data.with)).toBe(15);
  });
});
