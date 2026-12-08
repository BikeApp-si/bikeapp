import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { findLoop } from "./rule-graph.ts";

// Ported from Bike 1's server/kernel/rule-graph.test.ts: findLoop unchanged, and a file that closes a circle through
// another app is never installed. (Deleting an app and its connections comes with F11.)

const rule = (id: string, r: Omit<Rule, "id" | "text" | "reading" | "enabled">): Rule => ({ id, text: `Rule ${id}.`, reading: { when: "w", then: "t" }, enabled: true, ...r });

// Candidates (with steps) and Plans, each a capability, joined by rules in both directions.
const hiring = (rules: Rule[]): CapabilityFile => ({
  name: "Hiring",
  icon: "briefcase",
  sheets: [
    {
      id: "candidates",
      name: "Candidates",
      kind: "list",
      titleColumn: "name",
      columns: [{ id: "name", name: "Name", type: "text" }, { id: "note", name: "Note", type: "text" }, { id: "stage", name: "Stage", type: "step" }],
      steps: [{ id: "applied", name: "Applied", start: true }, { id: "hired", name: "Hired", end: "final" }],
    },
  ],
  roles: [],
  rules,
  later: [],
});
const onboarding = (rules: Rule[]): CapabilityFile => ({
  name: "Onboarding",
  icon: "user-check",
  sheets: [{ id: "plans", name: "Plans", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text" }, { id: "candidate", name: "Candidate", type: "link", link: { capability: "H", sheet: "candidates" } }] }],
  roles: [],
  rules,
  later: [],
});

const START = rule("start", { trigger: { kind: "enters_step", sheet: "candidates", step: "hired" }, actions: [{ kind: "create_row_in", target: { capability: "O", sheet: "plans" }, map: { name: { col: "name" } } }] });
const BACK = rule("back", { trigger: { kind: "row_created", sheet: "plans" }, actions: [{ kind: "update_row_in", target: { capability: "H", sheet: "candidates" }, via: "candidate", map: { stage: "hired" } }] });

describe("findLoop", () => {
  it("finds a rule that sets itself off again through another capability", () => {
    expect(findLoop(new Map([["H", hiring([START])], ["O", onboarding([BACK])]]))).toBe(
      "These rules would set each other off in a circle: “Rule start” (Hiring) → “Rule back” (Onboarding) → “Rule start” (Hiring).",
    );
  });

  it("lets a hand-off go one way, and leaves a circle inside one capability to the 3-level limit", () => {
    expect(findLoop(new Map([["H", hiring([START])], ["O", onboarding([])]]))).toBeNull();
    const self = rule("self", { trigger: { kind: "field_changed", sheet: "candidates", field: "note" }, actions: [{ kind: "update_row_in", target: { sheet: "candidates" }, via: "name", map: { note: "x" } }] });
    expect(findLoop(new Map([["H", hiring([self])]]))).toBeNull();
  });

  it("ignores rules that are switched off", () => {
    expect(findLoop(new Map([["H", hiring([START])], ["O", onboarding([{ ...BACK, enabled: false }])]]))).toBeNull();
  });
});

describe("saving", () => {
  const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
  afterAll(() => sql.end());
  const COMPANY = "t-rule-graph";
  const fix = (f: CapabilityFile) => JSON.parse(JSON.stringify(f).replaceAll('"H"', '"hiring"').replaceAll('"O"', '"onboarding"')) as CapabilityFile;

  beforeAll(async () => {
    await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
    await setupCompany(sql, COMPANY, [{ id: "00000000-0000-4000-8000-0000000000c1", name: "Ada", email: "ada@graph.example", admin: true }]);
    await installApp(sql, COMPANY, { key: "hiring", id: "hiring", file: hiring([]) });
    await installApp(sql, COMPANY, { key: "onboarding", id: "onboarding", file: fix(onboarding([])) });
  });

  it("refuses to save a file that closes a circle", async () => {
    await installApp(sql, COMPANY, { key: "hiring", id: "hiring", file: fix(hiring([START])) });
    await expect(installApp(sql, COMPANY, { key: "onboarding", id: "onboarding", file: fix(onboarding([BACK])) })).rejects.toThrow(/set each other off in a circle/);
  });
});
