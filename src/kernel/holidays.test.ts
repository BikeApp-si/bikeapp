import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { setupCompany } from "./company.ts";
import { eventsOf } from "./events.ts";
import { listHolidays, saveHolidays } from "./holidays.ts";

// Holidays a build finds in the policies (Bike 1's server/kernel/holidays.test.ts): kept with their page, by an
// admin, once per date, in their own company only.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-holidays";
const OTHER = "t-holidays-other";
const ADA = "00000000-0000-4000-8000-0000000000f1";
const MAYA = "00000000-0000-4000-8000-0000000000f2";
const FROM = { file: "Fernwood policies.pdf", page: 13 };

beforeAll(async () => {
  for (const c of [COMPANY, OTHER]) {
    await sql.unsafe(`drop schema if exists ${schemaFor(c)} cascade`);
    await setupCompany(sql, c, [
      { id: ADA, name: "Ada", email: "ada@h.dev", admin: true },
      { id: MAYA, name: "Maya", email: "maya@h.dev" },
    ]);
  }
});

const as = (by: string, list: Parameters<typeof saveHolidays>[3]) => sql.begin((tx) => saveHolidays(tx, COMPANY, by, list));

describe("holidays from the policies", () => {
  it("are kept with their page, once per date, with one Audit entry", async () => {
    const added = await as(ADA, [{ date: "2026-12-25", name: "Christmas Day", ...FROM }, { date: "2026-01-01", name: "New Year's Day", ...FROM }]);
    expect(added).toBe(2);
    expect(await as(ADA, [{ date: "2026-12-25", name: "Christmas", ...FROM }])).toBe(0);
    expect(await listHolidays(sql, COMPANY)).toEqual([
      { date: "2026-01-01", name: "New Year's Day", ...FROM },
      { date: "2026-12-25", name: "Christmas Day", ...FROM },
    ]);
    const entries = await eventsOf(sql, COMPANY, { event: ["holidays.saved"] });
    expect(entries.map((e) => e.details)).toEqual([{ holidays: 2, files: ["Fernwood policies.pdf"] }]);
  });

  it("only an admin keeps them, and only real dates", async () => {
    await expect(as(MAYA, [{ date: "2026-07-04", name: "Independence Day", ...FROM }])).rejects.toThrow();
    await expect(as(ADA, [{ date: "2026-02-30", name: "Nope", ...FROM }])).rejects.toThrow("isn't a date");
    await expect(as(ADA, [{ date: "2026-13-01", name: "Nope", ...FROM }])).rejects.toThrow("isn't a date");
  });

  it("another workspace sees none of them", async () => {
    expect(await listHolidays(sql, OTHER)).toEqual([]);
  });
});
