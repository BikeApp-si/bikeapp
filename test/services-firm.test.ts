import { afterAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../src/appfile/file.ts";
import { connect } from "../src/db.ts";
import { asPerson, listRows } from "../src/kernel/reads.ts";
import { waitingFor } from "../src/kernel/waiting.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";
import { seedServicesFirm } from "./services-firm.ts";

// G4, Bike 1's seed/services-firm.test.ts: the seeded firm adds the professional services set through the kernel;
// approved time counts toward each project's budget at the rate in force on its day.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

describe("Kestrel Partners", () => {
  it("adds the set and its rows, and a second run changes nothing", async () => {
    const co = "t-firm-seed";
    await sql.unsafe(`drop schema if exists ${q(schemaFor(co))} cascade`);
    const { created, ids } = await seedServicesFirm(sql, co);
    expect(created).toBe(true);
    expect((await seedServicesFirm(sql, co)).created).toBe(false);
    const S = q(schemaFor(co));
    const apps = await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`);
    expect(apps.map((a) => a.file.name).sort()).toEqual(["Clients and contracts", "Hiring", "Onboarding", "Projects", "Spend", "Time off", "Timesheets"]);
    const now = new Date("2026-10-27T10:00:00+01:00");
    const as = <T>(user: string, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(sql, co, ids.get(user)!, now, fn);
    const projects = apps.find((a) => a.file.name === "Projects")!.id;
    const rows = await as("nina", (call) => listRows(call, projects, "projects"));
    const spent = Object.fromEntries(rows.map((r) => [r.data.name, [r.data.spent, r.data.remaining]]));
    // Brand refresh: 13 hours of Eva at €85. Ticketing app: 8 of Tim at €95 and 5 of Maja at €90.
    expect(spent).toEqual({ "Brand refresh": [110_500, 2_289_500], "Ticketing app": [121_000, 5_879_000], "Booking site": [772_000, 28_000] });
    const label = (w: { title: string; label: string | null }) => [w.title, w.label];
    expect((await waitingFor(sql, co, ids.get("marko")!, { at: now })).map(label)).toEqual([["Booking site", "Approve or reject"], ["Brand refresh", "Approve or reject"]]);
    expect((await waitingFor(sql, co, ids.get("nina")!, { at: now })).map(label)).toEqual([["Print proofs", "Approve or reject"]]);
    expect((await waitingFor(sql, co, ids.get("ana")!, { at: now })).map(label)).toEqual([["Test phones", "Approve or reject"]]);
    const time = apps.find((a) => a.file.name === "Timesheets")!.id;
    const jan = await as("jan", (call) => listRows(call, time, "time"));
    expect(new Set(jan.map((r) => r.data.person))).toEqual(new Set([ids.get("jan")]));
    const last = jan.find((r) => r.data.date === "2026-10-22")!;
    expect([last.data.rate, last.data.value]).toEqual([10_000, 40_000]);
  });
});
