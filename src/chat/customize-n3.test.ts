import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { dealDeskFile, N3 } from "../../test/customize-n.ts";
import { seedFernwood } from "../../test/fernwood-db.ts";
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

// From Bike 1's server/chat/customize-n3.test.ts.
// N3's requests (plan §9f), replayed from recorded answers in the order scripts/ai-record.ts recorded them: a digest
// each morning previews as one rule that repeats every day at 7 (Apply tried and rolled back), a rule is paused, and
// asking to stop a wait at Won changes nothing, since Bike already does it.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-customize-n3";
const S = q(schemaFor(C));
let wade: string;
let capId: string;
const at = new Date("2026-10-27T15:00:00Z");
const w = () => ({ company: C, person: wade, now: at });
const ctx = () => ({ company: C, person: wade, way: "screen" as const, today: "2026-10-27", now: at });

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  wade = (await seedFernwood(sql, C, { apps: false })).ids.get("wade")!;
  capId = randomUUID();
  await installApp(sql, C, { key: "deal-desk", id: capId, file: dealDeskFile(wade) }, wade);
}, 180_000);
afterAll(() => sql.end());

async function say(text: string): Promise<{ chatId: string; reply: Message }> {
  const out = await sendCustomize(sql, w(), capId, text);
  await out.work();
  return { chatId: out.chatId, reply: (await readChat(sql, w(), out.chatId)).messages.at(-1)! };
}

class Rollback extends Error {}
async function previewed(text: string) {
  const r = await say(text);
  expect(r.reply.status).toBe("done");
  expect(r.reply.parts.some((p) => p.kind === "change"), `Not a preview: ${r.reply.text}`).toBe(true);
  const draft = (await plansOf(sql, w(), r.chatId)).findLast((p) => p.status === "waiting")!.draft as unknown as CustomizeDraft;
  await expect(
    sql.begin(async (tx) => {
      await applyCustomizeIn(tx, ctx(), draft.app, draft.changes, { basedOn: draft.basedOn, chat: r.chatId });
      throw new Rollback();
    }),
  ).rejects.toBeInstanceOf(Rollback);
  const before = (await sql.unsafe<{ file: CapabilityFile }[]>(`select file from ${S}.app_versions where app = $1 and version = $2`, [draft.app, draft.basedOn]))[0]!.file;
  return applyChanges(before, draft.changes).rules;
}

describe("N3 in Customize", () => {
  it("a list each morning is one rule that repeats every day at 7 and sends a digest", async () => {
    const rules = await previewed(N3.digest);
    const digest = rules.find((r) => r.actions.some((a) => a.kind === "digest"))!;
    expect(digest.trigger).toMatchObject({ kind: "repeats", sheet: "deals", every: { unit: "day" }, hour: 7 });
    expect(digest.actions).toEqual([expect.objectContaining({ kind: "digest", people: [wade] })]);
    expect(digest.condition).toBeDefined();
  });

  it("pauses a rule, kept as it is", async () => {
    const rules = await previewed(N3.pause);
    expect(rules.find((r) => r.id === "hello")).toMatchObject({ enabled: false, text: "Email Wade on every new deal" });
  });

  it("keeps a date on the deal itself whenever its status changes", async () => {
    const rules = await previewed(N3.stageDate);
    const stamp = rules.find((r) => r.actions.some((a) => a.kind === "update_row_in" && a.via === undefined))!;
    expect(stamp.trigger).toMatchObject({ kind: "field_changed", sheet: "deals", field: "status" });
    const set = stamp.actions.find((a) => a.kind === "update_row_in")!;
    expect(set).toMatchObject({ target: { sheet: "deals" }, map: expect.objectContaining({}) });
    expect(Object.values((set as { map: object }).map)).toContainEqual({ ref: "today" });
  });

  it("changes nothing to stop a wait at Won: Bike already does", async () => {
    const r = await say(N3.waits);
    expect(r.reply.status).toBe("done");
    expect(r.reply.parts.some((p) => p.kind === "change")).toBe(false);
    expect(r.reply.text).toMatch(/won/i);
  });
});
