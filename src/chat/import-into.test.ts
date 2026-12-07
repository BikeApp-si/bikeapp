import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { useProvider } from "../ai/gateway.ts";
import { connect } from "../db.ts";
import { addMessage, readChat, savePlan, startChat } from "../kernel/chats.ts";
import { installApp, setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { contractRules, contracts } from "../kernel/plans/fixtures.ts";
import { checkPlan } from "../kernel/plans/plan.ts";
import { asPerson, listRows } from "../kernel/reads.ts";
import { schemaFor } from "../tables/apply.ts";
import { saveFile } from "./files.ts";
import { addFoundChoices, importChecked, runImportInto } from "./import-into.ts";
import { runImport } from "./import.ts";
import type { PlanDraft } from "./types.ts";

// 5i's Import a spreadsheet: a CSV into an app that exists, checked first, then imported all at once. Bike 1's test
// sends through send.ts; here the chat, Bike's working reply and the job are made as send.ts makes them.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const COMPANY = "t-import-into";
const ids = { wade: "00000000-0000-4000-8000-0000000000a1", krishna: "00000000-0000-4000-8000-0000000000a2", rita: "00000000-0000-4000-8000-0000000000a3" };
const capId = "00000000-0000-4000-8000-0000000000c1";
const w = { company: COMPANY, person: ids.wade };
const CSV = readFileSync(path.join(import.meta.dirname, "../../test/files/contracts.csv"));

// Prompt 2b's answer, as the small model gives it for contracts.csv (a stand-in, as in Bike 1's test).
const mapping = {
  mapping: [
    { from: "Client", to: "Customer", format: null, values: [] },
    { from: "ARR", to: "Value a year", format: null, values: [] },
    { from: "Start date", to: "Start", format: "MM/DD/YYYY", values: [] },
    { from: "Renewal", to: "Renews on", format: "MM/DD/YYYY", values: [] },
    { from: "Account owner", to: "Owner", format: null, values: [] },
    { from: "Stage", to: "Status", format: null, values: [] },
  ],
  unmapped: ["Notes", "Region", "Contract ID"],
  problems: [],
};

// send.ts with a file and an app: the chat, Bike's working reply, then the job.
async function send(sheetId?: string, file: { name: string; body: Uint8Array } = { name: "contracts.csv", body: CSV }) {
  const { chatId, replyId, uploadId } = await sql.begin(async (tx) => {
    const up = await saveFile(tx, w, file);
    const { chatId } = await startChat(tx, w, "capability", { text: "", parts: [{ kind: "file", uploadId: up.id, name: up.name, detail: "CSV" }] });
    const replyId = await addMessage(tx, w, chatId, { from: "bike", text: "", status: "working" });
    return { chatId, replyId, uploadId: up.id };
  });
  await runImportInto(sql, { company: COMPANY, person: ids.wade, chatId, replyId, uploadId, capabilityId: capId, ...(sheetId ? { sheetId } : {}) });
  return chatId;
}
const lastReply = async (chatId: string) => (await sql.begin((tx) => readChat(tx, w, chatId))).messages.at(-1)!;
// send.ts's importNow: the click as the person's message, then Bike's reply.
const importNow = (chatId: string, messageId: string, label: string) =>
  sql.begin(async (tx) => {
    await addMessage(tx, w, chatId, { from: "person", text: label });
    const done = await importChecked(tx, w, chatId, messageId);
    await addMessage(tx, w, chatId, { from: "bike", text: done.text, parts: done.parts });
  });
const contractRows = () => asPerson(sql, COMPANY, ids.wade, new Date(), (call) => listRows(call, capId, "contracts", { limit: 100 }));

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ids.wade, name: "Wade Wilson", email: "wade@fernwood.dev", admin: true },
    { id: ids.krishna, name: "Krishna", email: "krishna@fernwood.dev" },
    { id: ids.rita, name: "Rita Gomez", email: "rita@fernwood.dev" },
  ]);
  // Customer contracts, created empty (5i).
  const plan = checkPlan({ capability: contracts, rules: contractRules, alsoChanges: [] }, { newId: capId, files: new Map(), people: new Map([["wade@fernwood.dev", ids.wade], ["krishna@fernwood.dev", ids.krishna], ["rita@fernwood.dev", ids.rita]]) });
  expect(plan.problems).toEqual([]);
  await installApp(sql, COMPANY, { key: "customer_contracts", id: capId, file: plan.file }, ids.wade);
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  useProvider({ call: async () => ({ model: "claude-haiku-5-5", text: JSON.stringify(mapping), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 }) });
});
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("importing a spreadsheet into a capability that exists", () => {
  let chatId: string;
  let replyId: string;

  it("checks the file against the capability's sheet and says what it will do", async () => {
    chatId = await send();
    const reply = await lastReply(chatId);
    replyId = reply.id;
    expect(reply.status).toBe("done");
    const part = reply.parts[0]!;
    if (part.kind !== "import_rows") throw new Error("no import");
    expect(part).toMatchObject({ capabilityId: capId, capability: "Customer contracts", draft: { rows: 12, columns: 9 } });
    expect(part.draft.checks.map((c) => c.row)).toEqual(["Brightline", "Sable Analytics"]);
    expect(await contractRows()).toHaveLength(0);
  });

  it("imports the 12 rows on Import, once, with an Audit entry pointing to the chat", async () => {
    await importNow(chatId, replyId, "Import 12 contracts");
    expect(await contractRows()).toHaveLength(12);
    const { messages } = await sql.begin((tx) => readChat(tx, w, chatId));
    expect(messages.slice(-2).map((m) => m.text)).toEqual(["Import 12 contracts", "**12 contracts** are in Customer contracts."]);
    const [entry] = await eventsOf(sql, COMPANY, { event: ["import.done"], chat: chatId });
    expect(entry!.details).toEqual({ file: "contracts.csv", rows: 12 });
    await expect(importNow(chatId, replyId, "Import 12 contracts")).rejects.toThrow("Those rows have already been imported.");
    expect(await contractRows()).toHaveLength(12);
  });

  // N2: from the app's ⋯ menu, into the sheet shown, though the app has rows now.
  it("imports into a sheet named from the app's menu, also once the app has rows", async () => {
    const chat = await send("contracts");
    const reply = await lastReply(chat);
    expect(reply.parts[0]).toMatchObject({ kind: "import_rows", sheetId: "contracts", draft: { sheet: "Contracts", rows: 12 } });
    await importNow(chat, reply.id, "Import 12 contracts");
    expect(await contractRows()).toHaveLength(24);
  });

  it("refuses a sheet the admin can't add to", async () => {
    const chat = await send("nope");
    expect(await lastReply(chat)).toMatchObject({ status: "failed", text: "You can't add rows to that sheet of Customer contracts." });
  });
});

// The import path's refusals, in its own words (Bike 1's import.ts and import-into.ts).
describe("the import path refuses", () => {
  const empty = { name: "empty.csv", body: Buffer.from("Client,ARR\n") };

  it("a file with no rows, a file that isn't CSV, and a reply that holds no import", async () => {
    expect(await lastReply(await send(undefined, empty))).toMatchObject({ status: "failed", text: "empty.csv has no rows to import." });
    expect(await lastReply(await send(undefined, { name: "contracts.pdf", body: Buffer.from("%PDF-1.4") }))).toMatchObject({
      status: "failed",
      text: "Bike reads CSV files for an import. Save the spreadsheet as CSV and attach it again.",
    });
    const chat = await send(undefined, empty);
    const first = (await sql.begin((tx) => readChat(tx, w, chat))).messages[0]!;
    await expect(sql.begin((tx) => importChecked(tx, w, chat, first.id))).rejects.toThrow("That import isn't in this chat.");
    await expect(sql.begin((tx) => addFoundChoices(tx, w, chat, first.id, "Owner"))).rejects.toThrow("That import isn't in this chat.");
  });

  it("choices for a column the file found none for", async () => {
    const chat = await send();
    const reply = await lastReply(chat);
    await expect(sql.begin((tx) => addFoundChoices(tx, w, chat, reply.id, "Owner"))).rejects.toThrow("Nothing is waiting to be added to Owner.");
  });

  // 5g: a file attached to a chat is read into the plan waiting there; with none, or with no rows, it says so.
  it("a file for a plan when no plan waits, and one with no rows", async () => {
    const attach = async (withPlan: boolean) => {
      const { chatId, replyId, uploadId } = await sql.begin(async (tx) => {
        const up = await saveFile(tx, w, empty);
        const { chatId, messageId } = await startChat(tx, w, "capability", { text: "Keep track of customer contracts." });
        if (withPlan) {
          const draft = { newId: "00000000-0000-4000-8000-0000000000c9", design: { capability: { ...contracts, name: "Supplier contracts" }, also_changes: [] }, rules: [], couldNot: [], summary: "", preview: "" } as unknown as PlanDraft;
          await savePlan(tx, w, chatId, messageId, draft, { name: "Supplier contracts", summary: "" });
        }
        await addMessage(tx, w, chatId, { from: "person", text: "", parts: [{ kind: "file", uploadId: up.id, name: up.name, detail: "CSV" }] });
        return { chatId, uploadId: up.id, replyId: await addMessage(tx, w, chatId, { from: "bike", text: "", status: "working" }) };
      });
      await runImport(sql, { company: COMPANY, person: ids.wade, chatId, replyId, uploadId });
      return lastReply(chatId);
    };
    expect(await attach(false)).toMatchObject({ status: "failed", text: "Describe what you want to manage first; then attach the file to import into it." });
    expect(await attach(true)).toMatchObject({ status: "failed", text: "empty.csv has no rows to import." });
  });
});
