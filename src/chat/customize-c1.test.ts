import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fillToSheetLimit } from "../../test/at-limit.ts";
import { seedFernwood } from "../../test/fernwood-seeded.ts";
import { salesLeadsFile } from "../../test/fixtures.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { readChat, type Message } from "../kernel/chats.ts";
import { installApp } from "../kernel/company.ts";
import { applyCustomizeIn } from "../kernel/customize/apply.ts";
import { applyChanges } from "../kernel/customize/changes.ts";
import { plansOf } from "../kernel/customize/propose.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { sendCustomize, type CustomizeDraft } from "./customize.ts";

// From Bike 1's server/chat/customize-c1.test.ts.
// C1's requests, replayed from recorded answers in the order scripts/ai-record.ts recorded them, on a Fernwood with
// Sales leads added. Each ends in a preview that applies (Apply is tried and rolled back, so the next request
// sees the capability as the recording did), or one question with choices (each checked by the kernel before it
// was offered), or, for Hiring at its limit, a plain refusal, then a question rather than the same refusal.

// Bike 1's tests/customize-c1.ts.
const C1 = {
  salesLeads: [
    "Add a Companies sheet",
    "Track the companies our leads work at, with their website and industry",
    "I need a list of companies, and each lead should be linked to its company",
    "Add companies. Only sales managers should see them.",
    "Each lead owner should see the companies they added, and nobody else's",
  ],
  onboarding: "Add an Equipment sheet for each new hire's laptop and accounts. Managers should see their own hires' equipment.",
  hiring: "Add an Offers sheet",
} as const;

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-customize-c1";
const S = q(schemaFor(C));
let ids: Map<string, string>;
const at = new Date("2026-10-27T15:00:00Z");
const w = () => ({ company: C, person: ids.get("wade")!, now: at });
const capNamed = async (name: string) =>
  (await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).find((a) => a.file.name === name)!.id;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  ({ ids } = await seedFernwood(sql, C));
  await installApp(sql, C, { key: "sales-leads", id: randomUUID(), file: salesLeadsFile([ids.get("wade")!, ids.get("dev")!]) }, ids.get("wade")!);
  await fillToSheetLimit(sql, C, "Hiring", ids.get("wade")!);
}, 180_000);
afterAll(() => sql.end());

async function say(capName: string, text: string): Promise<{ chatId: string; reply: Message }> {
  const out = await sendCustomize(sql, w(), await capNamed(capName), text);
  await out.work();
  return { chatId: out.chatId, reply: (await readChat(sql, w(), out.chatId)).messages.at(-1)! };
}

class Rollback extends Error {}
// The preview applies: the kernel saves it, then the transaction is rolled back.
async function applies(chatId: string): Promise<CustomizeDraft> {
  const plan = (await plansOf(sql, w(), chatId)).findLast((p) => p.status === "waiting")!;
  const draft = plan.draft as unknown as CustomizeDraft;
  await expect(
    sql.begin(async (tx) => {
      await applyCustomizeIn(tx, { company: C, person: ids.get("wade")!, way: "screen", today: "2026-10-27", now: at }, draft.app, draft.changes, { basedOn: draft.basedOn, chat: chatId });
      throw new Rollback();
    }),
  ).rejects.toBeInstanceOf(Rollback);
  return draft;
}

// A preview that applies, or one question with choices; never the pilot's refusal.
async function endsWell(capName: string, text: string) {
  const r = await say(capName, text);
  expect(r.reply.status).toBe("done");
  expect(r.reply.text).not.toMatch(/needs a person column|Role .+ ›/);
  if (r.reply.parts.some((p) => p.kind === "change")) return { kind: "change" as const, draft: await applies(r.chatId) };
  const buttons = r.reply.parts.find((p) => p.kind === "buttons");
  expect(buttons, `Neither a preview nor a question: ${r.reply.text}`).toBeDefined();
  return { kind: "question" as const, labels: buttons!.kind === "buttons" ? buttons!.buttons.map((b) => b.label) : [] };
}

describe("Sales leads: five ways of asking for companies", () => {
  for (const [i, text] of C1.salesLeads.entries())
    it(`${i + 1}. “${text}”`, async () => {
      const out = await endsWell("Sales leads", text);
      if (out.kind === "question") expect(out.labels.length).toBeGreaterThanOrEqual(2);
      else {
        const before = (await sql.unsafe<{ file: CapabilityFile }[]>(`select v.file from ${S}.app_versions v where v.app = $1 and v.version = $2`, [out.draft.app, out.draft.basedOn]))[0]!.file;
        expect(applyChanges(before, out.draft.changes).sheets.length).toBeGreaterThan(1);
      }
    });
});

describe("Onboarding: a sheet that hangs off a plan", () => {
  it("previews equipment its managers see through the plan, and it applies", async () => {
    const out = await endsWell("Onboarding", C1.onboarding);
    expect(out.kind).toBe("change");
  });
});

describe("Hiring, at its limit of 6 sheets", () => {
  let first: string;
  it("is refused in plain words, or offered choices that work", async () => {
    const r = await say("Hiring", C1.hiring);
    expect(r.reply.status).toBe("done");
    expect(r.reply.parts.some((p) => p.kind === "change")).toBe(false);
    expect(r.reply.text).not.toMatch(/Later|Role .+ ›/);
    first = r.reply.text;
  });

  it("asked again, never gives the same answer twice", async () => {
    const r = await say("Hiring", C1.hiring);
    expect(r.reply.status).toBe("done");
    expect(r.reply.text).not.toBe(first);
  });
});
