import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fillToSheetLimit } from "../../test/at-limit.ts";
import { seedFernwood } from "../../test/fernwood-seeded.ts";
import { salesLeadsFile } from "../../test/fixtures.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { useProvider } from "../ai/gateway.ts";
import type { CustomizeOutput } from "../ai/prompts/customize-planner@12.ts";
import type { ProviderRequest } from "../ai/providers/types.ts";
import { connect } from "../db.ts";
import { readChat } from "../kernel/chats.ts";
import { installApp } from "../kernel/company.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { plansOf } from "../kernel/customize/propose.ts";
import { sendCustomize, type CustomizeDraft } from "./customize.ts";

// From Bike 1's server/chat/customize-retry.test.ts.
// C1: the kernel's problems go into prompt 3's retry, a question's choices are checked before they're offered,
// and a refusal is never said twice the same way. With a scripted model, so each answer is known.

type Change = CustomizeOutput["changes"][number];
const blank = { sheet: null, new_sheet: null, column: null, step: null, after: null, rename: null, movers: null, role: null, person: null, rule: null, view: null, labels: null, hint: null, sort: null, check: null, form: null, show_when: null, access: null, link: null, explain: "A change.", part: "A change" };
const change = (c: Partial<Change>): Change => ({ ...blank, kind: "add_column", ...c }) as Change;
const sheet = (name: string, columns: { name: string; type: "text" | "person"; creator?: boolean }[]) =>
  change({
    kind: "add_sheet",
    new_sheet: {
      name,
      kind: "list",
      parent_sheet: null,
      title_column: columns[0]!.name,
      row_one: name.toLowerCase().replace(/s$/, ""),
      row_many: name.toLowerCase(),
      add_action: null,
      columns: columns.map((c) => ({ name: c.name, type: c.type, required: false, default: c.creator ? { kind: "creator", value: null } : null, options: [], link: null, formula: null, result: null })),
      steps: [],
    },
  });
const offers = sheet("Offers", [{ name: "Candidate", type: "text" }]);
const offerAmount = change({ kind: "add_column", sheet: "Candidates", column: { name: "Offer amount", type: "money", required: false, default: null, options: [], link: null, formula: null, result: null } });
const answer = (o: Partial<CustomizeOutput>): CustomizeOutput => ({ type: "change", reply: "Here's what changes.", title: "A small change", changes: [], clarify: null, ...o });

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-customize-retry";
const S = q(schemaFor(C));
let ids: Map<string, string>;
let queue: CustomizeOutput[] = [];
const sent: ProviderRequest[] = [];
const w = () => ({ company: C, person: ids.get("wade")!, now: new Date("2026-10-27T15:00:00Z") });
type AppRow = { id: string; key: string; file: CapabilityFile };
const apps = () => sql.unsafe<AppRow[]>(`select a.id, a.key, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`);
const appNamed = async (name: string) => (await apps()).find((a) => a.file.name === name)!;

beforeAll(async () => {
  ({ ids } = await seedFernwood(sql, C));
  await installApp(sql, C, { key: "sales_leads", id: randomUUID(), file: salesLeadsFile([ids.get("wade")!]) }, ids.get("wade")!);
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  useProvider({
    call: async (req) => {
      sent.push(req);
      // C2: the router sends these to the planner; the guide gives nothing usable, so C1's plain refusals stay.
      const next = req.prompt.startsWith("customize-planner") ? queue.shift() : req.prompt.startsWith("customize-router") ? { way: "change" } : req.prompt.startsWith("customize-guide") ? "not json" : { suggestions: [] };
      if (!next) throw new Error(`No scripted answer for ${req.prompt}`);
      return { model: "claude-opus-5-5", text: typeof next === "string" ? next : JSON.stringify(next), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
}, 180_000);
afterAll(async () => {
  useProvider(null);
  await sql.end();
});

async function say(appId: string, text: string, answers: CustomizeOutput[]) {
  queue = [...answers];
  sent.length = 0;
  const out = await sendCustomize(sql, w(), appId, text);
  await out.work();
  const reply = (await readChat(sql, w(), out.chatId)).messages.at(-1)!;
  expect(queue).toEqual([]);
  return { chatId: out.chatId, reply, planner: sent.filter((r) => r.prompt === "customize-planner@18") };
}
const capNamed = async (name: string) => (await appNamed(name)).id;

describe("Hiring, already at 6 sheets", () => {
  let hiring: string;
  beforeAll(async () => {
    await fillToSheetLimit(sql, C, "Hiring", ids.get("wade")!);
    hiring = await capNamed("Hiring");
  });

  it("the retry gets the kernel's own problem; after it, the admin reads it in plain words", async () => {
    const r = await say(hiring, "Add an Offers sheet", [answer({ title: "Offers sheet", changes: [offers] }), answer({ title: "Offers sheet", changes: [offers] })]);
    expect(r.planner[1]!.retry!.problems).toEqual(["Hiring: at most 6 sheets; put the rest under Later."]);
    expect(r.reply.status).toBe("done");
    expect(r.reply.text).toBe("I can't apply that. Hiring can have at most 6 sheets in this version, and this would make more.");
  });

  it("the same refusal again becomes a question, and a choice that wouldn't apply goes back to the AI first", async () => {
    const bad = answer({ type: "clarify", title: null, reply: "Hiring has all the sheets it can have. What would help most?", clarify: { question: "Which?", options: [{ label: "Add Offers anyway", changes: [offers] }, { label: "Add Offer amount to Candidates", changes: [offerAmount] }], hint: null } });
    const good = answer({ ...bad, clarify: { question: "Which?", options: [{ label: "Add Offer amount to Candidates", changes: [offerAmount] }, { label: "Add Offer date to Candidates", changes: [change({ ...offerAmount, column: { ...offerAmount.column!, name: "Offer date", type: "date" } })] }], hint: null } });
    const r = await say(hiring, "Add an Offers sheet", [answer({ title: "Offers sheet", changes: [offers] }), answer({ title: "Offers sheet", changes: [offers] }), bad, good]);
    expect(r.planner[2]!.message).toContain("Bike has already answered this with: \"I can't apply that. Hiring can have at most 6 sheets");
    expect(r.planner[3]!.retry!.problems).toEqual(["The choice “Add Offers anyway” wouldn't apply: Hiring: at most 6 sheets; put the rest under Later."]);
    expect(r.reply.parts[0]).toEqual({ kind: "buttons", buttons: [{ action: "plan", label: "Add Offer amount to Candidates" }, { action: "plan", label: "Add Offer date to Candidates" }] });
    // A question saves nothing.
    expect(await plansOf(sql, w(), r.chatId).then((p) => p.filter((x) => x.status === "waiting"))).toEqual([]);
  });

  it("a title of five words is let through; one too long goes back naming it and its length", async () => {
    const five = await say(hiring, "Add offer amount and date", [answer({ title: "Offer amount and offer date", changes: [offerAmount] })]);
    expect(five.planner).toHaveLength(1);
    expect(five.reply.status).toBe("done");
    const r = await say(hiring, "Add offer amount and date", [answer({ title: "The amount and the date of the offer", changes: [offerAmount] }), answer({ title: "Offer details", changes: [offerAmount] })]);
    expect(r.planner[1]!.retry!.problems).toEqual([
      "title: “The amount and the date of the offer” is 8 words; it must be two to four, naming the main thing it adds or changes (“Legal review step”, “Earlier renewal reminders”), even when there are several changes.",
    ]);
    expect(r.reply.status).toBe("done");
  });
});

describe("Sales leads, where Lead owners see their own leads", () => {
  it("a Companies sheet with an Owner previews with what Lead owners will see", async () => {
    const cap = await capNamed("Sales leads");
    const r = await say(cap, "Add a Companies sheet", [answer({ title: "Companies sheet", changes: [sheet("Companies", [{ name: "Name", type: "text" }, { name: "Owner", type: "person", creator: true }])] })]);
    expect(r.planner).toHaveLength(1);
    expect(r.reply.parts).toEqual([{ kind: "change", planId: expect.any(String) }]);
    const [p] = await plansOf(sql, w(), r.chatId);
    expect((p!.draft as unknown as CustomizeDraft).impact).toBe("Lead owners see their own companies, by Owner.");
    // The prompt reads how each role sees each sheet today.
    expect(r.planner[0]!.context).toContain('"Leads": "their own rows, by Owner"');
  });
});
