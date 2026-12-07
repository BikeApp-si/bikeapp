import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bike1Recordings, HAS_BIKE1 } from "../../test/bike1-recordings.ts";
import { STEP4 } from "../../test/step4.ts";
import { useProvider } from "../ai/gateway.ts";
import { runBuildRead, type BuildReadJob } from "../chat/build-read.ts";
import { handBuildsTo, runDesign, type DesignJob } from "../chat/design.ts";
import { connect } from "../db.ts";
import { register, runQueued } from "../jobs/run.ts";
import { agentForKey, makeAgent } from "../kernel/agents.ts";
import { setupCompany } from "../kernel/company.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { workspaceUrl } from "../web/host.ts";
import { handle } from "./protocol.ts";
import { PLAN_WAIT, type Session } from "./tools.ts";

// Bike 1's server/mcp/plan-apps.test.ts. plan_apps (plan §9g): Step 4's synthetic pack sent by an admin's AI, replayed
// from the answers Step 4 records, on a Fernwood with only its founder. Bike answers with the plan in words and the
// Home chat's link; nothing is made until the admin clicks Build all in Bike. The recordings name someone with a
// private surname, so they are read from Bike 1 in place (test/bike1-recordings.ts) and the first two cases are skipped
// where Bike 1 isn't beside Freewheel. The worker runs here as the tool waits for the plan.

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
  useProvider(bike1Recordings());
  PLAN_WAIT.every = 20;
}, 30_000);
afterAll(async () => {
  useProvider(null);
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

  it.skipIf(!HAS_BIKE1)("plans People and the company's apps from the write-up and files, and makes nothing", async () => {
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

  it.skipIf(!HAS_BIKE1)("reads the plan again by its chat_id, without sending anything", async () => {
    const out = await call({ writeup: "", chat_id: chatId });
    expect(out.content[0]!.text).toContain("App · What it runs · Data it brings in");
  });

  it("refuses a file given both ways, or nothing at all", async () => {
    expect((await call({ writeup: "", files: [{ name: "a.csv", text: "a", base64: "YQ==" }] })).content[0]!.text).toContain("as text or as base64, one of them");
    expect((await call({ writeup: "  " })).content[0]!.text).toContain("Send a write-up of how the company works");
  });
});
