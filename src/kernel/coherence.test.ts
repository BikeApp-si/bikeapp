import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { checkCoherence, readCoherence, saveCoherence } from "./coherence.ts";
import { setupCompany } from "./company.ts";
import { worthALook, type OntologyInput } from "./ontology.ts";

// The coherence check's kernel side (Bike 1's server/kernel/coherence.test.ts): items name real apps and only numbers
// their texts have; one current result per company, saved by an admin; on 4e they come first, at most 5 in all.

const input = {
  capabilities: [
    { name: "Spend", text: "What happens by itself: A purchase over $2,000 goes to Krishna to approve." },
    { name: "Tools and budgets", text: "What happens by itself: Lena may renew a vendor up to $5,000." },
  ],
} as unknown as OntologyInput;

describe("the coherence check", () => {
  it("accepts items about real apps with numbers from their texts", () => {
    const items = [{ text: "Spend sends purchases over $2,000 to Krishna, but Tools and budgets lets Lena renew up to $5,000 without him.", capabilities: ["Spend", "Tools and budgets"] }];
    expect(checkCoherence(items, input)).toEqual([]);
  });

  it("refuses an app that isn't there and an invented amount", () => {
    const problems = checkCoherence([{ text: "Payroll pays over $9,000.", capabilities: ["Payroll"] }], input).join("\n");
    expect(problems).toContain('"Payroll" isn\'t an app');
    expect(problems).toContain("9000 isn't in the app texts");
  });

  it("comes first in Worth a look, at most 5 in all", () => {
    expect(worthALook([{ text: "A", capabilities: [] }, { text: "B", capabilities: [] }], ["c", "d", "e", "f"])).toEqual(["A", "B", "c", "d", "e"]);
  });
});

describe("the stored result", () => {
  const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
  const C = "t-coherence";
  const ADA = "00000000-0000-4000-8000-0000000000c1";
  const MAYA = "00000000-0000-4000-8000-0000000000c2";
  const as = (person: string) => ({ company: C, person, now: new Date("2026-10-27T15:00:00Z") });
  beforeAll(async () => {
    await sql.unsafe(`drop schema if exists ${q(schemaFor(C))} cascade`);
    await setupCompany(sql, C, [
      { id: ADA, name: "Ada Admin", email: "ada@coherence.example", admin: true },
      { id: MAYA, name: "Maya Chen", email: "maya@coherence.example" },
    ]);
  });
  afterAll(() => sql.end());

  it("is one current result, saved again in place, by an admin only", async () => {
    await saveCoherence(sql, as(ADA), "h1", [{ text: "A", capabilities: ["Spend"] }]);
    await saveCoherence(sql, as(ADA), "h2", []);
    expect(await readCoherence(sql, as(ADA))).toMatchObject({ inputHash: "h2", items: [] });
    await expect(saveCoherence(sql, as(MAYA), "h3", [])).rejects.toThrow();
  });
});
