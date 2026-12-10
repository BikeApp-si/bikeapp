import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { STEP4 } from "../../test/step4.ts";
import { runBuildRead, type BuildReadJob } from "../chat/build-read.ts";
import { handBuildsTo, runDesign, type DesignJob } from "../chat/design.ts";
import { connect } from "../db.ts";
import { register, runQueued } from "../jobs/run.ts";
import { agentForKey, makeAgent } from "../kernel/agents.ts";
import { setupCompany } from "../kernel/company.ts";
import { setApprovesInChat } from "../kernel/settings.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { workspaceUrl } from "../web/host.ts";
import { handle } from "./protocol.ts";
import { PLAN_WAIT, type Session } from "./tools.ts";

// Bike 1's server/mcp/plan-apps.test.ts. plan_apps (plan §9g): Step 4's synthetic pack sent by an admin's AI, replayed
// from the answers Step 4 records, on a Fernwood with only its founder. Bike answers with the plan in words and the
// Home chat's link; nothing is made until the admin clicks Build all in Bike. The worker runs here as the tool waits
// for the plan.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-plan-apps";
const S = q(schemaFor(C));
const WADE = "00000000-0000-4000-8000-0000000004d1";
let session: Session;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [{ id: WADE, name: "Wade Wilson", email: "wade@fernwood.dev", admin: true }], { timeZone: "America/Chicago" });
  await sql.unsafe(`update ${S}.company set name = 'Fernwood Labs'`);
  await sql.unsafe(`update ${S}.people set title = 'Founder', team = 'Leadership'`);
  const { key } = await makeAgent(sql, C, WADE, { name: "Claude Code" });
  session = { sql, company: C, agent: (await agentForKey(sql, C, key))! };
  register<DesignJob>("design", (p) => runDesign(sql, p));
  register<BuildReadJob>("build-read", (p) => runBuildRead(sql, p));
  handBuildsTo(runBuildRead);
  PLAN_WAIT.every = 20;
}, 30_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  PLAN_WAIT.every = 3_000;
  await sql.end();
});

// The tool call, with the worker running the jobs it queues until it answers.
const call = async (args: Record<string, unknown>) => {
  let answered = false;
  const out = handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "plan_apps", arguments: args } }, session).finally(() => (answered = true));
  while (!answered) {
    await runQueued(sql, C);
    await new Promise((r) => setTimeout(r, 10));
  }
  return (await out)!.result as { content: { text: string }[]; isError?: boolean };
};
const files = STEP4.files.map((f) => ({ name: path.basename(f), base64: readFileSync(f).toString("base64") }));

describe("plan_apps", () => {
  let chatId: string;

  it("plans People and the company's apps from the write-up and files, and makes nothing", async () => {
    const out = await call({ writeup: STEP4.message, files });
    expect(out.isError).toBeFalsy();
    const text = out.content[0]!.text;
    chatId = text.match(/chat_id "([0-9a-f-]{36})"/)![1]!;
    expect(text).toContain("App · What it runs · Data it brings in");
    expect(text).toMatch(/\n1 · People · /);
    expect(text).toMatch(/\n7 · /);
    expect(text).toContain('Nothing is made yet. Show the admin this plan and send them to Bike to read it and click "Build all"');
    expect(text).toContain(workspaceUrl(C, `/home?chat=${chatId}`));
    expect(await sql.unsafe(`select id from ${S}.apps`)).toEqual([]);
  }, 120_000);

  it("reads the plan again by its chat_id, without sending anything", async () => {
    const out = await call({ writeup: "", chat_id: chatId });
    expect(out.content[0]!.text).toContain("App · What it runs · Data it brings in");
  });

  it("refuses a file given both ways, or nothing at all", async () => {
    expect((await call({ writeup: "", files: [{ name: "a.csv", text: "a", base64: "YQ==" }] })).content[0]!.text).toContain("as text or as base64, one of them");
    expect((await call({ writeup: "  " })).content[0]!.text).toContain("Send a write-up of how the company works");
  });

  // Auto-approve from AI agents on: the plan asks for the admin's yes in the chat, and approve says Build all for them.
  it("with Auto-approve from AI agents on, says Build all as the admin's yes", async () => {
    await setApprovesInChat(sql, C, WADE, true);
    const text = (await call({ writeup: "", chat_id: chatId })).content[0]!.text;
    expect(text).toContain(`Only after their clear yes in this chat, call approve with chat_id "${chatId}": it does what clicking "Build all" in Bike does`);
    const yes = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "approve", arguments: { chat_id: chatId } } }, session))!.result as { content: { text: string }[] };
    expect(yes.content[0]!.text).toContain('Done: "Build all" said, as the admin\'s yes from this AI.');
    const said = await sql.unsafe<{ text: string }[]>(`select text from ${S}.messages where chat = $1 and from_ = 'person' order by at desc limit 1`, [chatId]);
    expect(said[0]!.text).toBe("Build all");
    const [e] = await sql.unsafe<{ agent: string; details: unknown }[]>(`select agent, details from ${S}.events where event = 'agent.approved'`);
    expect(e).toEqual({ agent: "Claude Code", details: { said: "Build all" } });
  });
  it("(last, as it leaves the chat working) reads a plan being built at once, with each app's progress, not waiting for the build (Dec 10: the read timed out)", async () => {
    const status = { kind: "status", head: "Capability", rows: [{ label: "People", state: "done", count: "—" }, { label: "Sales pipeline", state: "done", count: "2,082" }, { label: "Hiring", state: "doing" }, { label: "Content", state: "next" }] };
    await sql.unsafe(`insert into ${S}.messages (chat, from_, text, parts, status, at) values ($1, 'bike', '', $2, 'working', now())`, [chatId, sql.json([status] as never)]);
    const started = Date.now();
    const text = (await call({ writeup: "", chat_id: chatId })).content[0]!.text;
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(text).toContain("- Sales pipeline: made (2,082 rows)");
    expect(text).toContain("- Hiring: being made now");
    expect(text).toContain("- Content: to come");
    expect(text).toContain("Bike is still working on this.");
  });
});
