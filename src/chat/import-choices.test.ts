import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useProvider } from "../ai/gateway.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { addMessage, readChat, startChat, type Part, type Who } from "../kernel/chats.ts";
import { installApp, setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { asPerson, listRows } from "../kernel/reads.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { saveFile } from "./files.ts";
import { addFoundChoices, importChecked, runImportInto } from "./import-into.ts";

// Imports that fix themselves (0.7, S3): a file into an app that exists uses a value its choice column doesn't have;
// the reply offers an admin "Add “Personal” to Type", a Customize change applied by the click. The file is checked
// again in a new reply, and every row then comes in. Bike 1's test sends through send.ts; here the chat, Bike's
// working reply and the job are made as send.ts makes them.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const COMPANY = "t-import-choices";
const S = q(schemaFor(COMPANY));
const ids = { wade: "00000000-0000-4000-8000-0000000000a1", maya: "00000000-0000-4000-8000-0000000000a2" };
const capId = "00000000-0000-4000-8000-0000000000c2";
const as = (n: keyof typeof ids): Who => ({ company: COMPANY, person: ids[n] });

const CSV = ["Name,Leave,Days", "Ana Ruiz,Vacation,3", "Mei Chen,Personal,1", "Tom Hale,Sick,2", "Lee Park,personal,1"].join("\n");
const mapping = {
  mapping: [
    { from: "Name", to: "Name", format: null, values: [] },
    { from: "Leave", to: "Type", format: null, values: [] },
    { from: "Days", to: "Days", format: null, values: [] },
  ],
  unmapped: [],
  problems: [],
};
const leaveLog: CapabilityFile = {
  name: "Leave log",
  icon: "calendar-days",
  sheets: [
    {
      id: "leave",
      name: "Leave",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "type", name: "Type", type: "choice", required: true, options: [{ id: "vacation", name: "Vacation" }, { id: "sick", name: "Sick" }] },
        { id: "days", name: "Days", type: "number" },
      ],
    },
  ],
  roles: [{ id: "all", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "all" }],
  rules: [],
  later: [],
};

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ids.wade, name: "Wade Wilson", email: "wade@fernwood.dev", admin: true },
    { id: ids.maya, name: "Maya Chen", email: "maya@fernwood.dev" },
  ]);
  await installApp(sql, COMPANY, { key: "leave_log", id: capId, file: leaveLog }, ids.wade);
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  useProvider({ call: async () => ({ model: "claude-haiku-5-5", text: JSON.stringify(mapping), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 }) });
});
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

const version = async () => (await sql.unsafe<{ version: number }[]>(`select version from ${S}.apps where id = $1`, [capId]))[0]!.version;
const fileNow = async () => (await sql.unsafe<{ file: CapabilityFile }[]>(`select v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where a.id = $1`, [capId]))[0]!.file;
const lastImport = async (chatId: string) => {
  const { messages } = await sql.begin((tx) => readChat(tx, as("wade"), chatId));
  const m = messages.at(-1)!;
  const part = m.parts.find((p) => p.kind === "import_rows");
  if (!part || part.kind !== "import_rows") throw new Error("no import");
  return { id: m.id, text: m.text, part };
};
// send.ts's addChoicesNow and importNow: the click as the person's message, then Bike's reply, in one transaction.
const now = (w: Who, chatId: string, label: string, fn: (tx: postgres.TransactionSql) => Promise<{ text: string; parts: Part[] }>) =>
  sql.begin(async (tx) => {
    await addMessage(tx, w, chatId, { from: "person", text: label });
    const done = await fn(tx);
    await addMessage(tx, w, chatId, { from: "bike", text: done.text, parts: done.parts });
  });
const addChoicesNow = (n: keyof typeof ids, chatId: string, messageId: string, column: string, label: string) => now(as(n), chatId, label, (tx) => addFoundChoices(tx, as(n), chatId, messageId, column));
const importNow = (chatId: string, messageId: string, label: string) => now(as("wade"), chatId, label, (tx) => importChecked(tx, as("wade"), chatId, messageId));

describe("a file that uses a choice the app doesn't have", () => {
  let chatId: string;
  let replyId: string;

  it("is checked, its two Personal rows left out, and the missing choice offered once, as the file writes it", async () => {
    const w = as("wade");
    const sent = await sql.begin(async (tx) => {
      const up = await saveFile(tx, w, { name: "leave.csv", body: Buffer.from(CSV) });
      const { chatId } = await startChat(tx, w, "capability", { text: "", parts: [{ kind: "file", uploadId: up.id, name: up.name, detail: "CSV" }] });
      return { chatId, uploadId: up.id, replyId: await addMessage(tx, w, chatId, { from: "bike", text: "", status: "working" }) };
    });
    await runImportInto(sql, { company: COMPANY, person: ids.wade, chatId: sent.chatId, replyId: sent.replyId, uploadId: sent.uploadId, capabilityId: capId });
    chatId = sent.chatId;
    const r = await lastImport(chatId);
    replyId = r.id;
    expect(r.part.draft.rows).toBe(2);
    expect(r.part.draft.checks.map((c) => c.row)).toEqual(["Mei Chen", "Lee Park"]);
    expect(r.part.draft.found).toEqual([{ column: "Type", values: ["Personal"] }]);
  });

  it("can't be fixed by someone who isn't an admin", async () => {
    await expect(addChoicesNow("maya", chatId, replyId, "Type", "Add “Personal” to Type")).rejects.toThrow();
    expect(await version()).toBe(1);
  });

  it("adds the choice as a new version of the app when the admin clicks, and checks the file again: every row comes in", async () => {
    await addChoicesNow("wade", chatId, replyId, "Type", "Add “Personal” to Type");
    expect(await version()).toBe(2);
    expect((await fileNow()).sheets[0]!.columns.find((c) => c.id === "type")!.options).toEqual([
      { id: "vacation", name: "Vacation" },
      { id: "sick", name: "Sick" },
      { id: "personal", name: "Personal" },
    ]);
    const r = await lastImport(chatId);
    expect(r.text).toBe("Type has “Personal” now (Leave log is at version 2).");
    expect(r.part.draft).toMatchObject({ rows: 4, checks: [], found: [] });
    const saved = (await eventsOf(sql, COMPANY, { event: ["customize.saved"] })).find((e) => e.app === capId);
    expect(saved!.details).toMatchObject({ changes: "A choice added to Type: “Personal”" });
    await expect(addChoicesNow("wade", chatId, replyId, "Type", "Add “Personal” to Type")).rejects.toThrow("Type already has “Personal”.");
    await importNow(chatId, r.id, "Import 4 rows");
    expect(await asPerson(sql, COMPANY, ids.wade, new Date(), (call) => listRows(call, capId, "leave"))).toHaveLength(4);
  });
});
