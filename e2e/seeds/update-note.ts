// H1 · Update from a note (plan §9l): a small company with a Deals app, Maya's two deals, and a note each from Maya and
// from Ada (an admin, writing for the team) that Bike has already read: their previews are made by the kernel from the
// changes the reader would plan, as the update-note job makes them. The flows can't replay the reading itself, whose
// request names today (§9l question 8); status-reader.test.ts does, on a fixed day.
import type postgres from "postgres";
import type { CapabilityFile } from "../../src/appfile/file.ts";
import { addMessage, startChat, type Part } from "../../src/kernel/chats.ts";
import { installApp, setupCompany } from "../../src/kernel/company.ts";
import { previewNote, type NoteOp } from "../../src/kernel/update-notes.ts";
import { todayOf } from "../../src/kernel/waiting.ts";
import { write } from "../../src/kernel/write.ts";
import { setupFinished, type Seed } from "../seed.ts";

export const ADA = "ada@notes-h1.dev";
export const MAYA = "maya@notes-h1.dev";
export const MAYA_NOTE = "Kova Labs is at Proposal now, and they want 12,000. Orbit Foods: good call. The other one is 4,000.";
export const ADA_NOTE = "Team update. Maya: Orbit Foods moved to Proposal.";

const deals = (admin: string): CapabilityFile => ({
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
  roles: [
    { id: "sales", name: "Sales", members: { kind: "everyone" }, can: ["see", "add", "edit", "move_steps"], scope: "own", scopeColumns: { deals: { column: "owner" } } },
    { id: "office", name: "Office", members: { kind: "people", people: [admin] }, can: ["see", "add", "edit", "move_steps"], scope: "all" },
  ],
  rules: [],
  later: [],
});

const notesH1: Seed = async (sql: postgres.Sql, address: string) => {
  const ada = crypto.randomUUID();
  const maya = crypto.randomUUID();
  await setupCompany(sql, address, [
    { id: ada, name: "Ada Admin", email: ADA, admin: true },
    { id: maya, name: "Maya Chen", email: MAYA },
  ]);
  await setupFinished(sql, address);
  await installApp(sql, address, { key: "deals", id: "deals", file: deals(ada) }, ada);
  const now = new Date();
  const today = await sql.begin((tx) => todayOf(tx, address, now));
  const ctx = (person: string) => ({ company: address, person, way: "screen" as const, today, now });
  const add = async (name: string, value: number) => (await write(sql, ctx(maya), [{ kind: "add", app: "deals", sheet: "deals", values: { name, value } }])).rows[0]!;
  const kova = await add("Kova Labs", 1_000_000);
  const orbit = await add("Orbit Foods", 300_000);

  // A note, and Bike's reply to it as the update-note job writes it.
  const note = async (person: string, text: string, ops: NoteOp[], more: { couldNot: { what: string; why: string }[]; questions: string[] }) => {
    const w = { company: address, person, now };
    const { chatId } = await sql.begin((tx) => startChat(tx, w, "update", { text }));
    const preview = await previewNote(sql, { ...ctx(person), way: "note" }, ops);
    const part: Part = { kind: "updates", lines: preview.lines.map(({ op: _, ...l }) => l), ops: preview.lines.map((l) => l.op), couldNot: [...more.couldNot, ...preview.couldNot], questions: more.questions };
    await sql.begin((tx) => addMessage(tx, w, chatId, { from: "bike", text: "Here’s what your note changes:", parts: [part] }));
  };
  await note(
    maya,
    MAYA_NOTE,
    [
      { kind: "move", app: "deals", sheet: "deals", row: kova, step: "proposal" },
      { kind: "change", app: "deals", sheet: "deals", row: kova, values: { value: 1_200_000 } },
    ],
    { couldNot: [{ what: "good call", why: "No column records calls." }], questions: ["Which deal is the 4,000 for?"] },
  );
  await note(ada, ADA_NOTE, [{ kind: "move", app: "deals", sheet: "deals", row: orbit, step: "proposal" }], { couldNot: [], questions: [] });
};

export default { "notes-h1": notesH1 } satisfies Record<string, Seed>;
