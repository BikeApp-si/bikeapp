import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { N1, N1_DEALS, salesPipelineFile } from "../../test/customize-n.ts";
import { seedFernwood } from "../../test/fernwood-db.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { readChat, type Message } from "../kernel/chats.ts";
import { installApp } from "../kernel/company.ts";
import { applyCustomizeIn, previewCustomize } from "../kernel/customize/apply.ts";
import { applyChanges } from "../kernel/customize/changes.ts";
import { moveView } from "../kernel/customize/move-view.ts";
import { plansOf } from "../kernel/customize/propose.ts";
import { write } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { sendCustomize, type CustomizeDraft } from "./customize.ts";

// From Bike 1's server/chat/customize-n1.test.ts.
// N1's requests (plan §9f), replayed from recorded answers in the order scripts/ai-record.ts recorded them: on an app
// with no rows each of the four Dec 6 requests ends in a preview that applies (Apply tried and rolled back), and on
// the same app with rows a choice is added, and a choice made text is previewed as a move of each row.
// Bike 1's draft kept the app file after the change and the moves; here they are worked out from the draft's changes.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-customize-n1";
const S = q(schemaFor(C));
let wade: string;
const at = new Date("2026-10-27T15:00:00Z");
const w = () => ({ company: C, person: wade, now: at });
const ctx = () => ({ company: C, person: wade, way: "screen" as const, today: "2026-10-27", now: at });
const capNamed = async (name: string) =>
  (await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).find((a) => a.file.name === name)!.id;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  wade = (await seedFernwood(sql, C, { apps: false })).ids.get("wade")!;
  await installApp(sql, C, { key: "sales-pipeline", id: randomUUID(), file: salesPipelineFile("Sales pipeline", [wade]) }, wade);
  const old = randomUUID();
  await installApp(sql, C, { key: "old-pipeline", id: old, file: salesPipelineFile("Old pipeline", [wade]) }, wade);
  for (const d of N1_DEALS) await write(sql, ctx(), [{ kind: "add", app: old, sheet: "deals", values: { ...d } }]);
}, 180_000);
afterAll(() => sql.end());

async function say(capName: string, text: string): Promise<{ chatId: string; reply: Message }> {
  const out = await sendCustomize(sql, w(), await capNamed(capName), text);
  await out.work();
  return { chatId: out.chatId, reply: (await readChat(sql, w(), out.chatId)).messages.at(-1)! };
}

class Rollback extends Error {}
async function applies(chatId: string): Promise<CustomizeDraft> {
  const plan = (await plansOf(sql, w(), chatId)).findLast((p) => p.status === "waiting")!;
  const draft = plan.draft as unknown as CustomizeDraft;
  await expect(
    sql.begin(async (tx) => {
      await applyCustomizeIn(tx, ctx(), draft.app, draft.changes, { basedOn: draft.basedOn, chat: chatId });
      throw new Rollback();
    }),
  ).rejects.toBeInstanceOf(Rollback);
  return draft;
}

const afterOf = async (draft: CustomizeDraft) => applyChanges((await sql.unsafe<{ file: CapabilityFile }[]>(`select file from ${S}.app_versions where app = $1 and version = $2`, [draft.app, draft.basedOn]))[0]!.file, draft.changes);
const sheetOf = async (draft: CustomizeDraft, id: string) => (await afterOf(draft)).sheets.find((s) => s.id === id)!;
const column = async (draft: CustomizeDraft, sheet: string, id: string) => (await sheetOf(draft, sheet)).columns.find((c) => c.id === id)!;

async function previewed(capName: string, text: string) {
  const r = await say(capName, text);
  expect(r.reply.status).toBe("done");
  expect(r.reply.text).not.toMatch(/rows you already have/);
  expect(r.reply.parts.some((p) => p.kind === "change"), `Not a preview: ${r.reply.text}`).toBe(true);
  return { reply: r.reply, draft: await applies(r.chatId) };
}

describe("on an app with no rows, the four Dec 6 requests", () => {
  it("adds choices", async () => {
    const { draft } = await previewed("Sales pipeline", N1.empty[0]);
    expect((await column(draft, "people", "role")).options!.map((o) => o.name)).toEqual(expect.arrayContaining(["Champion", "Economic buyer"]));
    expect((await column(draft, "deals", "plan")).options!.map((o) => o.name)).toContain("Scale");
  });

  it("makes a choice plain text in place", async () => {
    const { draft } = await previewed("Sales pipeline", N1.empty[1]);
    const stack = (await sheetOf(draft, "companies")).columns.filter((c) => c.name.startsWith("Data stack"));
    expect(stack.map((c) => c.type)).toEqual(["text"]);
  });

  it("makes a required link optional", async () => {
    const { draft } = await previewed("Sales pipeline", N1.empty[2]);
    expect((await column(draft, "activities", "deal")).required).toBeFalsy();
  });

  it("keeps a question unique", async () => {
    const { draft } = await previewed("Sales pipeline", N1.empty[3]);
    expect((await column(draft, "people", "crm_id")).unique).toBe(true);
  });
});

describe("on an app with rows", () => {
  it("adds a choice", async () => {
    const { draft } = await previewed("Old pipeline", N1.withRows[0]);
    expect((await column(draft, "deals", "plan")).options!.map((o) => o.name)).toEqual(["Starter", "Growth", "Scale"]);
  });

  it("makes a choice plain text after a preview of each row, the choice kept read only", async () => {
    const { draft } = await previewed("Old pipeline", N1.withRows[1]);
    const plan = (await sheetOf(draft, "deals")).columns.filter((c) => c.name.startsWith("Plan"));
    expect(plan.map((c) => [c.name, c.type])).toEqual([
      ["Plan", "text"],
      ["Plan, as chosen", "choice"],
    ]);
    const preview = await previewCustomize(sql, ctx(), draft.app, draft.changes);
    expect(preview.moves.map(moveView)).toEqual([expect.objectContaining({ ok: true })]);
    expect(draft.button).toBe("Apply and write 2 deals");
  });
});
