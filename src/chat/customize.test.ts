import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedFernwood } from "../../test/fernwood-seeded.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { readChat } from "../kernel/chats.ts";
import { plansOf } from "../kernel/customize/propose.ts";
import { write } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { applyFromChat, applyParts, CHECK_PART, sendCustomize, type CustomizeDraft } from "./customize.ts";
import { suggestionsFor } from "./customize-suggestions.ts";

// From Bike 1's server/chat/customize.test.ts: Customize from the messages on 6c, 6f, 6l, 6k and 6h, replayed from
// Bike 1's recorded answers on the seeded Fernwood (test/fernwood-seeded.ts: Customer contracts and Hiring as the
// seed leaves them), in the order Bike 1 recorded them. The tests check what happens, not the model's wording.
// Freewheel numbers an app's versions by its own saves, so versions are checked as one more than before.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-customize-chat";
const S = q(schemaFor(C));
let ids: Map<string, string>;
const at = new Date("2026-10-27T15:00:00Z");
const w = (n: string) => ({ company: C, person: ids.get(n)!, now: at });

// The messages typed on screens 6b–6l (Bike 1's tests/step6.ts).
const STEP6 = {
  legal: "Contracts over $50,000 need a legal review by Lena before they’re Active. Also remind owners 90 days before the notice date.",
  draftRule: "If a contract is still in Draft 14 days after it was added, remind its owner.",
  vague: "Make sure big contracts are handled properly.",
  leo: "Add Leo Grant as a contract owner for the Northwind account.",
  hired: "Remove the Hired step. Offers should end at Offer accepted.",
};

const appNamed = async (name: string) => (await sql.unsafe<{ id: string; key: string; version: number; file: CapabilityFile }[]>(`select a.id, a.key, a.version, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).find((a) => a.file.name === name)!;
const appById = async (id: string) => (await sql.unsafe<{ version: number; file: CapabilityFile }[]>(`select a.version, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where a.id = $1`, [id]))[0]!;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  ({ ids } = await seedFernwood(sql, C));
}, 120_000);

// A message in the Customize chat, and Bike's reply once its work is done.
async function say(appId: string, text: string) {
  const out = await sendCustomize(sql, w("wade"), appId, text);
  await out.work();
  const { messages } = await readChat(sql, w("wade"), out.chatId);
  return { chatId: out.chatId, reply: messages.at(-1)! };
}
const waitingDraft = async (chatId: string) => {
  const p = (await plansOf(sql, w("wade"), chatId)).findLast((x) => x.status === "waiting")!;
  return { id: p.id, draft: p.draft as unknown as CustomizeDraft };
};
async function apply(chatId: string) {
  const { id } = await waitingDraft(chatId);
  const out = await applyFromChat(sql, w("wade"), chatId, id);
  await out.work();
  return (await readChat(sql, w("wade"), chatId)).messages.at(-1)!;
}

describe("Customer contracts' Customize chat", () => {
  let contracts: string;
  let was: number;
  let chat: string;

  it("6c: Legal review by Lena and the reminder at 90 days, previewed as the text will read; nothing is live yet", async () => {
    const app = await appNamed("Customer contracts");
    contracts = app.id;
    was = app.version;
    const r = await say(contracts, STEP6.legal);
    chat = r.chatId;
    expect(r.reply.status).toBe("done");
    expect(r.reply.parts).toEqual([{ kind: "change", planId: expect.any(String) }]);
    const { draft } = await waitingDraft(chat);
    expect(draft.version).toBe(was + 1);
    expect(draft.button).toBe(`Apply ${draft.words.length} changes`);
    const { applyChanges } = await import("../kernel/customize/changes.ts");
    const after = applyChanges(app.file, draft.changes);
    const sheet = after.sheets[0]!;
    const legal = sheet.steps!.find((s) => s.name === "Legal review")!;
    // Between Signed and Active, only over $50,000.
    expect(sheet.steps!.map((s) => s.id).slice(0, 4)).toEqual(["draft", "signed", legal.id, "active"]);
    expect(legal.onlyWhen).toEqual({ op: "gt", args: [{ col: "value" }, 5_000_000] });
    expect(after.roles.find((r) => r.id === "managers")!.members).toMatchObject({ people: expect.arrayContaining([ids.get("lena")]) });
    // The reminder moves to 90 days: the same rule, not a second one.
    const remind = after.rules.filter((r) => r.trigger.kind === "date_reached" && r.trigger.date === "notice_date" && (r.trigger.offsetDays ?? 0) < -30);
    expect(remind.map((r) => [r.id, r.trigger.offsetDays])).toEqual([["remind_owner", -90]]);
    // Lena is asked at Legal review (a step that needs a decision waits on someone).
    expect(after.rules.some((r) => r.trigger.kind === "enters_step" && r.trigger.step === legal.id && r.actions.some((a) => a.kind === "ask_person" && a.person === ids.get("lena")))).toBe(true);
    expect((await appById(contracts)).version).toBe(was);
    const [entry] = await sql.unsafe<{ details: Record<string, unknown> }[]>(`select details from ${S}.events where chat = $1 and event = 'customize.preview'`, [chat]);
    expect(entry!.details).toMatchObject({ version: was + 1 });
  });

  it("6d → 6e: Apply runs the Part / Status list, then the capability is at version 5 with its own chips", async () => {
    const { draft } = await waitingDraft(chat);
    const title = async () => (await sql.unsafe<{ title: string }[]>(`select title from ${S}.chats where id = $1`, [chat]))[0]!.title;
    // 12b: named by what it changes once applied, not before.
    expect(await title()).toBe("Customize Customer contracts");
    expect(draft.title).toMatch(/^\S+( \S+){1,5}$/); // two to six words (M25)
    const m = await apply(chat);
    expect(await title()).toBe(`Customer contracts: ${draft.title}`);
    expect(m.status).toBe("done");
    expect(m.text).toBe("Applying the changes to Customer contracts. This takes a few seconds.");
    const status = m.parts.find((p) => p.kind === "status")!;
    expect(status.kind === "status" && status.rows.map((r) => [r.label, r.state])).toEqual(applyParts(draft).map((l) => [l, "done"]));
    expect(applyParts(draft).at(-1)).toBe(CHECK_PART);
    expect(m.parts.at(-1)).toEqual({ kind: "text", text: `Done. Customer contracts is at version ${was + 1}.` });
    expect((await appById(contracts)).version).toBe(was + 1);
    const saved = await sql.unsafe<{ details: Record<string, unknown> }[]>(`select details from ${S}.events where chat = $1 and event = 'customize.saved'`, [chat]);
    expect(saved.map((e) => e.details)).toEqual([expect.objectContaining({ version: was + 1 })]);
    // New chips for the new version, from the small model, each under 40 characters.
    const chips = await suggestionsFor(sql, C, ids.get("wade")!, contracts);
    expect(chips.length).toBeGreaterThanOrEqual(1);
    expect(chips.length).toBeLessThanOrEqual(3);
    expect(chips).not.toContain("Add a legal review for big contracts");
  });

  it("6f: a rule in words reads as When / Then with what it would have done; Add this rule saves version 6", async () => {
    const r = await say(contracts, STEP6.draftRule);
    expect(r.chatId).toBe(chat); // one continuing conversation
    const { draft } = await waitingDraft(chat);
    expect(draft.button).toBe("Add this rule");
    expect(draft.rule).toMatchObject({ daily: true, preview: { columns: ["Contract", "Owner", "Would have run"], rows: [] } });
    await apply(chat);
    const v6 = await appById(contracts);
    expect(v6.version).toBe(was + 2);
    const added = v6.file.rules.find((x) => x.trigger.from === "added")!;
    expect(added.trigger).toMatchObject({ kind: "date_reached", offsetDays: 14 });
  });

  it("6l: a vague request gets one question with choices, and changes nothing", async () => {
    const r = await say(contracts, STEP6.vague);
    const buttons = r.reply.parts.find((p) => p.kind === "buttons");
    expect(buttons && buttons.kind === "buttons" && buttons.buttons.length).toBeGreaterThanOrEqual(2);
    expect((await plansOf(sql, w("wade"), chat)).filter((p) => p.status === "waiting")).toEqual([]);
    expect((await appById(contracts)).version).toBe(was + 2);
  });

  it("6k: who owns one contract is changed in the Data tab; Bike says so and links there", async () => {
    const r = await say(contracts, STEP6.leo);
    const app = await appNamed("Customer contracts");
    expect(r.reply.parts).toEqual([{ kind: "link", label: "Open Contracts", href: `/a/${app.key}` }]);
    expect((await appById(contracts)).version).toBe(was + 2);
  });

  it("is for admins only, in the kernel", async () => {
    await expect(sendCustomize(sql, w("maya"), contracts, STEP6.vague)).rejects.toThrow(/Only admins/);
  });
});

describe("Hiring's Customize chat", () => {
  it("6h → 6j: Hired, which holds 5 candidates, is renamed Offer accepted; the connection and the Filled rule move with it", async () => {
    const hiring = await appNamed("Hiring");
    const r = await say(hiring.id, STEP6.hired);
    const { draft } = await waitingDraft(r.chatId);
    expect(draft.renames).toEqual([
      {
        from: "Hired",
        to: "Offer accepted",
        count: 5,
        rows: { one: "candidate", many: "candidates" },
        insteadOfRemoval: true,
        uses: [
          { kind: "connection", text: "When a candidate is Offer accepted, start their onboarding plan with name, start date and manager." },
          { kind: "rule", text: "When a candidate is Offer accepted, their opening moves to Filled." },
        ],
      },
    ]);
    expect(draft.button).toBe("Apply with these fixes");
    expect(draft.collapsed.tail).toBe("1 connection and 1 rule moved to Offer accepted");
    const m = await apply(r.chatId);
    expect(m.parts.at(-1)).toEqual({ kind: "text", text: `Done. Hiring is at version ${hiring.version + 1}.` });
    expect((await appById(hiring.id)).file.sheets[1]!.steps!.find((s) => s.id === "hired")!.name).toBe("Offer accepted");

    // Sam Okafor reaches Offer accepted: his plan starts in Onboarding and his opening is Filled, as with Hired.
    const { tableName } = await import("../tables/compile.ts");
    const [sam] = await sql.unsafe<{ __id: string }[]>(`select __id from ${S}.${q(tableName(hiring.key, "candidates"))} where name = 'Sam Okafor'`);
    await write(sql, { company: C, person: ids.get("priya")!, way: "screen", today: "2026-10-27", now: at }, [{ kind: "move", app: hiring.id, sheet: "candidates", row: sam!.__id, step: "hired" }]);
    const onboarding = await appNamed("Onboarding");
    const plans = await sql.unsafe<{ name: string }[]>(`select name from ${S}.${q(tableName(onboarding.key, "plans"))}`);
    expect(plans.map((x) => x.name)).toContain("Sam Okafor");
  });
});
