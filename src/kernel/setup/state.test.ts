import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../../db.ts";
import { schemaFor } from "../../tables/apply.ts";
import { setupCompany } from "../company.ts";
import { openSetup, readSetup, setupDone, writeSetup } from "./state.ts";

// Where setup is (Bike 1's server/kernel/setup/state.ts, whose refusals no Bike 1 test mentions): admins only; a step
// that is over, a reading still working, and a finished setup are refused in Bike 1's words.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-setup-state";
const ADA = "00000000-0000-4000-8000-0000000000d1";
const MAYA = "00000000-0000-4000-8000-0000000000d2";
const NOW = new Date("2026-10-28T12:00:00Z");

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ADA, name: "Ada", email: "ada@s.dev", admin: true },
    { id: MAYA, name: "Maya", email: "maya@s.dev" },
  ]);
});

describe("setup's state", () => {
  it("starts on the organization, for admins only", async () => {
    expect(await readSetup(sql, COMPANY, ADA)).toEqual({ state: { step: "organization", messages: [] }, doneAt: null });
    await expect(readSetup(sql, COMPANY, MAYA)).rejects.toThrow("Only admins");
    expect(await setupDone(sql, COMPANY)).toBe(false);
  });

  it("refuses a step that is over and a reading still working, until it has stopped", async () => {
    await writeSetup(sql, COMPANY, ADA, { step: "team", messages: [{ from: "bike", status: "working", since: NOW.toISOString() }] });
    await expect(openSetup(sql, COMPANY, ADA, "organization", NOW)).rejects.toThrow("That step is over. Reload the page.");
    await expect(openSetup(sql, COMPANY, ADA, "team", NOW)).rejects.toThrow("Bike is still reading the last message.");
    expect((await openSetup(sql, COMPANY, ADA, "team", new Date(NOW.getTime() + 11 * 60_000))).step).toBe("team");
  });

  it("can't be changed once it is done", async () => {
    await writeSetup(sql, COMPANY, ADA, { step: "done", messages: [], done: { leftOut: [], noManager: [] } }, { finish: true, at: NOW });
    expect(await setupDone(sql, COMPANY)).toBe(true);
    await expect(openSetup(sql, COMPANY, ADA, "done", NOW)).rejects.toThrow("Setup is done. Make changes in People.");
  });
});
