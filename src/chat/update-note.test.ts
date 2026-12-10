import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { strToU8 } from "fflate";
import type { CapabilityFile } from "../appfile/file.ts";
import { NEEDS_MODEL, NoModel, useProvider } from "../ai/gateway.ts";
import type { ProviderRequest } from "../ai/providers/types.ts";
import { connect } from "../db.ts";
import { listChats } from "../kernel/chat-list.ts";
import { readChat, type Part } from "../kernel/chats.ts";
import { installApp, setupCompany } from "../kernel/company.ts";
import { MAX_NOTE_CHARS } from "../kernel/update-notes.ts";
import { undo, write } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { saveFile } from "./files.ts";
import { send } from "./send.ts";
import { applyUpdates, runUpdateNote } from "./update-note.ts";

// H1 · Update from a note, as a chat (plan §9l): the note sent with Update from a note, Bike's preview with a tick on
// each change, its questions answered in the chat and the note read again, then Apply as the person in one change set,
// with an Undo. The model is a stand-in here; status-reader.test.ts replays the real one.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-update-note-chat";
const S = schemaFor(C);
const ID = { ada: "00000000-0000-4000-8000-0000000019a1", maya: "00000000-0000-4000-8000-0000000019a3" };
const NOW = new Date("2026-10-27T14:00:00Z");
const w = (n: keyof typeof ID) => ({ company: C, person: ID[n], now: NOW });

const deals: CapabilityFile = {
  name: "Deals",
  icon: "handshake",
  sheets: [
    {
      id: "deals",
      name: "Deals",
      kind: "list",
      titleColumn: "name",
      row: { one: "deal", many: "deals" },
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "owner", name: "Owner", type: "person", default: { kind: "creator" } },
        { id: "value", name: "Value", type: "money" },
        { id: "stage", name: "Stage", type: "step" },
      ],
      steps: [{ id: "lead", name: "Lead", start: true }, { id: "proposal", name: "Proposal" }, { id: "won", name: "Won", end: "final" }],
    },
  ],
  roles: [{ id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit", "move_steps"], scope: "own", scopeColumns: { deals: { column: "owner" } } }],
  rules: [],
  later: [],
};

const sent: ProviderRequest[] = [];
let answers: unknown[] = [];
const answering = () =>
  useProvider({
    call: async (req) => {
      sent.push(req);
      return { model: "claude-haiku-5-5", text: JSON.stringify(answers.shift()), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
const change = (c: Record<string, unknown>) => ({ kind: "change", row: null, sheet: null, values: [], step: null, ...c });

let kova: string;
let orbit: string;
const deal = async (id: string) => (await sql.unsafe(`select value::int as value, stage from ${S}."deals__deals" where __id = $1`, [id]))[0];
const updates = (parts: Part[]) => parts.find((p): p is Extract<Part, { kind: "updates" }> => p.kind === "updates");
// Home's Update from a note: the chat and its job, run here as the worker would.
async function sendNote(n: keyof typeof ID, text: string, chatId: string | null = null, files: { name: string; body: Uint8Array }[] = []) {
  const out = await sql.begin(async (tx) => {
    const ids = [];
    for (const f of files) ids.push((await saveFile(tx, w(n), f)).id);
    return send(tx, w(n), chatId, text, ids, undefined, undefined, { update: true });
  });
  await runUpdateNote(sql, { company: C, person: ID[n], chatId: out.chatId, replyId: out.replyId!, now: NOW.toISOString() });
  return out.chatId;
}
const messages = async (n: keyof typeof ID, chatId: string) => (await sql.begin((tx) => readChat(tx, w(n), chatId))).messages;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@chat.example", admin: true },
    { id: ID.maya, name: "Maya Chen", email: "maya@chat.example" },
  ]);
  await installApp(sql, C, { key: "deals", id: "deals", file: deals }, ID.ada, new Date("2026-10-20T14:00:00Z"));
  const ctx = { company: C, person: ID.maya, way: "screen" as const, today: "2026-10-27", now: NOW };
  kova = (await write(sql, ctx, [{ kind: "add", app: "deals", sheet: "deals", values: { name: "Kova Labs", value: 1_000_000 } }])).rows[0]!;
  orbit = (await write(sql, ctx, [{ kind: "add", app: "deals", sheet: "deals", values: { name: "Orbit Foods", value: 300_000 } }])).rows[0]!;
  answering();
});
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("an update from a note", () => {
  let chat: string;

  it("is a chat of its own, anyone's, answered with a preview: a tick for each change, what Bike couldn't place, its questions", async () => {
    answers = [
      {
        changes: [change({ kind: "move", row: "r1", step: "Proposal" }), change({ row: "r1", values: [{ column: "Value", value: "12000" }] })],
        couldNot: [{ what: "lunch with Orbit", why: "No column records meetings." }],
        questions: ["Which deal is the 4,000 for?"],
        flags: [],
      },
    ];
    chat = await sendNote("maya", "Kova Labs at proposal, 12k now. Lunch with Orbit. The other one is 4,000.", null, [{ name: "week.txt", body: strToU8("Orbit Foods: samples sent.") }]);
    const [note, reply] = await messages("maya", chat);
    expect(note!.parts).toEqual([expect.objectContaining({ kind: "file", name: "week.txt", detail: "Text" })]);
    expect(reply).toMatchObject({ from: "bike", status: "done", text: "Here’s what your note changes:" });
    expect(updates(reply!.parts)).toEqual({
      kind: "updates",
      lines: [
        { app: "Deals", title: "Kova Labs", text: "Stage: Lead → Proposal", owner: null },
        { app: "Deals", title: "Kova Labs", text: "Value: $10,000 → $12,000", owner: null },
      ],
      ops: [
        { kind: "move", app: "deals", sheet: "deals", row: kova, step: "proposal" },
        { kind: "change", app: "deals", sheet: "deals", row: kova, values: { value: 1_200_000 } },
      ],
      couldNot: [{ what: "lunch with Orbit", why: "No column records meetings." }],
      questions: ["Which deal is the 4,000 for?"],
    });
    expect(sent.at(-1)!.message).toBe('<note>\nKova Labs at proposal, 12k now. Lunch with Orbit. The other one is 4,000.\n</note>\n\n<document name="week.txt">\nOrbit Foods: samples sent.\n</document>');
    expect(await deal(kova)).toEqual({ value: 1_000_000, stage: "lead" });
    const [listed] = await sql.begin((tx) => listChats(tx, w("maya")));
    expect(listed).toMatchObject({ did: "Update from a note", apps: ["Deals"], href: `/home?chat=${chat}` });
  });

  it("an answer in the chat reads the note again, with Bike's questions and the answer", async () => {
    answers = [
      {
        changes: [change({ kind: "move", row: "r1", step: "Proposal" }), change({ row: "r1", values: [{ column: "Value", value: "12000" }] }), change({ row: "r2", values: [{ column: "Value", value: "4000" }] })],
        couldNot: [],
        questions: [],
        flags: [],
      },
    ];
    await sendNote("maya", "Orbit Foods", chat);
    expect(sent.at(-1)!.message).toBe(
      '<note>\nKova Labs at proposal, 12k now. Lunch with Orbit. The other one is 4,000.\n</note>\n\n<bike>\nWhich deal is the 4,000 for?\n</bike>\n\n<note>\nOrbit Foods\n</note>\n\n<document name="week.txt">\nOrbit Foods: samples sent.\n</document>',
    );
    const reply = (await messages("maya", chat)).at(-1)!;
    expect(updates(reply.parts)!.lines.map((l) => `${l.title}: ${l.text}`)).toEqual(["Kova Labs: Stage: Lead → Proposal", "Kova Labs: Value: $10,000 → $12,000", "Orbit Foods: Value: $3,000 → $4,000"]);
  });

  it("only the latest preview applies", async () => {
    const first = (await messages("maya", chat)).find((m) => m.from === "bike")!;
    await expect(applyUpdates(sql, w("maya"), chat, first.id, [0])).rejects.toThrow("That preview has been replaced.");
  });

  it("Apply writes the ticked changes as the person, in one change set, and Bike answers with an Undo", async () => {
    const latest = (await messages("maya", chat)).at(-1)!;
    // The value for Kova left unticked.
    await applyUpdates(sql, w("maya"), chat, latest.id, [0, 2]);
    expect(await deal(kova)).toEqual({ value: 1_000_000, stage: "proposal" });
    expect(await deal(orbit)).toEqual({ value: 400_000, stage: "lead" });
    const all = await messages("maya", chat);
    const [clicked, answer] = all.slice(-2);
    expect(clicked).toMatchObject({ from: "person", text: "Apply 2 changes" });
    expect(answer).toMatchObject({ from: "bike", text: "Done: 2 changes made." });
    const undoLink = answer!.parts[0] as Extract<Part, { kind: "link" }>;
    expect(undoLink).toMatchObject({ kind: "link", label: "Undo" });
    const set = undoLink.href.split("set=")[1]!;
    const [cs] = await sql.unsafe(`select who::text, way, (select count(*)::int from ${S}.changes c where c.change_set = cs.id) as changes from ${S}.change_sets cs where id = $1`, [set]);
    expect(cs).toEqual({ who: ID.maya, way: "note", changes: 2 });
    expect(updates(all.find((m) => m.id === latest.id)!.parts)!.applied).toBe(true);
    await expect(applyUpdates(sql, w("maya"), chat, latest.id, [1])).rejects.toThrow("already been made");

    await undo(sql, { company: C, person: ID.maya, way: "screen", today: "2026-10-27", now: NOW }, set);
    expect(await deal(kova)).toEqual({ value: 1_000_000, stage: "lead" });
    expect(await deal(orbit)).toEqual({ value: 300_000, stage: "lead" });
  });

  it("when the kernel refuses a change at Apply, nothing is written and the preview stays", async () => {
    answers = [{ changes: [change({ row: "r1", values: [{ column: "Value", value: "15000" }] })], couldNot: [], questions: [], flags: [] }];
    const c2 = await sendNote("maya", "Kova Labs is 15k.");
    const preview = (await messages("maya", c2)).at(-1)!;
    // Meanwhile the deal is handed to Ada, so it isn't Maya's to change any more.
    await sql.unsafe(`update ${S}."deals__deals" set owner = $1 where __id = $2`, [ID.ada, kova]);
    await applyUpdates(sql, w("maya"), c2, preview.id, [0]);
    const answer = (await messages("maya", c2)).at(-1)!;
    expect(answer.text).toMatch(/^Nothing was changed\. /);
    expect(updates((await messages("maya", c2)).find((m) => m.id === preview.id)!.parts)!.applied).toBeUndefined();
    expect(await deal(kova)).toEqual({ value: 1_000_000, stage: "lead" });
    await sql.unsafe(`update ${S}."deals__deals" set owner = $1 where __id = $2`, [ID.maya, kova]);
  });

  it("a note too long is refused before it is kept", async () => {
    await expect(sql.begin((tx) => send(tx, w("maya"), null, "x".repeat(MAX_NOTE_CHARS + 1), [], undefined, undefined, { update: true }))).rejects.toThrow("Bike reads notes of up to 20,000 characters.");
  });

  it("with no model, Bike says it needs one and nothing changes", async () => {
    useProvider({ call: async () => { throw new NoModel(); } });
    try {
      const c3 = await sendNote("maya", "Kova Labs is won.");
      expect((await messages("maya", c3)).at(-1)).toMatchObject({ from: "bike", text: NEEDS_MODEL, parts: [] });
      expect(await deal(kova)).toEqual({ value: 1_000_000, stage: "lead" });
    } finally {
      answering();
    }
  });
});
