import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedFernwood } from "../../test/fernwood-db.ts";
import { recordedOrStandIn } from "../../test/recorded.ts";
import { isInForce, walk } from "../appfile/expr.ts";
import type { CapabilityFile, Sheet } from "../appfile/file.ts";
import { useProvider } from "../ai/gateway.ts";
import { connect } from "../db.ts";
import { runQueued } from "../jobs/run.ts";
import { addMessage, getPlan, readChat, startChat, type Who } from "../kernel/chats.ts";
import { KernelError } from "../kernel/company.ts";
import { asPerson, listRows } from "../kernel/reads.ts";
import { write } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { runCreate } from "./create.ts";
import { runDesign } from "./design.ts";
import { registerChatJobs } from "./jobs.ts";
import type { PlanDraft } from "./types.ts";

// From Bike 1's server/chat/{dated,ledger,tree}.replay.test.ts: prompt 2 plans a sheet kept by date, a ledger and a
// tree from Home's chat, on a Fernwood without Customer contracts, and Create makes each. Behaviour, not wording.
// The designer's answers are Bike 1's recordings of the same messages (test/recorded.ts says when a stand-in gives
// them: Freewheel's request differs slightly).

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-kinds-replay";
const S = `"${schemaFor(C)}"`;
// The seed's today: a price from Nov 1 is still to come.
const NOW = new Date("2026-10-27T15:00:00Z");
const MESSAGES = {
  dated: "Sell from a price list: products, each product's price from the date it starts, and quotes that show the price in force on the quote's date.",
  ledger: "Track office equipment: items, and moves in and out. Stock can't go below zero.",
  tree: "We want to keep our product categories, from the broad ones down to the narrow ones, each under the one above it. Dev looks after them with me.",
};
const standIns = new Set<string>();
const DESIGNS: Record<string, string> = { [MESSAGES.dated]: "45975fb675de5c8e", [MESSAGES.ledger]: "e60afa66423384dd", [MESSAGES.tree]: "d929832792f6357a" };

let ids: Map<string, string>;
const wade = (): Who => ({ company: C, person: ids.get("wade")!, now: NOW });
const as = <T>(fn: (tx: import("postgres").TransactionSql, w: Who) => Promise<T>) => sql.begin((tx) => fn(tx, wade())) as Promise<T>;
const appFile = async (id: string) => (await sql.unsafe<{ file: CapabilityFile }[]>(`select v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where a.id = $1`, [id]))[0]!.file;
const ctx = () => ({ company: C, person: ids.get("wade")!, way: "screen" as const, today: "2026-10-27", now: NOW });

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  ids = (await seedFernwood(sql, C, { contracts: false })).ids;
  registerChatJobs(sql);

}, 120_000);
afterAll(async () => {
  console.info(`Kinds replay: Bike 1's recorded answer given by a stand-in for ${[...standIns].join(", ") || "none"}.`);
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

// A new chat's message, planned by prompt 2 and created: the plan's draft and the app's file.
async function planAndCreate(text: string) {
  // Each message's own recording when a stand-in is needed.
  const provider = recordedOrStandIn({ "capability-designer@11": [DESIGNS[text]!] });
  useProvider(provider);
  const chat = (await as((tx, w) => startChat(tx, w, "capability", { text }))).chatId;
  const replyId = await as((tx, w) => addMessage(tx, w, chat, { from: "bike", text: "", status: "working" }));
  const job = { company: C, person: ids.get("wade")!, chatId: chat, now: NOW.toISOString() };
  await runDesign(sql, { ...job, replyId, text, documents: [] });
  const m = (await as((tx, w) => readChat(tx, w, chat))).messages.find((x) => x.id === replyId)!;
  expect(m.status).toBe("done");
  const planId = (m.parts[0] as { planId: string }).planId;
  const draft = (await as((tx, w) => getPlan(tx, w, planId))).draft as PlanDraft;
  const created = await as((tx, w) => addMessage(tx, w, chat, { from: "bike", text: "", status: "working" }));
  await runCreate(sql, { ...job, replyId: created, planId, withImport: false, withoutRestructure: false });
  await runQueued(sql, C);
  for (const p of provider.standIns) standIns.add(p);
  const app = (await as((tx, w) => getPlan(tx, w, planId))).app!;
  return { draft, app, file: await appFile(app) };
}

// A row with what every question of its sheet needs, and a row read back as the kernel works it out.
const fill = (sheet: Sheet, given: Record<string, unknown>, text: string) => {
  const out: Record<string, unknown> = { ...given };
  for (const c of sheet.columns) {
    if (!c.required || c.id in out || c.default || c.type === "step") continue;
    out[c.id] = c.type === "choice" ? c.options![0]!.id : c.type === "person" ? ids.get("wade") : c.type === "date" ? "2026-10-27" : ["number", "money", "days", "percent"].includes(c.type) ? 1 : text;
  }
  return out;
};
const add = async (app: string, sheet: Sheet, given: Record<string, unknown>, text: string) => (await write(sql, ctx(), [{ kind: "add", app, sheet: sheet.id, values: fill(sheet, given, text) }])).rows[0]!;
const rowOf = async (app: string, sheet: string, id: string) => (await asPerson(sql, C, ids.get("wade")!, NOW, (call) => listRows(call, app, sheet))).find((r) => r.id === id)!;

describe("a price list from Home's chat", () => {
  it("plans prices kept by date, and quotes show the price in force on their date", async () => {
    const { draft, app, file } = await planAndCreate(MESSAGES.dated);
    expect(draft.design.capability!.sheets.some((s) => s.kind === "dated")).toBe(true);
    const prices = file.sheets.find((s) => s.kind === "dated")!;
    const d = prices.dated!;
    const key = prices.columns.find((c) => c.id === d.key)!;
    expect(key.type).toBe("link");
    const products = file.sheets.find((s) => s.id === key.link!.sheet)!;
    // The quote's question that reads the price in force, on one of its dates.
    const quotes = file.sheets.find((s) => s.columns.some((c) => c.expr && [...walk(c.expr)].some((n) => isInForce(n) && n.inForce.sheet === prices.id && !!n.inForce.on)))!;
    const shown = quotes.columns.find((c) => c.expr && [...walk(c.expr)].some((n) => isInForce(n) && n.inForce.sheet === prices.id))!;
    const reads = [...walk(shown.expr!)].find(isInForce)!.inForce;

    const laptop = await add(app, products, { [products.titleColumn]: "Laptop" }, "Laptop");
    const priceCol = prices.columns.find((c) => c.id === reads.value)!.id;
    await add(app, prices, { [d.key!]: laptop, [d.from]: "2026-01-01", [priceCol]: 120000 }, "Laptop");
    await add(app, prices, { [d.key!]: laptop, [d.from]: "2026-11-01", [priceCol]: 110000 }, "Laptop");
    // A quote names its product by the column matched to the price list's key.
    const before = await add(app, quotes, { [reads.is!]: laptop, [reads.on!]: "2026-10-20" }, "Laptop");
    const after = await add(app, quotes, { [reads.is!]: laptop, [reads.on!]: "2026-11-03" }, "Laptop");
    expect((await rowOf(app, quotes.id, before)).data[shown.id]).toBe(120000);
    expect((await rowOf(app, quotes.id, after)).data[shown.id]).toBe(110000);
  });
});

describe("a ledger from Home's chat", () => {
  it("plans stock moves as a ledger that can't go below zero, and Create makes one", async () => {
    const { draft, app, file } = await planAndCreate(MESSAGES.ledger);
    const ledger = draft.design.capability!.sheets.find((s) => s.kind === "ledger")!;
    expect(ledger).toMatchObject({ ledger_min: 0 });
    const moves = file.sheets.find((s) => s.kind === "ledger")!;
    const l = moves.ledger!;
    expect(l.min).toBe(0);
    const account = moves.columns.find((c) => c.id === l.account)!;
    expect(account.type).toBe("link");
    const items = file.sheets.find((s) => s.id === account.link!.sheet)!;

    // An item, then a move in and one too many out.
    const item = await add(app, items, { [items.titleColumn]: "Laptops" }, "Laptops");
    const move = (n: number) => add(app, moves, { [l.account]: item, [l.amount]: n }, "Laptops");
    await move(2);
    const refused = await move(-3).then(
      () => "saved",
      (e: unknown) => (e instanceof KernelError ? e.message : Promise.reject(e)),
    );
    expect(refused).toBe("Laptops has 2, so 3 can't be taken.");
    // The item shows what is in stock.
    const shown = items.columns.find((c) => c.type === "computed" && JSON.stringify(c.expr).includes("balanceOf"))!;
    expect((await rowOf(app, items.id, item)).data[shown.id]).toBe(2);
  });
});

describe("a tree from Home's chat", () => {
  it("plans categories as a tree, and Create makes one", async () => {
    const { draft, file } = await planAndCreate(MESSAGES.tree);
    const tree = draft.design.capability!.sheets.find((s) => s.kind === "tree")!;
    expect(tree).toBeDefined();
    const parent = tree.columns.find((c) => c.name === tree.tree_parent)!;
    expect(parent).toMatchObject({ type: "link" });
    const sheet = file.sheets.find((s) => s.kind === "tree")!;
    const col = sheet.columns.find((c) => c.id === sheet.tree!.parent)!;
    expect(col.link).toEqual({ sheet: sheet.id });
  });
});
