import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ID, seedSales, TODAY } from "../../test/dashboards.ts";
import { useProvider } from "../ai/gateway.ts";
import { EXAMPLE } from "../ai/prompts/dashboard-designer@1.ts";
import { connect } from "../db.ts";
import { agentForKey, makeAgent } from "../kernel/agents.ts";
import { getDraft, listDashboards } from "../kernel/dashboard/store.ts";
import { workspaceUrl } from "../web/host.ts";
import { handle } from "./protocol.ts";
import type { Session } from "./tools.ts";

// make_dashboard (G3): an admin's AI asks for a dashboard in words; Bike answers with the tiles it proposes and the
// link where the admin sees them with their numbers and clicks Save. Nothing is saved, and no number is in the answer.
// Only admins may. The model is scripted.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-mcp-dashboard";
let ada: Session;
let maya: Session;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-opus-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await seedSales(sql, C);
  useProvider({ call: async () => ({ model: "claude-opus-5-5", text: JSON.stringify(EXAMPLE), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 }) });
  const a = await makeAgent(sql, C, ID.ada, { name: "Claude Code" });
  ada = { sql, company: C, agent: (await agentForKey(sql, C, a.key))!, now: () => TODAY };
  const m = await makeAgent(sql, C, ID.ada, { name: "Maya's Claude", person: ID.maya });
  maya = { sql, company: C, agent: (await agentForKey(sql, C, m.key))!, now: () => TODAY };
}, 60_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

const call = async (s: Session, args: Record<string, unknown>) => (await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "make_dashboard", arguments: args } }, s))!.result as { content: { text: string }[]; isError?: boolean };

describe("make_dashboard", () => {
  it("answers with the proposed tiles and where to click Save, and saves nothing", async () => {
    const out = await call(ada, { request: "A sales dashboard: open deals, won this month, and the five biggest open deals." });
    expect(out.isError).toBeFalsy();
    const text = out.content[0]!.text;
    expect(text).toContain("Bike proposes the dashboard “Sales”:");
    expect(text).toContain("- Won this month: a number");
    expect(text).toContain("- Deals won by month: a line over time");
    expect(text).not.toMatch(/\$\d/);
    const draft = /\/dashboards\/new\?draft=([0-9a-f-]+)/.exec(text)![1]!;
    expect(text).toContain(workspaceUrl(C, `/dashboards/new?draft=${draft}`));
    const w = { company: C, person: ID.ada, now: TODAY };
    expect((await sql.begin((tx) => getDraft(tx, w, draft))).title).toBe("Sales");
    expect(await sql.begin((tx) => listDashboards(tx, w))).toEqual([]);
  });

  it("is refused for someone who isn't an admin, and for a dashboard that isn't there", async () => {
    expect(await call(maya, { request: "A sales dashboard." })).toMatchObject({ isError: true, content: [{ text: "Only admins can do that." }] });
    expect(await call(ada, { request: "Add a tile.", dashboard: "Nowhere" })).toMatchObject({ isError: true, content: [{ text: "There is no dashboard “Nowhere” you can see." }] });
  });
});
