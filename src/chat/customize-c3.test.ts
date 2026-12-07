import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fillToSheetLimit } from "../../test/at-limit.ts";
import { seedFernwood } from "../../test/fernwood-seeded.ts";
import { salesLeadsFile } from "../../test/fixtures.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { useProvider } from "../ai/gateway.ts";
import { fixturesProvider } from "../ai/providers/fixtures.ts";
import type { ProviderResponse } from "../ai/providers/types.ts";
import { readChat, type Message, type Part } from "../kernel/chats.ts";
import { installApp } from "../kernel/company.ts";
import { applyCustomizeIn } from "../kernel/customize/apply.ts";
import { plansOf } from "../kernel/customize/propose.ts";
import { write } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import hiringAdvice from "../../test/customize-c3-hiring.json" with { type: "json" };
import { sendCustomize, type CustomizeDraft, type Via } from "./customize.ts";

// From Bike 1's server/chat/customize-c3.test.ts.
// C3's questions, replayed from recorded answers in the order scripts/ai-record.ts recorded them: advice, grouped,
// with fields and where each item lives; buttons only for changes the kernel would apply, never more new sheets than
// the capability has room for; links to Home for what is its own capability or a report. Advice changes nothing.

// Bike 1's tests/customize-c3.ts: the questions, and Income and expenses with its six entries (two without a
// category, none with a receipt).
const C3 = {
  income: "what other sheets can be added here to improve this capability?",
  sales: "How can this be better?",
  hiring: "What do other companies track for hiring?",
  onboarding: "What am I missing?",
} as const;
const CATEGORIES = ["Sales", "Services", "Other income", "Salaries", "Software", "Travel", "Office", "Marketing", "Taxes", "Other"];
const options = (xs: string[]) => xs.map((n) => ({ id: n.toLowerCase().replace(/[^a-z0-9]+/g, "_"), name: n }));
function incomeExpensesFile(finance: string[]): CapabilityFile {
  return {
    name: "Income and expenses",
    icon: "wallet",
    sheets: [
      {
        id: "entries",
        name: "Entries",
        kind: "list",
        row: { one: "entry", many: "entries" },
        titleColumn: "description",
        columns: [
          { id: "description", name: "Description", type: "text", required: true },
          { id: "type", name: "Type", type: "choice", options: options(["Income", "Expense"]), required: true },
          { id: "category", name: "Category", type: "choice", options: options(CATEGORIES) },
          { id: "amount", name: "Amount", type: "money", required: true },
          { id: "date", name: "Date", type: "date", required: true, default: { kind: "today" } },
          { id: "paid_to", name: "Paid to or received from", type: "text" },
          { id: "recorded_by", name: "Recorded by", type: "person", default: { kind: "creator" } },
          { id: "receipt", name: "Receipt", type: "file" },
          { id: "notes", name: "Notes", type: "long_text" },
        ],
      },
    ],
    roles: [
      { id: "owner", name: "Finance", members: { kind: "people", people: finance }, can: ["see", "add", "edit", "customize"], scope: "all" },
      { id: "recorders", name: "Recorders", members: { kind: "column", sheet: "entries", column: "recorded_by" }, can: ["see", "add", "edit"], scope: "own", scopeColumns: { entries: { column: "recorded_by" } } },
    ],
    rules: [],
    later: [],
  };
}
const ENTRIES: [string, string, string | null, number, string, string][] = [
  ["Client retainer, Northwind", "income", "services", 1200000, "2026-10-01", "Northwind"],
  ["Figma, team plan", "expense", "software", 7500, "2026-10-03", "Figma"],
  ["Flights to Austin", "expense", "travel", 64000, "2026-10-08", "United"],
  ["Office snacks", "expense", null, 4200, "2026-10-10", "Costco"],
  ["test", "expense", null, 100, "2026-10-12", ""],
  ["Payroll, October", "expense", "salaries", 3800000, "2026-10-31", "Gusto"],
];

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-customize-c3r";
const S = q(schemaFor(C));
let ids: Map<string, string>;
const at = new Date("2026-10-27T15:00:00Z");
const w = () => ({ company: C, person: ids.get("wade")!, now: at });
const ctx = () => ({ company: C, person: ids.get("wade")!, way: "screen" as const, today: "2026-10-27", now: at });
const capNamed = async (name: string) =>
  (await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).find((a) => a.file.name === name)!.id;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  ({ ids } = await seedFernwood(sql, C));
  const wade = ids.get("wade")!;
  await installApp(sql, C, { key: "sales-leads", id: randomUUID(), file: salesLeadsFile([wade, ids.get("dev")!]) }, wade);
  const income = randomUUID();
  await installApp(sql, C, { key: "income-and-expenses", id: income, file: incomeExpensesFile([wade]) }, wade);
  for (const [description, type, category, amount, date, paid_to] of ENTRIES)
    await write(sql, ctx(), [{ kind: "add", app: income, sheet: "entries", values: { description, type, ...(category ? { category } : {}), amount, date, paid_to } }]);
  await fillToSheetLimit(sql, C, "Hiring", wade);
}, 180_000);
afterAll(() => sql.end());

async function say(capName: string, text: string, via: Via = "typed"): Promise<{ chatId: string; reply: Message }> {
  const out = await sendCustomize(sql, w(), await capNamed(capName), text, via);
  await out.work();
  const reply = (await readChat(sql, w(), out.chatId)).messages.at(-1)!;
  expect(reply.status).toBe("done");
  return { chatId: out.chatId, reply };
}
type Advice = Extract<Part, { kind: "advice" }>;
const adviceOf = (m: Message) => m.parts.find((p): p is Advice => p.kind === "advice")!;
const buttons = (m: Message) => m.parts.flatMap((p) => (p.kind === "buttons" ? p.buttons : []));
const links = (m: Message) => m.parts.flatMap((p) => (p.kind === "link" ? [p] : []));
const version = async (capName: string) => (await sql.unsafe<{ version: number }[]>(`select version from ${S}.apps where id = $1`, [await capNamed(capName)]))[0]!.version;

class Rollback extends Error {}

describe("Income and expenses: “what other sheets can be added here to improve this capability?”", () => {
  let reply: Message;
  let chatId: string;

  it("gets advice in groups, each item with why, fields and where it lives, and where to start", async () => {
    ({ reply, chatId } = await say("Income and expenses", C3.income));
    const a = adviceOf(reply);
    const items = a.groups.flatMap((g) => g.items);
    expect(items.length).toBeGreaterThanOrEqual(3);
    expect(a.groups.length).toBeGreaterThanOrEqual(2);
    expect(items.every((i) => i.why.length > 0)).toBe(true);
    // A change here has its fields, unless it's a rule ("a rule can add them on a set day"), which has none.
    expect(items.filter((i) => i.place === "here").every((i) => i.fields.length > 0 || /when|remind|ask|rule/i.test(i.title + i.why))).toBe(true);
    expect(a.start.length).toBeGreaterThan(0);
    // It read the counts: 2 of the 6 entries have no category.
    expect(JSON.stringify(a)).toMatch(/\b(2|two)\b[^.]*categor|categor[^.]*\b(2|two)\b/i);
  });

  it("changes nothing, and its buttons go to the planner; what's its own capability or a report links to Home, filled in", async () => {
    expect(await version("Income and expenses")).toBe(1);
    expect(await plansOf(sql, w(), chatId)).toEqual([]);
    expect(buttons(reply).length).toBeGreaterThan(0);
    expect(buttons(reply).every((b) => b.action === "plan")).toBe(true);
    expect(links(reply).length).toBeGreaterThan(0);
    expect(links(reply).every((l) => l.href.startsWith("/home?ask=") && decodeURIComponent(l.href.slice("/home?ask=".length)).length > 0)).toBe(true);
  });

  it("its first button, pressed, is a preview that applies", async () => {
    const r = await say("Income and expenses", buttons(reply)[0]!.label, "plan");
    expect(r.reply.parts).toEqual([{ kind: "change", planId: expect.any(String) }]);
    const plan = (await plansOf(sql, w(), r.chatId)).findLast((p) => p.status === "waiting")!;
    const draft = plan.draft as unknown as CustomizeDraft;
    await expect(
      sql.begin(async (tx) => {
        await applyCustomizeIn(tx, ctx(), draft.app, draft.changes, { basedOn: draft.basedOn, chat: r.chatId });
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
  });
});

describe("advice elsewhere", () => {
  it("Sales leads: “how can this be better?” gets advice", async () => {
    const { reply } = await say("Sales leads", C3.sales);
    expect(adviceOf(reply).groups.flatMap((g) => g.items).length).toBeGreaterThanOrEqual(3);
  });

  // A stand-in: Bike 1's Hiring had candidates' CVs uploaded, and Freewheel keeps no uploads, so the counts the
  // advisor reads differ and its request can't match. It answers with Bike 1's two recorded answers (the first, then
  // the retry's); every other request is still replayed from the recordings.
  it("Hiring, at its 6 sheets: no new sheet is offered here", async () => {
    const recorded = [...(hiringAdvice as ProviderResponse[])];
    const fixtures = fixturesProvider();
    useProvider({ call: async (req, key) => (req.prompt === "customize-advisor@2" ? recorded.shift()! : fixtures.call(req, key)) });
    const { reply } = await say("Hiring", C3.hiring).finally(() => useProvider(null));
    expect(recorded).toEqual([]);
    expect(adviceOf(reply).groups.flatMap((g) => g.items).length).toBeGreaterThanOrEqual(3);
    expect(buttons(reply).some((b) => /\bsheet\b/i.test(b.label))).toBe(false);
  });

  it("Onboarding: “what am I missing?” gets advice, and nothing changes", async () => {
    const before = await version("Onboarding");
    const { reply } = await say("Onboarding", C3.onboarding);
    expect(adviceOf(reply)).toBeDefined();
    expect(await version("Onboarding")).toBe(before);
  });
});
