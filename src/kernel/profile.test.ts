import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedFernwood } from "../../test/fernwood-seeded.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { capabilityProfile } from "./profile.ts";
import { asPerson, listRows } from "./reads.ts";

// From Bike 1's server/kernel/profile.test.ts. C3: the counts the Customize advisor reads, on the seeded Fernwood.
// Right, only over the rows the person may see, and never a value someone typed.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-profile";
const NOW = new Date("2026-10-27T15:00:00Z");
let ids: Map<string, string>;
let contracts: string;
const as = <T>(n: string, fn: (call: Parameters<Parameters<typeof asPerson>[4]>[0]) => Promise<T>) => asPerson(sql, C, ids.get(n)!, NOW, fn);

beforeAll(async () => {
  ({ ids } = await seedFernwood(sql, C));
  const apps = await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${q(schemaFor(C))}.apps a join ${q(schemaFor(C))}.app_versions v on v.app = a.id and v.version = a.version`);
  contracts = apps.find((a) => a.file.name === "Customer contracts")!.id;
}, 120_000);

describe("capabilityProfile", () => {
  it("counts rows, empty questions and steps used, as the admin sees them", async () => {
    const p = await as("wade", (call) => capabilityProfile(call, contracts));
    const all = await as("wade", (call) => listRows(call, contracts, "contracts"));
    const sheet = p.find((s) => s.sheet === "Contracts")!;
    expect(sheet.rows).toBe(all.length);
    const signed = all.filter((x) => !x.data.signed_contract || (Array.isArray(x.data.signed_contract) && !x.data.signed_contract.length)).length;
    expect(sheet.empty["Signed contract"] ?? 0).toBe(signed);
    // Every step count is a step of the capability, and they add up to the rows with a step.
    expect(sheet.used.Status!.every((u) => ["Draft", "Signed", "Legal review", "Active", "Renewal due", "Renewed", "Ended"].includes(u.name))).toBe(true);
    expect(sheet.used.Status!.reduce((n, u) => n + u.rows, 0)).toBe(all.length);
  });

  it("covers only the rows the person may see", async () => {
    const mine = await as("rita", (call) => listRows(call, contracts, "contracts"));
    const p = await as("rita", (call) => capabilityProfile(call, contracts));
    expect(p.find((s) => s.sheet === "Contracts")!.rows).toBe(mine.length);
    expect(mine.length).toBeLessThan((await as("wade", (call) => listRows(call, contracts, "contracts"))).length);
  });

  it("never carries a value someone typed", async () => {
    const all = await as("wade", (call) => listRows(call, contracts, "contracts"));
    const sent = JSON.stringify(await as("wade", (call) => capabilityProfile(call, contracts)));
    for (const row of all) expect(sent).not.toContain(String(row.data.customer));
  });

  it("is empty for someone who can't see the capability", async () => {
    expect(await as("maya", (call) => capabilityProfile(call, contracts))).toEqual([]);
  });
});
