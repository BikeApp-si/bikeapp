import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, installApps, setupCompany } from "./company.ts";
import { saveCompanyRules } from "./company-rules.ts";

// A rule another rule depends on can't be removed (decided Dec 6, question 11; what "depends" means is plan §9j's
// proposal): the refusal says which rule and why, in plain words. Nothing else is refused.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-rule-deps";
const ADA = "00000000-0000-4000-8000-0000000000aa";
const HIRING = "20000000-0000-4000-8000-000000000001";
const ONBOARDING = "20000000-0000-4000-8000-000000000002";

const rule = (id: string, text: string, r: Pick<Rule, "trigger" | "actions">): Rule => ({ id, text, reading: { when: "w", then: "t" }, enabled: true, ...r });
const approve = rule("approve_offer", "An offer waits on Ada to approve.", {
  trigger: { kind: "enters_step", sheet: "candidates", step: "offer" },
  actions: [{ kind: "ask_person", person: ADA, label: "Approve the offer", decision: { column: "approval", approve: "approved", decline: "declined" } }],
});
const send = rule("send", "Approved offers move to Hired.", { trigger: { kind: "field_changed", sheet: "candidates", field: "approval" }, actions: [{ kind: "move_to_step", step: "hired" }] });
const start = rule("start", "A hire starts an onboarding plan.", {
  trigger: { kind: "enters_step", sheet: "candidates", step: "hired" },
  actions: [{ kind: "create_row_in", target: { capability: ONBOARDING, sheet: "plans" }, map: { name: { col: "name" } } }],
});

// Recruiting may add and move candidates, but not edit them: only the approval rule fills in Offer approval.
const hiring = (rules: Rule[], can: ("see" | "add" | "edit" | "move_steps")[] = ["see", "add", "move_steps"]): CapabilityFile => ({
  name: "Hiring",
  icon: "briefcase",
  sheets: [
    {
      id: "candidates",
      name: "Candidates",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "approval", name: "Offer approval", type: "choice", options: [{ id: "approved", name: "Approved" }, { id: "declined", name: "Declined" }] },
        { id: "stage", name: "Stage", type: "step" },
      ],
      steps: [{ id: "applied", name: "Applied", start: true }, { id: "offer", name: "Offer" }, { id: "hired", name: "Hired", end: "final" }],
    },
  ],
  roles: [{ id: "recruiting", name: "Recruiting", members: { kind: "people", people: [ADA] }, can, scope: "all" }],
  rules,
  later: [],
});

// Nobody adds plans by hand: a hire starts one.
const onboarding = (rules: Rule[]): CapabilityFile => ({
  name: "Onboarding",
  icon: "user-check",
  sheets: [{ id: "plans", name: "Plans", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text", required: true }] }],
  roles: [{ id: "hr", name: "HR", members: { kind: "people", people: [ADA] }, can: ["see", "edit"], scope: "all" }],
  rules,
  later: [],
});
const welcome = rule("welcome", "A new plan tells Ada.", { trigger: { kind: "row_created", sheet: "plans" }, actions: [{ kind: "notify", people: [ADA], message: "A new plan." }] });

beforeEach(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
  await setupCompany(sql, C, [{ id: ADA, name: "Ada Admin", email: "ada@rule-deps.example", admin: true }]);
  await installApps(sql, C, [
    { key: "hiring", id: HIRING, file: hiring([approve, send, start]) },
    { key: "onboarding", id: ONBOARDING, file: onboarding([welcome]) },
  ]);
});
const save = (file: CapabilityFile) => installApp(sql, C, { key: "hiring", id: HIRING, file });

describe("removing a rule another depends on", () => {
  it("is refused, naming both rules and why", async () => {
    await expect(save(hiring([send, start]))).rejects.toThrow(
      "The rule “An offer waits on Ada to approve” can't be removed: “Approved offers move to Hired” runs when it fills in Offer approval, and nothing else does that. Remove or change “Approved offers move to Hired” first.",
    );
  });

  it("is refused across apps: a plan is only ever started by a hire", async () => {
    await expect(save(hiring([approve, send]))).rejects.toThrow("The rule “A hire starts an onboarding plan” can't be removed: “A new plan tells Ada” runs when it adds a row to Plans");
  });

  it("is allowed when people can do it by hand, when both go together, or when the rule is only switched off", async () => {
    await expect(save(hiring([send, start], ["see", "add", "edit", "move_steps"]))).resolves.toBe(2);
    await expect(save(hiring([start]))).resolves.toBe(3);
    await expect(save(hiring([{ ...start, enabled: false }]))).resolves.toBe(4);
  });

  it("is refused for a part of a company rule the same way", async () => {
    const part = { id: "approve", capabilityId: HIRING, trigger: approve.trigger, actions: approve.actions };
    const policy = (applications: unknown[]) => [{ id: "offers", text: "Offers wait on Ada.", reading: { when: "w", then: "t" }, enabled: true, applications }];
    await save(hiring([send, start], ["see", "add", "edit", "move_steps"]));
    await saveCompanyRules(sql, C, ADA, policy([part]));
    await save(hiring([send, start]));
    await expect(saveCompanyRules(sql, C, ADA, [])).rejects.toThrow("The rule “Offers wait on Ada” can't be removed: “Approved offers move to Hired” runs when it fills in Offer approval");
  });
});
