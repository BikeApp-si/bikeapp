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
});
