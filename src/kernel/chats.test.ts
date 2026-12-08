import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { dateLines, listChats, searchChats, searchQuery, stamp } from "./chat-list.ts";
import { addMessage, getPlan, plansIn, readChat, renameChat, savePlan, startChat, touchChat, turnInto, updateMessage, waitingPlan, type Who } from "./chats.ts";
import { setupCompany } from "./company.ts";
import { eventsOf } from "./events.ts";

// Chats with Bike (F9), from Bike 1's chats, chat-list and chat-search tests: private to their author, Bike's messages
// written as they are worked on, plans in versions, searched by their words. In Freewheel anyone may start a task chat.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-chats";
const OTHER = "t-chats-other";
const ID = { ada: "00000000-0000-4000-8000-0000000009a1", priya: "00000000-0000-4000-8000-0000000009a2", maya: "00000000-0000-4000-8000-0000000009a3" };
const as = <T>(who: keyof typeof ID, fn: (tx: import("postgres").TransactionSql, w: Who) => Promise<T>, company = C) => sql.begin((tx) => fn(tx, { company, person: ID[who] })) as Promise<T>;

beforeAll(async () => {
  for (const c of [C, OTHER]) await sql.unsafe(`drop schema if exists ${schemaFor(c)} cascade`);
  const people = [
    { id: ID.ada, name: "Ada Admin", email: "ada@c.dev", admin: true },
    { id: ID.priya, name: "Priya Nair", email: "priya@c.dev", admin: true },
    { id: ID.maya, name: "Maya Chen", email: "maya@c.dev" },
  ];
  await setupCompany(sql, C, people);
  await setupCompany(sql, OTHER, people);
});

describe("chats", () => {
  it("keeps a chat's messages in order, and only Bike's change after they are sent", async () => {
    const { chatId, messageId } = await as("ada", (tx, w) => startChat(tx, w, "capability", { text: "Track contracts" }));
    const reply = await as("ada", (tx, w) => addMessage(tx, w, chatId, { from: "bike", text: "", status: "working" }));
    await as("ada", (tx, w) => updateMessage(tx, w, reply, { text: "Done.", status: "done" }));
    const { messages } = await as("ada", (tx, w) => readChat(tx, w, chatId));
    expect(messages.map((m) => [m.from, m.text, m.status])).toEqual([["person", "Track contracts", "done"], ["bike", "Done.", "done"]]);
    await expect(as("ada", (tx, w) => updateMessage(tx, w, messageId, { text: "Edited" }))).rejects.toThrow("Only Bike's messages change after they are sent.");
    await expect(as("ada", (tx, w) => updateMessage(tx, w, "00000000-0000-4000-8000-000000000000", { text: "x" }))).rejects.toThrow("That message doesn't exist.");
    await expect(as("ada", (tx, w) => addMessage(tx, w, chatId, { from: "person", text: "  " }))).rejects.toThrow("Type a message first.");
  });

  // Changed on purpose (decided Dec 6, E1 question 1): anyone may ask Bike to do their work; building stays admins'.
  it("is the author's alone; anyone starts a task chat, and only admins build", async () => {
    const { chatId } = await as("ada", (tx, w) => startChat(tx, w, "capability", { text: "Mine" }));
    await expect(as("priya", (tx, w) => readChat(tx, w, chatId))).rejects.toThrow("That chat doesn't exist.");
    await expect(as("maya", (tx, w) => startChat(tx, w, "capability", { text: "Hi" }))).rejects.toThrow("Only admins can do that.");
    const task = await as("maya", (tx, w) => startChat(tx, w, "task", { text: "Request two days off next week" }));
    expect((await as("maya", (tx, w) => readChat(tx, w, task.chatId))).chat.kind).toBe("task");
  });

  it("keeps plan versions: a new one replaces the waiting one, each with its event", async () => {
    const { chatId, messageId } = await as("ada", (tx, w) => startChat(tx, w, "capability", { text: "Plan" }));
    const v1 = await as("ada", (tx, w) => savePlan(tx, w, chatId, messageId, { a: 1 }, { name: "Contracts", summary: "1 sheet" }));
    const v2 = await as("ada", (tx, w) => savePlan(tx, w, chatId, messageId, { a: 2 }, { name: "Contracts", summary: "1 sheet, 2 rules" }));
    expect((await as("ada", (tx, w) => plansIn(tx, w, chatId))).map((p) => [p.version, p.status])).toEqual([[1, "replaced"], [2, "waiting"]]);
    expect((await as("ada", (tx, w) => waitingPlan(tx, w, chatId)))!.id).toBe(v2.id);
    expect((await as("ada", (tx, w) => getPlan(tx, w, v1.id))).draft).toEqual({ a: 1 });
    await expect(as("priya", (tx, w) => getPlan(tx, w, v1.id))).rejects.toThrow("That chat doesn't exist.");
    await expect(as("ada", (tx, w) => getPlan(tx, w, "00000000-0000-4000-8000-000000000000"))).rejects.toThrow("That plan doesn't exist.");
    const events = await eventsOf(sql, C, { chat: chatId });
    expect(events.map((e) => ({ event: e.event, details: e.details }))).toEqual([
      { event: "plan.drafted", details: { plan: "Contracts", version: 1, summary: "1 sheet" } },
      { event: "plan.tweaked", details: { plan: "Contracts", version: 2, summary: "1 sheet, 2 rules" } },
    ]);
  });

  it("names a chat once, and adds the apps it touched; touching it again with nothing new changes nothing", async () => {
    const { chatId } = await as("ada", (tx, w) => startChat(tx, w, "capability", { text: "Name me" }));
    await as("ada", (tx, w) => touchChat(tx, w, chatId, { title: "Customer contracts" }));
    await as("ada", (tx, w) => touchChat(tx, w, chatId, { title: "Something else" }));
    await as("ada", (tx, w) => touchChat(tx, w, chatId, { apps: ["a"] }));
    await as("ada", (tx, w) => touchChat(tx, w, chatId, { apps: ["a", "b"] }));
    const { chat } = await as("ada", (tx, w) => readChat(tx, w, chatId));
    expect([chat.title, chat.apps]).toEqual(["Customer contracts", ["a", "b"]]);
  });

  it("names a Customize chat again by each change it applies; no other chat (12b)", async () => {
    const { chatId } = await as("ada", (tx, w) => startChat(tx, w, "customize", { text: "Add a legal review" }));
    await as("ada", (tx, w) => touchChat(tx, w, chatId, { title: "Customize Customer contracts" }));
    await as("ada", (tx, w) => renameChat(tx, w, chatId, "Customer contracts: Legal review step"));
    expect((await as("ada", (tx, w) => readChat(tx, w, chatId))).chat.title).toBe("Customer contracts: Legal review step");
    const other = await as("ada", (tx, w) => startChat(tx, w, "capability", { text: "Name me" }));
    await expect(as("ada", (tx, w) => renameChat(tx, w, other.chatId, "Something else"))).rejects.toThrow("Only a Customize chat is named again.");
  });

  it("turns only a new chat into a report or a build", async () => {
    const { chatId } = await as("ada", (tx, w) => startChat(tx, w, "capability", { text: "Spend by team?" }));
    await as("ada", (tx, w) => turnInto(tx, w, chatId, "report"));
    await expect(as("ada", (tx, w) => turnInto(tx, w, chatId, "build"))).rejects.toThrow("Only a new chat can become a build.");
    await expect(as("ada", (tx, w) => turnInto(tx, w, chatId, "report"))).rejects.toThrow("Only a new chat can become a report.");
  });

  it("lists a person's own chats, newest first, with what each did", async () => {
    const mine = await as("maya", (tx, w) => listChats(tx, w));
    expect(mine.map((c) => [c.title, c.did])).toEqual([["Request two days off next week", "Task"]]);
    expect((await as("ada", (tx, w) => listChats(tx, w))).every((c) => c.href.startsWith("/home?chat=") || c.href.startsWith("/a/"))).toBe(true);
  });
});

describe("chat times", () => {
  const TZ = "America/Chicago";
  const now = new Date("2026-10-27T15:00:00Z");
  it("says Today with the time, or the date", () => {
    expect(stamp(new Date("2026-10-27T14:15:00Z"), TZ, "2026-10-27")).toEqual({ when: "Today, 09:15", day: "09:15" });
    expect(stamp(new Date("2026-10-23T21:40:00Z"), TZ, "2026-10-27")).toEqual({ when: "Oct 23, 16:40", day: "Oct 23" });
  });

  it("puts a date line above the first message of each day, once a chat isn't all from today", () => {
    const at = (id: string, iso: string) => ({ id, at: new Date(iso) });
    expect(dateLines([at("a", "2026-10-27T14:00:00Z"), at("b", "2026-10-27T14:01:00Z")], TZ, now)).toEqual({});
    expect(dateLines([at("a", "2026-10-22T19:51:00Z"), at("b", "2026-10-22T19:52:00Z"), at("c", "2026-10-27T14:15:00Z"), at("d", "2026-10-27T14:16:00Z")], TZ, now)).toEqual({ a: "Oct 22, 14:51", c: "Today, 09:15" });
  });
});

describe("searching chats", () => {
  let spend: string;
  beforeAll(async () => {
    ({ chatId: spend } = await as("ada", (tx, w) => startChat(tx, w, "report", { text: "Show spend by team this quarter against each team's budget." })));
    await as("ada", (tx, w) => touchChat(tx, w, spend, { title: "Spend by team, Q4" }));
    await as("ada", (tx, w) => addMessage(tx, w, spend, { from: "bike", text: "This quarter so far, teams have spent **$95,300** of $140,000. Marketing has used 87% and Engineering 82%, with two months to go." }));
    const { chatId } = await as("ada", (tx, w) => startChat(tx, w, "report", { text: "Who starts in November?" }));
    await as("ada", (tx, w) => touchChat(tx, w, chatId, { title: "November starters" }));
    await as("priya", (tx, w) => startChat(tx, w, "report", { text: "Engineering hiring plan" }));
  });

  it("finds words in messages, with the line that matched and the word marked", async () => {
    const found = await as("ada", (tx, w) => searchChats(tx, w, "engineering"));
    expect(found.map((f) => f.title)).toEqual(["Spend by team, Q4"]);
    const line = found[0]!.match!;
    expect(line.filter((p) => p.bold).map((p) => p.text)).toEqual(["Engineering"]);
    expect(line.map((p) => p.text).join("")).not.toContain("**");
  });

  it("finds titles, word stems and the start of the last word", async () => {
    expect((await as("ada", (tx, w) => searchChats(tx, w, "November"))).map((f) => f.title)).toEqual(["November starters"]);
    expect((await as("ada", (tx, w) => searchChats(tx, w, "teams budgets"))).map((f) => f.title)).toEqual(["Spend by team, Q4"]);
    expect((await as("ada", (tx, w) => searchChats(tx, w, "engin"))).map((f) => f.title)).toEqual(["Spend by team, Q4"]);
    expect(await as("ada", (tx, w) => searchChats(tx, w, "payroll"))).toEqual([]);
  });

  it("reads typed symbols as nothing but words, and an empty search finds nothing", async () => {
    expect(searchQuery("  ")).toBeNull();
    expect(searchQuery("spend & !(team) | x:*")).toBe("spend & team & x:*");
    expect(await as("ada", (tx, w) => searchChats(tx, w, "!&|"))).toEqual([]);
  });

  it("never finds another person's chats, nor anything in another company", async () => {
    expect((await as("priya", (tx, w) => searchChats(tx, w, "engineering"))).map((f) => f.title)).toEqual(["Engineering hiring plan"]);
    expect((await as("ada", (tx, w) => searchChats(tx, w, "hiring"))).map((f) => f.title)).toEqual([]);
    expect((await as("maya", (tx, w) => searchChats(tx, w, "engineering"))).map((f) => f.title)).toEqual([]);
    expect(await as("ada", (tx, w) => searchChats(tx, w, "engineering"), OTHER)).toEqual([]);
  });
});
