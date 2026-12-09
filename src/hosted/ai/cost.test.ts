import { describe, expect, it } from "vitest";
import { costCsvRows, costReport, costText, type Call, type Chat } from "./cost.ts";

// The cost report adds up the AI log: per prompt and version, per build (every call its chat made, retries
// and failures too), per workspace against its budget.

const call = (c: Partial<Call>): Call => ({ workspace: "fernwood", prompt: "capability-designer", version: 5, model: "claude-sonnet-5-5", tokensIn: 100, tokensOut: 50, cacheRead: 0, cacheWrite: 0, cost: 0.1, ms: 1000, attempt: 1, passed: true, chatId: null, ...c });
const CALLS = [
  call({ chatId: "b1", prompt: "workspace-planner", version: 1, cost: 0.4 }),
  call({ chatId: "b1", cost: 0.3 }),
  call({ chatId: "b1", cost: 0.3, attempt: 2, passed: false }),
  call({ chatId: "c1", cost: 0.2 }),
  call({ chatId: "r1", prompt: "report-writer", version: 2, cost: 0.05 }),
  call({ workspace: "acme", prompt: "ai-step", version: 1, model: "claude-haiku-5-5", cost: 0.001, ms: 300 }),
];
const CHATS: Chat[] = [
  { id: "b1", workspace: "fernwood", kind: "build", title: "Fernwood Labs from the brief", capabilities: ["Hiring", "Spend"], created: true },
  { id: "c1", workspace: "fernwood", kind: "capability", title: "Customer contracts", capabilities: ["Customer contracts"], created: true },
  { id: "r1", workspace: "fernwood", kind: "report", title: "Spend by team, Q4", capabilities: ["Spend"], created: false },
];

describe("AI cost report", () => {
  const r = costReport(CALLS, CHATS);

  it("adds up per prompt and version, most costly first", () => {
    expect(r.total).toMatchObject({ calls: 6, retries: 1, failed: 1 });
    expect(r.total.cost).toBeCloseTo(1.251);
    expect(r.byPrompt.map((p) => [p.prompt, p.calls, Math.round(p.cost * 1000)])).toEqual([
      ["capability-designer@5", 3, 800],
      ["workspace-planner@1", 1, 400],
      ["report-writer@2", 1, 50],
      ["ai-step@1", 1, 1],
    ]);
  });

  it("costs each build with all its calls, retries included; a report chat isn't a build", () => {
    expect(r.builds.map((b) => [b.kind, b.title, b.capabilities.length, b.calls, b.retries, Math.round(b.cost * 100)])).toEqual([
      ["Build", "Fernwood Labs from the brief", 2, 3, 1, 100],
      ["New capability", "Customer contracts", 1, 1, 0, 20],
    ]);
  });

  it("sets each workspace against its budget, and prints and writes it", () => {
    expect(r.byWorkspace.map((w) => [w.workspace, w.calls])).toEqual([["fernwood", 5], ["acme", 1]]);
    const text = costText(r, "AI cost, 2026-10");
    expect(text).toContain("AI cost, 2026-10: 6 calls, $1.25");
    expect(text).toContain("Build: Fernwood Labs from the brief");
    expect(text).toMatch(/fernwood\s+\d+\s+\$\d/);
    expect(costCsvRows(r)[1]).toEqual(["Prompt", "capability-designer@5", "", "claude-sonnet-5-5", 3, 1, 1, 300, 150, 0, 0, 0.8, 1000]);
  });
});
