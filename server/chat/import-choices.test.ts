import { runQueued } from "@/server/jobs/run";
import "@/server/jobs/runners";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { auditEntries, people } from "@/db/schema";
import { seedWorkspace } from "@/seed";
import { FERNWOOD_ADMIN, FERNWOOD_PEOPLE, FERNWOOD_TIMES } from "@/seed/fernwood";
import { useProvider } from "@/server/ai/gateway";
import { createCapability, getFile } from "@/server/kernel/capabilities";
import { readChat } from "@/server/kernel/chats";
import type { KernelCtx } from "@/server/kernel/context";
import { listRows } from "@/server/kernel/rows";
import { saveUpload } from "@/server/kernel/uploads";
import { withWorkspace, type Tx } from "@/server/kernel/tx";
import { addChoicesNow, importNow, send } from "./send";

// Imports that fix themselves (0.7, S3): a file into an app that exists uses a value its choice column doesn't have;
// the reply offers an admin "Add “Personal” to Type", a Customize change applied by the click. The file is checked
// again in a new reply, and every row then comes in.

let ws: string;
let capId: string;
const ids = new Map<string, string>();
const person = (n: string) => ({ id: ids.get(n)!, email: `${n}@fernwood.dev` });
const as = <T>(n: string, fn: (tx: Tx, c: KernelCtx) => Promise<T>) => withWorkspace({ workspaceId: ws, personId: ids.get(n) }, (tx) => fn(tx, { workspaceId: ws, actor: person(n) }));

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

beforeAll(async () => {
  ws = (await seedWorkspace({ subdomain: `ic${Date.now().toString(36)}`, name: "Fernwood Labs", timeZone: "America/Chicago" }, FERNWOOD_ADMIN, FERNWOOD_PEOPLE, FERNWOOD_TIMES)).workspaceId;
  await withWorkspace({ workspaceId: ws }, async (tx) => {
    for (const p of await tx.select({ id: people.id, email: people.email }).from(people)) ids.set(p.email.split("@")[0]!, p.id);
  });
  capId = (
    await as("wade", (tx, c) =>
      createCapability(
        tx,
        c,
        {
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
        },
        { source: "build" },
      ),
    )
  ).id;
  useProvider({ call: async () => ({ model: "claude-haiku-5-5", text: JSON.stringify(mapping), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 }) });
});
afterAll(() => useProvider(null));

const lastImport = async (chatId: string) => {
  const { messages } = await as("wade", (tx, c) => readChat(tx, c, chatId));
  const m = messages.at(-1)!;
  const part = m.parts.find((p) => p.kind === "import_rows");
  if (!part || part.kind !== "import_rows") throw new Error("no import");
  return { id: m.id, text: m.text, part };
};

describe("a file that uses a choice the app doesn't have", () => {
  let chatId: string;
  let replyId: string;

  it("is checked, its two Personal rows left out, and the missing choice offered once, as the file writes it", async () => {
    const up = await as("wade", (tx, c) => saveUpload(tx, c, { name: "leave.csv", body: Buffer.from(CSV) }));
    const out = await as("wade", (tx, c) => send(tx, c, null, "", [up.id], capId));
    await runQueued(ws);
    chatId = out.chatId;
    const r = await lastImport(chatId);
    replyId = r.id;
    expect(r.part.draft.rows).toBe(2);
    expect(r.part.draft.checks.map((c) => c.row)).toEqual(["Mei Chen", "Lee Park"]);
    expect(r.part.draft.found).toEqual([{ column: "Type", values: ["Personal"] }]);
  });

  it("can't be fixed by someone who isn't an admin", async () => {
    await expect(as("maya", (tx, c) => addChoicesNow(tx, c, chatId, replyId, "Type", "Add “Personal” to Type"))).rejects.toThrow();
    expect((await as("wade", (tx) => getFile(tx, capId)))!.version).toBe(1);
  });

  it("adds the choice as a new version of the app when the admin clicks, and checks the file again: every row comes in", async () => {
    await as("wade", (tx, c) => addChoicesNow(tx, c, chatId, replyId, "Type", "Add “Personal” to Type"));
    const file = (await as("wade", (tx) => getFile(tx, capId)))!;
    expect(file.version).toBe(2);
    expect(file.file.sheets[0]!.columns.find((c) => c.id === "type")!.options).toEqual([
      { id: "vacation", name: "Vacation" },
      { id: "sick", name: "Sick" },
      { id: "personal", name: "Personal" },
    ]);
    const r = await lastImport(chatId);
    expect(r.text).toBe("Type has “Personal” now (Leave log is at version 2).");
    expect(r.part.draft).toMatchObject({ rows: 4, checks: [], found: [] });
    const [saved] = await as("wade", (tx) => tx.select().from(auditEntries).where(and(eq(auditEntries.event, "customize.saved"), eq(auditEntries.capabilityId, capId))));
    expect(saved!.details).toMatchObject({ changes: "A choice added to Type: “Personal”" });
    await expect(as("wade", (tx, c) => addChoicesNow(tx, c, chatId, replyId, "Type", "Add “Personal” to Type"))).rejects.toThrow("Type already has “Personal”.");
    await as("wade", (tx, c) => importNow(tx, c, chatId, r.id, "Import 4 rows"));
    expect(await as("wade", (tx, c) => listRows(tx, c, capId, "leave"))).toHaveLength(4);
  });
});
