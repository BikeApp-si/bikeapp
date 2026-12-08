import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedFernwood } from "../../test/fernwood-db.ts";
import { STEP5 } from "../../test/step5.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { runQueued } from "../jobs/run.ts";
import { addMessage, getPlan, readChat, startChat, type Who } from "../kernel/chats.ts";
import { asPerson, listRows } from "../kernel/reads.ts";
import { schemaFor } from "../tables/apply.ts";
import { runCreate } from "./create.ts";
import { runDesign } from "./design.ts";
import { saveFile } from "./files.ts";
import { runImport } from "./import.ts";
import { registerChatJobs } from "./jobs.ts";
import { send } from "./send.ts";
import type { PlanDraft } from "./types.ts";

// Customer contracts from the messages on 5a, 5c and 5g–5h, replayed from recorded answers on a Fernwood without it:
// the plan, the file checked for import, and Create with its 12 rows. (Bike 1's server/chat/flows.test.ts.)
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-flows";
const S = `"${schemaFor(COMPANY)}"`;
const NOW = new Date("2026-08-12T15:00:00Z");
const files = path.join(import.meta.dirname, "../../test/files");

let ids: Map<string, string>;
const who = (n: string): Who => ({ company: COMPANY, person: ids.get(n)!, now: NOW });
const as = <T>(n: string, fn: (tx: import("postgres").TransactionSql, w: Who) => Promise<T>) => sql.begin((tx) => fn(tx, who(n))) as Promise<T>;
const job = (chatId: string, replyId: string) => ({ company: COMPANY, person: ids.get("wade")!, chatId, replyId, now: NOW.toISOString() });
const appFile = async (id: string) => (await sql.unsafe<{ file: CapabilityFile }[]>(`select v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where a.id = $1`, [id]))[0]?.file;
const appNamed = async (name: string) => (await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).find((a) => a.file.name === name)?.id;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  ids = (await seedFernwood(sql, COMPANY, { contracts: false })).ids;
  registerChatJobs(sql);
});

// A message and Bike's reply, worked out as the app does after it answers.
async function say(chatId: string | null, text: string) {
  const chat = chatId ?? (await as("wade", (tx, w) => startChat(tx, w, "capability", { text }))).chatId;
  if (chatId) await as("wade", (tx, w) => addMessage(tx, w, chat, { from: "person", text }));
  const replyId = await as("wade", (tx, w) => addMessage(tx, w, chat, { from: "bike", text: "", status: "working" }));
  return { chat, replyId };
}
const reply = async (chat: string, id: string) => (await as("wade", (tx, w) => readChat(tx, w, chat))).messages.find((m) => m.id === id)!;

describe("Customer contracts from chat", () => {
  let chat: string;
  let planId: string;

  it("5a–5c: the message becomes a checked plan, with its Audit entry", async () => {
    const r = await say(null, STEP5.contracts);
    chat = r.chat;
    await runDesign(sql, { ...job(chat, r.replyId), text: STEP5.contracts, documents: [] });
    const m = await reply(chat, r.replyId);
    expect(m.status).toBe("done");
    expect(m.parts).toEqual([{ kind: "plan", planId: expect.any(String) }]);
    planId = (m.parts[0] as { planId: string }).planId;
    const plan = await as("wade", (tx, w) => getPlan(tx, w, planId));
    const draft = plan.draft as PlanDraft;
    // Behaviour, not the model's wording: a new Customer contracts with its two reminders, where Wade and
    // Krishna manage every contract and each owner works on their own.
    const capability = draft.design.capability!;
    expect(capability.name).toBe("Customer contracts");
    expect(draft.summary).toMatch(/^1 sheet, \d steps, 2 rules, \d roles$/);
    expect(draft.rules).toHaveLength(2);
    expect(draft.rules.map((r) => r.trigger.kind)).toEqual(["date_reached", "date_reached"]);
    const everyContract = capability.roles.filter((r) => r.scope === "all" && r.can.includes("edit")).flatMap((r) => r.people);
    expect(everyContract.sort()).toEqual(["krishna@fernwood.dev", "wade@fernwood.dev"]);
    expect(capability.roles.some((r) => r.scope === "own" && r.person_column?.column === "Owner")).toBe(true);
    const [entry] = await sql.unsafe<{ details: unknown }[]>(`select details from ${S}.events where chat = $1 and event = 'plan.drafted'`, [chat]);
    expect(entry!.details).toEqual({ plan: "Customer contracts", version: 1, summary: draft.summary });
    // Both prompts ran from recordings, and each call is in the AI log with its chat.
    const calls = await sql.unsafe(`select prompt, passed from ${S}.ai_calls where chat = $1 order by seq`, [chat]);
    expect([...calls]).toEqual([{ prompt: "capability-designer", passed: true }, { prompt: "logic-writer", passed: true }]);
  });

  it("5g: an attached CSV is mapped and checked; 2 rows need a check", async () => {
    const up = await as("wade", (tx, w) => saveFile(tx, w, { name: "contracts.csv", body: readFileSync(path.join(files, "contracts.csv")) }));
    const r = await say(chat, STEP5.importNote);
    await runImport(sql, { ...job(chat, r.replyId), uploadId: up.id });
    expect((await reply(chat, r.replyId)).parts).toEqual([{ kind: "import", planId }]);
    const imported = ((await as("wade", (tx, w) => getPlan(tx, w, planId))).draft as PlanDraft).import!;
    expect(imported).toMatchObject({ fileName: "contracts.csv", rows: 12, columns: 9, unmapped: ["Notes", "Region", "Contract ID"] });
    expect(imported.checks).toEqual([
      { row: "Brightline", issue: "Owner “J. Bell” is not in People", action: "Set the owner to you" },
      { row: "Sable Analytics", issue: "No renewal date", action: "Set Renews on to Start + 1 year" },
    ]);
  });

  it("5h: Create and import 12 contracts, all at once; the plan is created and a ready email waits", async () => {
    const r = await say(chat, "Create and import 12 contracts");
    await runCreate(sql, { ...job(chat, r.replyId), planId, withImport: true, withoutRestructure: false });
    const m = await reply(chat, r.replyId);
    expect(m.status).toBe("done");
    const status = m.parts[0] as { rows: { label: string; state: string }[] };
    expect(status.rows.map((x) => [x.label, x.state])).toEqual([
      ["Sheet: Contracts", "done"], ["Steps", "done"], ["Access", "done"], ["Rules", "done"], ["Data: 12 rows", "done"], ["Overview and views", "done"], ["Connections", "done"],
    ]);
    const plan = await as("wade", (tx, w) => getPlan(tx, w, planId));
    expect(plan.status).toBe("created");
    const file = (await appFile(plan.app!))!;
    const step = file.sheets[0]!.columns.find((c) => c.type === "step")!.id;
    const list = await asPerson(sql, COMPANY, ids.get("wade")!, NOW, (call) => listRows(call, plan.app!, "contracts"));
    expect(list).toHaveLength(12);
    const by = new Map(list.map((x) => [x.data.customer, x]));
    expect(by.get("Brightline")!.data.owner).toBe(ids.get("wade"));
    expect(by.get("Sable Analytics")!.data.renews_on).toBe("2027-10-01"); // Start + 1 year
    expect(by.get("Northwind")!.data[step]).toBe("renewal_due");
    const ready = await sql.unsafe(`select kind, payload from ${S}.outbox where kind = 'ready'`);
    const [app] = await sql.unsafe<{ key: string }[]>(`select key from ${S}.apps where id = $1`, [plan.app]);
    expect([...ready]).toEqual([{ kind: "ready", payload: { app: app!.key, appName: "Customer contracts" } }]);
  });

  it("is private to Wade: Lena, also an admin, can't read it", async () => {
    await expect(as("lena", (tx, w) => readChat(tx, w, chat))).rejects.toThrow("That chat doesn't exist.");
    await expect(as("maya", (tx, w) => startChat(tx, w, "capability", { text: "Hi" }))).rejects.toThrow("Only admins can do that.");
  });
});

describe("Supplier bills from chat, after Customer contracts (5j, 5k)", () => {
  it("is created with its Also changes: purchase lines record what was received, and Budgets' Spent adds up Paid bills", async () => {
    const [spendId, toolsId] = [(await appNamed("Spend"))!, (await appNamed("Tools and budgets"))!];
    const before = (await appFile(spendId))!;
    const up = await as("wade", (tx, w) => saveFile(tx, w, { name: "Purchasing policy.pdf", body: readFileSync(path.join(files, "Purchasing policy.pdf")) }));
    const sent = await as("wade", (tx, w) => send(tx, w, null, STEP5.bills, [up.id]));
    await runQueued(sql, COMPANY);
    const planMsg = (await as("wade", (tx, w) => readChat(tx, w, sent.chatId))).messages.at(-1)!;
    expect(planMsg.status).toBe("done");
    const planId = (planMsg.parts[0] as { planId: string }).planId;
    const draft = (await as("wade", (tx, w) => getPlan(tx, w, planId))).draft as PlanDraft;
    expect(draft.design.also_changes.filter((a) => a.kind === "add").length).toBeGreaterThan(0);

    const r = await say(sent.chatId, "Create Supplier bills and the changes");
    await runCreate(sql, { ...job(sent.chatId, r.replyId), planId, withImport: false, withoutRestructure: false });
    const done = await reply(sent.chatId, r.replyId);
    expect([done.status, done.text]).toEqual(["done", expect.any(String)]);
    const billsId = (await appNamed("Supplier bills"))!;

    // Purchase lines gained a number column for the quantity received.
    const spend = (await appFile(spendId))!;
    const lines = (f: CapabilityFile) => f.sheets.find((x) => x.id === "purchase_lines")!.columns;
    const added = lines(spend).filter((c) => !lines(before).some((b) => b.id === c.id));
    expect(added.some((c) => c.type === "number" && /receiv/i.test(c.name))).toBe(true);

    // Budgets gained a total of the bills that link to each budget, counting only those at Paid.
    const bills = (await appFile(billsId))!;
    const paid = bills.sheets.flatMap((x) => x.steps ?? []).find((st) => /paid/i.test(st.name))!;
    const budgets = (await appFile(toolsId))!.sheets.find((x) => x.id === "budgets")!;
    const spent = budgets.columns.find((c) => c.expr && typeof c.expr === "object" && "sumOf" in c.expr && c.expr.sumOf.capability === billsId);
    expect(spent?.expr).toMatchObject({ sumOf: { capability: billsId, steps: [paid.id] } });
    // A purchase can move on past Received to the new step.
    const purchases = spend.sheets.find((x) => x.id === "purchases")!;
    expect(purchases.steps!.find((st) => st.id === "received")!.end).toBeUndefined();
  });
});
