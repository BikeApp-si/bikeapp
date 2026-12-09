import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { contractsFile } from "../../test/fixtures.ts";
import { withProvider } from "../ai/gateway.ts";
import type { Provider, ProviderRequest, ProviderResponse } from "../ai/providers/types.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { tutorialFor } from "../tutorials/write.ts";
import { accessSummary } from "./access-summary.ts";
import type { Call } from "./call.ts";
import { installApp, setupCompany } from "./company.ts";
import { checkTutorial, closeTutorial, tutorialState, type Tutorial } from "./tutorial.ts";
import { readCall } from "./waiting.ts";
import { write } from "./write.ts";

// From Bike 1's server/kernel/tutorial.test.ts: an app's tutorial (0.4, M24), with a scripted model: checked against
// the reader's access (one retry), kept once per version and access and read back without a call, and its card: new,
// closed with "Got it", and back after a change only when the reader's own steps changed, with what's new marked.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const C = "t-tutorial";
const C2 = "t-tutorial-2";
const C3 = "t-tutorial-3";
const ADA = "00000000-0000-4000-8000-0000000007a1";
const RITA = "00000000-0000-4000-8000-0000000007a2";
const OMAR = "00000000-0000-4000-8000-0000000007a3";
const TODAY = "2026-12-07";
const NOW = new Date("2026-12-07T10:00:00Z");

const step = (title: string, kind: Tutorial["steps"][number]["does"]["kind"], sheet = "Contracts", s: string | null = null) => ({ title, text: `${title}.`, does: { kind, sheet, step: s } });
const page = (...steps: ReturnType<typeof step>[]): Tutorial => ({ purpose: "Where contracts are kept.", steps, waits: [], cannot: [] });
const answer = (t: unknown): ProviderResponse => ({ model: "claude-haiku-5-5", text: JSON.stringify(t), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 });
function scripted(...answers: unknown[]) {
  const sent: ProviderRequest[] = [];
  const p: Provider = { call: async (req) => (sent.push(req), answer(answers.shift() ?? page(step("Look", "read")))) };
  return { p, sent };
}
const as = <T,>(company: string, person: string, fn: (call: Call) => Promise<T>) => sql.begin(async (tx) => fn(await readCall(tx, company, person, TODAY)));
const reader = (company: string, person: string) => ({ company, person, now: NOW });

async function company(c: string) {
  await sql.unsafe(`drop schema if exists ${schemaFor(c)} cascade`);
  await setupCompany(sql, c, [
    { id: ADA, name: "Ada Admin", email: "ada@tutorial.example", admin: true },
    { id: RITA, name: "Rita Owner", email: "rita@tutorial.example", admin: false },
    { id: OMAR, name: "Omar Other", email: "omar@tutorial.example", admin: false },
  ]);
  await installApp(sql, c, { key: "contracts", id: "contracts", file: contractsFile([ADA]) }, ADA);
  await write(sql, { company: c, person: ADA, way: "screen", today: TODAY }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000, owner: RITA } }]);
}

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await company(C);
});

describe("checked against the reader's access", () => {
  it("refuses a step the reader can't take", async () => {
    const rita = await as(C, RITA, (call) => accessSummary(call, "contracts"));
    expect(checkTutorial(rita, page(step("Add a contract", "add")))).toEqual(["Step 1 (“Add a contract”): this person can't add to Contracts."]);
    expect(checkTutorial(rita, page(step("Look at contacts", "read", "Contacts")))).toEqual(["Step 1 (“Look at contacts”): “Contacts” isn't a sheet this person sees."]);
    expect(checkTutorial(rita, page(step("Move it on", "move", "Contracts", "Signed")))).toEqual([]);
  });
});

describe("written once, read back", () => {
  it("retries once with the kernel's problems, keeps the answer, and reads it back without a call", async () => {
    const m = scripted(page(step("Add a contract", "add")), page(step("Open your contracts", "read"), step("Move it on", "move", "Contracts", "Signed")));
    const first = await withProvider(m.p, () => tutorialFor(sql, reader(C, RITA), "contracts"));
    expect(first.ok && first.state.tutorial.steps.map((s) => s.title)).toEqual(["Open your contracts", "Move it on"]);
    expect(m.sent).toHaveLength(2);
    expect(m.sent[1]!.retry?.problems).toEqual(["Step 1 (“Add a contract”): this person can't add to Contracts."]);
    const again = scripted();
    await withProvider(again.p, () => tutorialFor(sql, reader(C, RITA), "contracts"));
    expect(again.sent).toHaveLength(0);
  });

  it("keeps nothing when both answers fail", async () => {
    // Omar owns nothing, so he has no access at all: refused before any call.
    const m = scripted();
    await expect(withProvider(m.p, () => tutorialFor(sql, reader(C, OMAR), "contracts"))).rejects.toThrow(/can't see it/);
    expect(m.sent).toHaveLength(0);
    await company(C2);
    const failed = await withProvider(scripted(page(step("Add", "add")), page(step("Add", "add"))).p, () => tutorialFor(sql, reader(C2, RITA), "contracts"));
    expect(failed).toEqual({ ok: false, error: "Bike couldn't write Customer contracts's tutorial just now. Try again in a moment." });
    expect((await as(C2, RITA, (call) => tutorialState(call, "contracts"))).ready).toBe(false);
  });
});

describe("the card", () => {
  const card = () => as(C, ADA, (call) => tutorialState(call, "contracts")).then((s) => (s.ready ? s.card : "not written"));
  const writeAs = (t: Tutorial) => withProvider(scripted(t).p, () => tutorialFor(sql, reader(C, ADA), "contracts"));
  // As Customize's Apply leaves it: a new version, and the change's title.
  const bump = async (title: string) => {
    await installApp(sql, C, { key: "contracts", id: "contracts", file: contractsFile([ADA]) }, ADA);
    await sql.unsafe(`update ${schemaFor(C)}.apps set introduce = true, change_title = $1 where id = 'contracts'`, [title]);
  };

  it("shows on a new capability until Got it", async () => {
    await writeAs(page(step("Add a contract", "add"), step("Sign it", "move", "Contracts", "Signed")));
    expect(await card()).toEqual({ kind: "new", change: null, isNew: [] });
    await as(C, ADA, (call) => closeTutorial(call, "contracts"));
    expect(await card()).toBeNull();
  });

  it("stays away after a change that leaves the reader's steps the same", async () => {
    await bump("Remind owners earlier");
    await writeAs(page(step("Add a contract", "add"), step("Sign it", "move", "Contracts", "Signed")));
    expect(await card()).toBeNull();
  });

  it("comes back, named by the change, when the reader's steps change, with the new step marked", async () => {
    await bump("Legal review step");
    await writeAs(page(step("Add a contract", "add"), step("Send big ones to legal", "move", "Contracts", "Legal review"), step("Sign it", "move", "Contracts", "Signed")));
    expect(await card()).toEqual({ kind: "changed", change: "Legal review step", isNew: ["Send big ones to legal"] });
  });

  it("is off for capabilities from before this release", async () => {
    await company(C3);
    await sql.unsafe(`update ${schemaFor(C3)}.apps set introduce = false`);
    await withProvider(scripted(page(step("Add a contract", "add"))).p, () => tutorialFor(sql, reader(C3, ADA), "contracts"));
    expect(await as(C3, ADA, (call) => tutorialState(call, "contracts")).then((s) => s.ready && s.card)).toBeNull();
  });

  it("refuses Got it before there's a tutorial", async () => {
    await expect(as(C3, RITA, (call) => closeTutorial(call, "contracts"))).rejects.toThrow("There's no tutorial to close yet.");
  });
});
