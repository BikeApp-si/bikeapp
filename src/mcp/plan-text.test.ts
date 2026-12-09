import { describe, expect, it } from "vitest";
import type { PlanView } from "../chat/view.ts";
import { planText } from "./tools.ts";

describe("plan_apps' text for a one-app plan", () => {
  it("gives the plan as the admin reads it on Home, not only that there is one", () => {
    const plan = {
      lead: "Here's a Sales CRM for your team.",
      brief: null,
      name: "Sales CRM",
      summary: "4 sheets, 6 steps, 2 rules, 2 roles",
      sections: [{ heading: "What happens by itself", lines: ["When a deal enters Proposal and its value is over $20,000, ask Wade to approve or decline it."] }],
      alsoChanges: [],
    } as unknown as PlanView;
    const text = planText(plan);
    expect(text).toContain("Sales CRM: 4 sheets, 6 steps, 2 rules, 2 roles");
    expect(text).toContain("What happens by itself:\n- When a deal enters Proposal");
    expect(planText(undefined)).toBe("Bike planned one app.");
  });

  it("carries what Bike left out, and says Create imports no rows when it has no import (the claude.ai run, Dec 8)", () => {
    const plan = {
      lead: "Here's a Sales CRM.",
      brief: null,
      name: "Sales CRM",
      summary: "4 sheets",
      sections: [],
      alsoChanges: [],
      restructures: [],
      leftOut: "The approval request to Wade is left out: Wade isn't in People yet.",
      import: null,
    } as unknown as PlanView;
    const text = planText(plan);
    expect(text).toContain("Left out: The approval request to Wade is left out");
    expect(text).toContain("Create imports no rows.");
    const withImport = planText({ ...plan, leftOut: null, import: { rows: 12, fileName: "companies.csv", sheet: "Companies" } } as unknown as PlanView);
    expect(withImport).toContain("Create also imports 12 rows from companies.csv into Companies.");
    expect(withImport).not.toContain("Left out");
  });
});
