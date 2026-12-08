import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedFernwood } from "../../test/fernwood-seeded.ts";
import { salesLeadsFile } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { readChat, type Message } from "../kernel/chats.ts";
import { installApp } from "../kernel/company.ts";
import { plansOf } from "../kernel/customize/propose.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { applyFromChat, sendCustomize, UNSURE, type Via } from "./customize.ts";

// From Bike 1's server/chat/customize-c2.test.ts.
// C2's messages, replayed from recorded answers in the order scripts/ai-record.ts recorded them, on a Fernwood with
// Sales leads: a question gets a guide answer that changes nothing; its suggestion, pressed, is a preview; a sheet with
// no owner is applied; then why, what Bike can't do, and a word or two (Do it or Explain first).
// Bike 1 counted the app's Audit log entries (one, its creation); here the app's change sets are counted the same way,
// before and after.

// Bike 1's tests/customize-c2.ts.
const C2 = {
  steps: "How can I add a company sheet? Tell me the steps.",
  noOwner: "Add a Companies sheet with just a name and a website. No owner.",
  why: "Why can't lead owners see companies?",
  slack: "Can Bike send a Slack message when a lead is won?",
  unsure: "Companies?",
} as const;

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-customize-c2r";
const S = q(schemaFor(C));
let ids: Map<string, string>;
let cap: string;
let chatId: string;
const at = new Date("2026-10-27T15:00:00Z");
const w = () => ({ company: C, person: ids.get("wade")!, now: at });

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  ({ ids } = await seedFernwood(sql, C));
  cap = randomUUID();
  await installApp(sql, C, { key: "sales-leads", id: cap, file: salesLeadsFile([ids.get("wade")!, ids.get("dev")!]) }, ids.get("wade")!);
}, 180_000);
afterAll(() => sql.end());

async function say(text: string, via: Via = "typed"): Promise<Message> {
  const out = await sendCustomize(sql, w(), cap, text, via);
  chatId = out.chatId;
  await out.work();
  const reply = (await readChat(sql, w(), out.chatId)).messages.at(-1)!;
  expect(reply.status).toBe("done");
  return reply;
}
const buttons = (m: Message) => m.parts.flatMap((p) => (p.kind === "buttons" ? p.buttons : []));
const guidePart = (m: Message) => m.parts.find((p) => p.kind === "guide");
const saved = async () => ({
  version: (await sql.unsafe<{ version: number }[]>(`select version from ${S}.apps where id = $1`, [cap]))[0]!.version,
  plans: (await plansOf(sql, w(), chatId)).length,
  audit: (await sql.unsafe(`select 1 from ${S}.change_sets`)).length,
});

describe("Sales leads: Customize that explains", () => {
  let first: { action: string; label: string };

  it("“tell me the steps” gets numbered steps, marked as explaining, and changes nothing", async () => {
    const audit = (await sql.unsafe(`select 1 from ${S}.change_sets`)).length;
    const reply = await say(C2.steps);
    expect(guidePart(reply)).toBeDefined();
    // Numbered steps, perhaps after a line that leads into them; the AI's layout around them may vary.
    expect(reply.text).toMatch(/^1\. .+\n\n?2\. /m);
    expect(await saved()).toEqual({ version: 1, plans: 0, audit });
    // Its suggestions were checked by the kernel; each goes to the planner.
    expect(buttons(reply).length).toBeGreaterThan(0);
    expect(buttons(reply).every((b) => b.action === "plan")).toBe(true);
    first = buttons(reply)[0]!;
  });

  it("its first suggestion, pressed, is a preview that would apply", async () => {
    const reply = await say(first.label, "plan");
    expect(reply.parts).toEqual([{ kind: "change", planId: expect.any(String) }]);
  });

  it("a sheet with no owner applies; then “why can't lead owners see companies?” is explained, pointing at who sees what", async () => {
    await say(C2.noOwner);
    const plan = (await plansOf(sql, w(), chatId)).findLast((p) => p.status === "waiting")!;
    const applied = await applyFromChat(sql, w(), chatId, plan.id);
    await applied.work();
    const before = await saved();
    const reply = await say(C2.why);
    expect(guidePart(reply)).toEqual({ kind: "guide", section: "Who can see and do what" });
    expect(await saved()).toEqual(before);
  });

  it("what Bike can't do is said, with only requests that work", async () => {
    const reply = await say(C2.slack);
    expect(guidePart(reply)).toBeDefined();
    expect(reply.text).toMatch(/can't/);
    expect(reply.text).toMatch(/email/i);
    expect(buttons(reply).every((b) => b.action === "plan")).toBe(true);
  });

  it("a word or two asks Do it or Explain first; Explain first explains it", async () => {
    const asked = await say(C2.unsure);
    expect(asked.text).toBe(UNSURE);
    expect(buttons(asked).map((b) => b.label)).toEqual(["Do it", "Explain first"]);
    const reply = await say("Explain first", "explain_first");
    expect(guidePart(reply)).toBeDefined();
    expect((await sql.unsafe(`select id from ${S}.apps where id = $1`, [cap])).length).toBe(1);
  });
});
