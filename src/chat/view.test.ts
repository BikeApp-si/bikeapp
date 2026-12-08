import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { contractsFile, PEOPLE } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { enqueue } from "../jobs/queue.ts";
import { listChats } from "../kernel/chat-list.ts";
import { addMessage, savePlan, startChat, touchChat, type Who } from "../kernel/chats.ts";
import { installApp, setupCompany } from "../kernel/company.ts";
import { schemaFor } from "../tables/apply.ts";
import { chatPlace, chatView } from "./view.ts";

// Something to run while the view is being drawn: after it has read the chat's replies, before it looks at plans.
const during = vi.hoisted(() => ({ run: null as null | (() => Promise<void>) }));
vi.mock("../kernel/chats.ts", async (original) => {
  const real = await original<typeof import("../kernel/chats.ts")>();
  return {
    ...real,
    plansIn: async (...a: Parameters<typeof real.plansIn>) => {
      const run = during.run;
      during.run = null;
      if (run) await run();
      return real.plansIn(...a);
    },
  };
});

// #12: a Customize chat opened from Chats showed "Something went wrong": Home drew its Customize change as an app
// plan. A Customize chat opens in its app's Customize tab (12e), Company rules in Ontology; Home still draws one
// without failing. (Bike 1's server/chat/view.test.ts.)
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-chat-view";
const S = `"${schemaFor(COMPANY)}"`;
const ada: Who = { company: COMPANY, person: PEOPLE.wade };
const as = <T>(fn: (tx: import("postgres").TransactionSql, w: Who) => Promise<T>) => sql.begin((tx) => fn(tx, { ...ada, now: new Date() })) as Promise<T>;
const cap = "contracts";

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [{ id: PEOPLE.wade, name: "Ada Admin", email: "ada@v.dev", admin: true }]);
  await installApp(sql, COMPANY, { key: cap, id: cap, file: contractsFile([PEOPLE.wade]) });
});

const customizeChat = async (app: string) => {
  const { chatId, messageId } = await as((tx, w) => startChat(tx, w, "customize", { text: "Add a legal review" }));
  await as((tx, w) => touchChat(tx, w, chatId, { title: "Customize Customer contracts", apps: [app] }));
  await as((tx, w) => savePlan(tx, w, chatId, messageId, { kind: "customize", capability: "Customer contracts", version: 2 }, { name: "Customer contracts", summary: "1 change" }));
  return chatId;
};
const setStatus = (id: string, status: string) => sql.unsafe(`update ${S}.jobs set status = $2 where id = $1`, [id, status]);

describe("where a chat opens (#12)", () => {
  it("opens a Customize chat in its capability's Customize tab, from Chats and from an old Home link", async () => {
    const chatId = await customizeChat(cap);
    const href = `/a/${cap}?tab=customize`;
    expect((await as((tx, w) => listChats(tx, w))).find((r) => r.id === chatId)?.href).toBe(href);
    expect(await as((tx, w) => chatPlace(tx, w, chatId))).toBe(href);
  });

  it("opens Company rules in Ontology, and every other chat on Home", async () => {
    const company = await as((tx, w) => startChat(tx, w, "company", { text: "Every expense needs a receipt" }));
    const plain = await as((tx, w) => startChat(tx, w, "capability", { text: "Track contracts" }));
    expect(await as((tx, w) => chatPlace(tx, w, company.chatId))).toBe("/ontology?tab=rules");
    expect(await as((tx, w) => chatPlace(tx, w, plain.chatId))).toBeNull();
    expect((await as((tx, w) => listChats(tx, w))).find((r) => r.id === plain.chatId)?.href).toBe(`/home?chat=${plain.chatId}`);
  });

  it("keeps a Customize chat on Home when its capability is gone, and draws it there without failing", async () => {
    const chatId = await customizeChat("a-deleted-capability");
    const view = await as((tx, w) => chatView(tx, w, chatId));
    expect(view.plans).toEqual({});
    expect(view.messages[0]!.text).toBe("Add a legal review");
    expect(await as((tx, w) => chatPlace(tx, w, chatId))).toBeNull();
  });
});

// Build all's job had ended at the one question, and the answer's job was building the same reply; read in the wrong
// order, the reply looked stopped and the page stopped asking for it.
describe("a reply still working", () => {
  it("hasn't stopped while any of its jobs is queued or running, in either order", async () => {
    for (const order of [["done", "running"], ["running", "done"]] as const) {
      const { chatId } = await as((tx, w) => startChat(tx, w, "capability", { text: "Set Bike up from these" }));
      const replyId = await as((tx, w) => addMessage(tx, w, chatId, { from: "bike", text: "Building.", status: "working" }));
      for (const status of order) {
        const id = await as((tx) => enqueue(tx, COMPANY, ada.person, "build", {}, { message: replyId }));
        await setStatus(id, status);
      }
      const view = await as((tx, w) => chatView(tx, w, chatId));
      expect(view.messages.find((m) => m.id === replyId)?.stale).toBe(false);
      expect(view.working).toBe(true);
    }
  });

  it("has stopped once every job of it has ended", async () => {
    const { chatId } = await as((tx, w) => startChat(tx, w, "capability", { text: "Set Bike up from these" }));
    const replyId = await as((tx, w) => addMessage(tx, w, chatId, { from: "bike", text: "Building.", status: "working" }));
    for (const status of ["done", "failed"] as const) {
      const id = await as((tx) => enqueue(tx, COMPANY, ada.person, "build", {}, { message: replyId }));
      await setStatus(id, status);
    }
    const view = await as((tx, w) => chatView(tx, w, chatId));
    expect(view.messages.find((m) => m.id === replyId)?.stale).toBe(true);
    expect(view.working).toBe(false);
  });
});

// Its job ended while the page was being drawn: the reply had been read as still working, the job then as done, so it
// read as stopped and the page stopped asking. The jobs are read first, so a job that ends mid-view leaves its reply
// working, and the next look shows it finished.
describe("a job that ends while the view is drawn", () => {
  it("doesn't make its reply look stopped", async () => {
    const { chatId } = await as((tx, w) => startChat(tx, w, "capability", { text: "Add a Customers app" }));
    const replyId = await as((tx, w) => addMessage(tx, w, chatId, { from: "bike", text: "Working on it.", status: "working" }));
    const jobId = await as((tx) => enqueue(tx, COMPANY, ada.person, "design", {}, { message: replyId }));
    await setStatus(jobId, "running");
    during.run = async () => {
      await sql.unsafe(`update ${S}.messages set status = 'done', text = 'Here is the plan.' where id = $1`, [replyId]);
      await setStatus(jobId, "done");
    };
    const view = await as((tx, w) => chatView(tx, w, chatId));
    expect(during.run).toBeNull(); // it ran, mid-view
    expect(view.messages.find((m) => m.id === replyId)?.stale).toBe(false);
    expect(view.working).toBe(true);
    // The next look: finished, not stopped.
    const next = await as((tx, w) => chatView(tx, w, chatId));
    expect(next.messages.find((m) => m.id === replyId)).toMatchObject({ status: "done", stale: false });
    expect(next.working).toBe(false);
  });
});
