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
import { setApprovesInChat } from "../kernel/settings.ts";
import { heldFor } from "../kernel/agents.ts";

// Auto-approve from AI agents: off until an admin turns it on. On, an admin's own AI shows Bike's preview and, after
// the admin's yes in its chat, says it with approve: Apply, and an agent's bigger change. The model is scripted.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-mcp-approve";
const S = q(schemaFor(C));
let admin: Session;
let wade = "";
let mayaId = "";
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
  wade = ids.get("wade")!;
  mayaId = ids.get("maya")!;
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

const tool = async (s: Session, name: string, args: Record<string, unknown>) => {
  const r = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, s))!.result as { content: { text: string }[]; isError?: boolean };
  return { text: r.content[0]!.text, isError: !!r.isError };
};
const chatOf = (text: string) => /chat_id "([0-9a-f-]{36})"/.exec(text)?.[1];
const plan = () => (script = { "customize-router": [{ way: "change" }], "customize-planner": [{ type: "change", reply: "Here's what changes.", title: "Region on contracts", changes: [addColumn], clarify: null }] });

describe("Auto-approve from AI agents", () => {
  it("is off at first: the preview sends the admin to Bike, and approve is refused", async () => {
    plan();
    const before = await versions();
    const out = await tool(admin, "customize", { app: "Customer contracts", text: "Add a Region to each contract" });
    expect(out.text).toContain('click "Apply"');
    expect(chatOf(out.text)).toBeUndefined();
    const r = await tool(admin, "approve", { chat_id: "00000000-0000-4000-8000-000000000000" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Auto-approve from AI agents is off");
    expect(await versions()).toEqual(before);
  });

  it("is turned on by an admin only, with an Audit log event", async () => {
    await expect(setApprovesInChat(sql, C, mayaId, true)).rejects.toThrow("Only admins can do that.");
    await setApprovesInChat(sql, C, wade, true);
    const [e] = await sql.unsafe<{ details: Record<string, unknown> }[]>(`select details from ${S}.events where event = 'settings.updated' order by seq desc limit 1`);
    expect(e!.details).toEqual({ approveInChat: { from: "off", to: "on" } });
  });

  it("on, the preview asks for the admin's yes, and approve applies it as that yes", async () => {
    plan();
    const before = await versions();
    const out = await tool(admin, "customize", { app: "Customer contracts", text: "Add a Region to each contract" });
    expect(out.text).toContain("Only after their clear yes in this chat, call approve");
    const chat = chatOf(out.text)!;
    expect(chat).toBeTruthy();
    expect(await versions()).toEqual(before);
    expect((await tool(maya, "approve", { chat_id: chat })).text).toContain("Auto-approve from AI agents is off");
    const done = await tool(admin, "approve", { chat_id: chat });
    expect(done.isError).toBe(false);
    expect(done.text).toMatch(/Done\. Customer contracts is at version \d+\./);
    expect(await versions()).not.toEqual(before);
    const [e] = await sql.unsafe<{ who: string; agent: string; details: Record<string, unknown> }[]>(`select who::text, agent, details from ${S}.events where event = 'agent.approved'`);
    expect(e).toEqual({ who: wade, agent: "Claude Code", details: { said: "Apply" } });
    expect((await tool(admin, "approve", { chat_id: chat })).text).toContain("Nothing in that chat waits for a yes.");
  });

  it("says yes to an agent's bigger change by its id", async () => {
    const listed = await tool(admin, "list_rows", { app: "Customer contracts", sheet: "Contracts" });
    const rowId = /"id": "([^"]+)"/.exec(listed.text)![1]!;
    const held = await tool(admin, "delete_rows", { row_ids: [rowId] });
    const id = /held_id "([^"]+)"/.exec(held.text)?.[1];
    expect(id).toBeTruthy();
    const done = await tool(admin, "approve", { held_id: id });
    expect(done.text).toContain("made as it was asked");
    expect(await heldFor(sql, C, wade)).toEqual([]);
    expect((await tool(admin, "get_row", { row_id: rowId })).isError).toBe(true);
  });
});
