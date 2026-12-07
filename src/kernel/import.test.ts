import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { contractsFile, PEOPLE } from "../../test/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, KernelError, setupCompany } from "./company.ts";
import { importRows, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/rows.test.ts (importRows) and server/mcp/import-rows.test.ts (the kernel half of
// import_rows): many rows in one change set, all or nothing, each at its step, matched on a unique question so sending
// them again changes rather than doubles. The MCP tool's words come with F6.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-import";
const S = schemaFor(COMPANY);
const WADE = PEOPLE.wade;
const as = (): Ctx => ({ company: COMPANY, person: WADE, way: "screen", today: "2026-12-06" });

const file = contractsFile();
file.sheets[0]!.columns.splice(1, 0, { id: "ref", name: "Contract no", type: "text", unique: true });

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [{ id: WADE, name: "Wade", email: "wade@fernwood.example", admin: true }]);
  await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file });
});

const rows = () => sql.unsafe(`select ref, customer, value, status from ${S}.contracts__contracts order by __seq`);
const refused = (p: Promise<unknown>) => p.then(() => "saved", (e: unknown) => (e instanceof KernelError ? e.message : Promise.reject(e)));

describe("importRows", () => {
  it("is all or nothing, at any step, in one change set made by an import", async () => {
    expect(
      await refused(importRows(sql, as(), "contracts", "contracts", [{ values: { customer: "Lumen Retail", value: 2_400_000, status: "active" } }, { values: { customer: "Broken" } }])),
    ).toBe("Row 2: Value a year is required.");
    expect(await rows()).toEqual([]);
    const w = await importRows(sql, as(), "contracts", "contracts", [{ values: { ref: "C-1", customer: "Lumen Retail", value: 2_400_000, status: "active" } }]);
    expect(w).toMatchObject({ added: 1, updated: 0 });
    expect((await rows())[0]).toMatchObject({ customer: "Lumen Retail", status: "active" });
    const [set] = await sql.unsafe(`select way from ${S}.change_sets where id = $1`, [w.changeSet]);
    expect(set!.way).toBe("import");
  });

  it("sent again with a change and a new row, changes the matched rows and adds only the new one", async () => {
    const w = await importRows(
      sql,
      as(),
      "contracts",
      "contracts",
      [{ values: { ref: " c-1", customer: "Lumen Retail", value: 2_400_000, status: "renewed" } }, { values: { ref: "C-2", customer: "Kova", value: 900_000 } }],
      { match: "ref" },
    );
    expect(w).toMatchObject({ added: 1, updated: 1 });
    expect((await rows()).map((r) => [r.customer, r.status])).toEqual([["Lumen Retail", "renewed"], ["Kova", "draft"]]);
  });

  it("matches only on a unique question", async () => {
    expect(await refused(importRows(sql, as(), "contracts", "contracts", [{ values: { customer: "Kova", value: 1 } }], { match: "customer" }))).toBe(
      "Customer isn't kept unique, so rows can't be matched on it. Keep it unique in Customize first.",
    );
  });
});
