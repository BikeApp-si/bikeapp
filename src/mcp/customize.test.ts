import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedFernwood } from "../../test/fernwood-seeded.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { useProvider } from "../ai/gateway.ts";
import { connect } from "../db.ts";
import { agentForKey, makeAgent } from "../kernel/agents.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { workspaceUrl } from "../web/host.ts";
import { handle } from "./protocol.ts";
import { PLAN_WAIT, type Session } from "./tools.ts";

// customize through MCP: an admin's AI asks for a change in words; Bike answers with the preview and where to click
// Apply, and changes nothing. Only admins may; an app it can't see isn't there. The model is scripted.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-mcp-customize";
const S = q(schemaFor(C));
let admin: Session;
let maya: Session;
let script: Record<string, unknown[]> = {};

const blank = { sheet: null, new_sheet: null, column: null, step: null, after: null, rename: null, movers: null, role: null, person: null, rule: null, view: null, labels: null, hint: null, sort: null, check: null, form: null, show_when: null, access: null, link: null };
const addColumn = { ...blank, kind: "add_column", sheet: "Contracts", column: { name: "Region", type: "text", required: false, default: null, options: [], link: null, formula: null, result: null }, explain: "Adds Region to each contract.", part: "Region on Contracts" };
const versions = async () => (await sql.unsafe<{ file: CapabilityFile; version: number }[]>(`select v.file, a.version from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).map((a) => `${a.file.name} ${a.version}`).sort();

beforeAll(async () => {
  const { ids } = await seedFernwood(sql, C);
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  useProvider({
    call: async (req) => {
      const name = req.prompt.split("@")[0]!;
      const next = name === "customize-suggestions" ? { suggestions: [] } : script[name]?.shift();
      if (next === undefined) throw new Error(`No scripted answer for ${req.prompt}`);
      return { model: "claude-haiku-5-5", text: JSON.stringify(next), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
  const a = await makeAgent(sql, C, ids.get("wade")!, { name: "Claude Code" });
  admin = { sql, company: C, agent: (await agentForKey(sql, C, a.key))! };
  const m = await makeAgent(sql, C, ids.get("wade")!, { name: "Maya's Claude", person: ids.get("maya")! });
  maya = { sql, company: C, agent: (await agentForKey(sql, C, m.key))! };
  PLAN_WAIT.every = 20;
}, 180_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  PLAN_WAIT.every = 3_000;
  await sql.end();
});

const call = async (s: Session, args: Record<string, unknown>) => (await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "customize", arguments: args } }, s))!.result as { content: { text: string }[]; isError?: boolean };

describe("customize through MCP", () => {
  it("answers with the preview and where to click Apply, and changes nothing", async () => {
    script = { "customize-router": [{ way: "change" }], "customize-planner": [{ type: "change", reply: "Here's what changes.", title: "Region on contracts", changes: [addColumn], clarify: null }] };
    const before = await versions();
    const out = await call(admin, { app: "Customer contracts", text: "Add a Region to each contract" });
    expect(out.isError).toBeFalsy();
    const text = out.content[0]!.text;
    expect(text).toContain("Region on contracts:");
    expect(text).toContain("- Adds Region to each contract.");
    const [app] = await sql.unsafe<{ key: string }[]>(`select key from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where v.file->>'name' = 'Customer contracts'`);
    expect(text).toContain(`click "Apply": ${workspaceUrl(C, `/a/${app!.key}/customize`)}`);
    expect(await versions()).toEqual(before);
  });

  it("is for admins only, and finds only apps that are there", async () => {
    expect((await call(maya, { app: "Customer contracts", text: "Add a Region" })).content[0]!.text).toContain("Only admins can do that.");
    expect((await call(admin, { app: "Payroll", text: "Add a Region" })).content[0]!.text).toContain("There's no app called Payroll.");
  });
});
