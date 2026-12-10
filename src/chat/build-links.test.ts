// Links from an export's ids, through the kernel (Dec 10): a build's rows came in unlinked; afterwards each
// deal gets its company, each person their company and each activity its deal, from the files' ids, in one change set
// with no rules started. A value no row has is listed; a link already there is kept.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { salesPipelineFile } from "../../test/customize-n.ts";
import { connect } from "../db.ts";
import { building } from "../tenancy.ts";
import { installApp, setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { importIn } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { linkBuilt, runLinks, type LinkJob } from "./build-links.ts";
import { saveFile } from "./files.ts";
import { addMessage, markCreated, readChat, savePlan, startChat } from "../kernel/chats.ts";
import { agentForKey, makeAgent } from "../kernel/agents.ts";
import { setApprovesInChat } from "../kernel/settings.ts";
import { register, runQueued } from "../jobs/run.ts";
import { handle } from "../mcp/protocol.ts";
import { workFor } from "./work.ts";

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-build-links";
const S = q(schemaFor(C));
const WADE = "00000000-0000-4000-8000-0000000007a1";
const APP = randomUUID();
const now = new Date("2026-12-10T12:00:00Z");
const ctx = { company: C, person: WADE, way: "screen" as const, today: "2026-12-10", now };

const tables = [
  { file: "companies.csv", table: [["id", "name"], ["A-1", "Hical"], ["A-2", "Akzam"]] },
  { file: "contacts.csv", table: [["id", "name", "account_id"], ["C-1", "Mayank Bedi", "A-1"], ["C-2", "Asha Rao", "A-2"], ["C-3", "Ravi K", "A-1"], ["C-4", "Neha S", "A-2"], ["C-5", "Joe P", "A-9"]] },
  { file: "deals.csv", table: [["deal_id", "name", "account_id"], ["D-1", "Hical pilot", "A-1"], ["D-2", "Akzam rollout", "A-2"]] },
  { file: "activities.csv", table: [["deal_id", "subject"], ["D-1", "Intro call"], ["D-2", "Sent deck"], ["D-2", "Sent deck"]] },
];

const rowsOf = (sheet: string) => sql.unsafe<Record<string, unknown>[]>(`select * from ${S}.${q(`sales__${sheet}`)} order by __seq`);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [{ id: WADE, name: "Wade Wilson", email: "wade@fernwood.dev", admin: true }]);
  await installApp(sql, C, { key: "sales", id: APP, file: salesPipelineFile("Sales pipeline", [WADE]) }, WADE);
  // The rows as a build brings them: from the files, with no links, as history.
  await building(sql).begin(async (tx) => {
    await importIn(tx, ctx, APP, "companies", [{ values: { name: "Hical" } }, { values: { name: "Akzam" } }], { history: true });
    await importIn(tx, ctx, APP, "people", ["Mayank Bedi", "Asha Rao", "Ravi K", "Neha S", "Joe P"].map((name, i) => ({ values: { name, crm_id: `C-${i + 1}` } })), { history: true });
    await importIn(tx, ctx, APP, "deals", [{ values: { name: "Hical pilot" } }, { values: { name: "Akzam rollout" } }], { history: true });
    await importIn(tx, ctx, APP, "activities", ["Intro call", "Sent deck", "Sent deck"].map((subject) => ({ values: { subject }, missing: ["deal"] })), { history: true });
  });
}, 30_000);
afterAll(() => sql.end());

describe("linking a build's rows from the files' ids", () => {
  it("links each deal, person and activity, in one change set, and says what it did", async () => {
    const chatId = randomUUID();
    const k = workFor(sql, { company: C, person: WADE, chatId, replyId: randomUUID(), now: now.toISOString() });
    const out = await linkBuilt(k, [{ app: APP }], tables, chatId);
    const [co, pe, de, ac] = [await rowsOf("companies"), await rowsOf("people"), await rowsOf("deals"), await rowsOf("activities")];
    const id = (rs: Record<string, unknown>[], i: number) => rs[i]!.__id;
    expect(de.map((r) => r.company)).toEqual([id(co, 0), id(co, 1)]);
    expect(pe.map((r) => r.company)).toEqual([id(co, 0), id(co, 1), id(co, 0), id(co, 1), null]);
    expect(ac.map((r) => r.deal)).toEqual([id(de, 0), id(de, 1), id(de, 1)]);
    expect(out).toEqual([
      { item: "4 people", why: "Linked to their company by account_id in contacts.csv." },
      { item: "1 person", why: "account_id “A-9” isn't in Companies. Left without a company." },
      { item: "2 deals", why: "Linked to their company by account_id in deals.csv." },
      { item: "3 activities", why: "Linked to their deal by deal_id in activities.csv." },
    ]);
    const [e] = await eventsOf(sql, C, { event: ["import.linked"] });
    expect(e!.details).toMatchObject({ rows: 9 });
    const sets = await sql.unsafe(`select count(distinct change_set)::int n from ${S}.changes where change_set = $1`, [(e!.details as { changeSet: string }).changeSet]);
    expect(sets[0]!.n).toBe(1);
  });

  it("run again, changes nothing: every link is there", async () => {
    const k = workFor(sql, { company: C, person: WADE, chatId: randomUUID(), replyId: randomUUID(), now: now.toISOString() });
    const out = await linkBuilt(k, [{ app: APP }], tables, randomUUID());
    expect(out).toEqual([{ item: "1 person", why: "account_id “A-9” isn't in Companies. Left without a company." }]);
  });
});

describe("Link the rows, for a build made before links came in, said yes to in the admin's own AI", () => {
  it("approve on the done build's chat links its rows and says so in the chat", async () => {
    // The rows as a build made before links left them: unlinked.
    await sql.unsafe(`update ${S}.${q("sales__deals")} set company = null`);
    const w = { company: C, person: WADE, now };
    const chatId = await building(sql).begin(async (tx) => {
      const files = [];
      for (const t of tables) files.push({ uploadId: (await saveFile(tx, w, { name: t.file, body: new TextEncoder().encode(t.table.map((l) => l.join(",")).join("\n")) })).id, name: t.file });
      const { chatId } = await startChat(tx, w, "build", { text: "Our company" });
      const m = await addMessage(tx, w, chatId, { from: "bike", text: "Done.", status: "done" });
      const plan = await savePlan(tx, w, chatId, m, { kind: "build", files, plan: { capabilities: [] }, flags: [], build: { built: [{ app: APP }] } }, { name: "Build", summary: "" });
      await markCreated(tx, w, plan.id, APP, null);
      return chatId;
    });
    register<LinkJob>("build-link", (p) => runLinks(sql, p));
    await setApprovesInChat(sql, C, WADE, true);
    const { key } = await makeAgent(sql, C, WADE, { name: "Claude Code" });
    const session = { sql, company: C, agent: (await agentForKey(sql, C, key))! };
    const res = (await handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "approve", arguments: { chat_id: chatId } } }, session))!.result as { content: { text: string }[] };
    expect(res.content[0]!.text).toContain('Done: "Link the rows" said');
    await runQueued(sql, C);
    const co = await rowsOf("companies");
    expect((await rowsOf("deals")).map((r) => r.company)).toEqual([co[0]!.__id, co[1]!.__id]);
    const last = (await building(sql).begin((tx) => readChat(tx, w, chatId))).messages.at(-1)!;
    expect(last.status).toBe("done");
    expect(last.text).toContain("- 2 deals: Linked to their company by account_id in deals.csv.");
  });
});
