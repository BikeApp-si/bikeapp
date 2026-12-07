import { afterAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../src/appfile/file.ts";
import { connect } from "../src/db.ts";
import { asPerson, listRows } from "../src/kernel/reads.ts";
import { waitingFor } from "../src/kernel/waiting.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";
import { seedSchool } from "./school.ts";

// G3, Bike 1's seed/school.test.ts: the seeded school adds the CBSE set through the kernel, and its fee cards come from
// the set's company rule.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

describe("Greenfield Public School", () => {
  it("adds the set and its rows, and a second run changes nothing", async () => {
    const co = "t-school-seed";
    await sql.unsafe(`drop schema if exists ${q(schemaFor(co))} cascade`);
    const { created, ids } = await seedSchool(sql, co);
    expect(created).toBe(true);
    expect((await seedSchool(sql, co)).created).toBe(false);
    const S = q(schemaFor(co));
    const apps = await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`);
    expect(apps.map((a) => a.file.name).sort()).toEqual(["Admissions", "Attendance", "Classes and students", "Exams and report cards", "Fees", "Staff leave"]);
    const now = new Date("2026-10-27T10:00:00+05:30");
    const fees = apps.find((a) => a.file.name === "Fees")!.id;
    const cards = await asPerson(sql, co, ids.get("sunita")!, now, (call) => listRows(call, fees, "cards"));
    expect(cards.map((c) => [c.data.year_fee, c.data.owing])).toEqual([[5_400_000, 4_050_000], [5_400_000, 5_400_000], [5_400_000, 5_400_000]]);
    expect(await waitingFor(sql, co, ids.get("rahul")!, { at: now })).toEqual([]);
  });
});
