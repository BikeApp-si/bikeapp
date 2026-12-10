// Update from a note (plan §9l, H1), as a chat on Home: anyone sends their daily or weekly note, typed or as a file,
// with Update from a note; Bike reads it (src/ai/status-reader.ts) and answers with the preview (kernel/update-notes.ts):
// each change with a tick, what it couldn't place, and its questions. An answer in the chat reads the note again, with
// the answers. Apply writes the ticked changes as the person, in one change set, and Bike answers with an Undo.
import type postgres from "postgres";
import { AiError, TRY_AGAIN } from "../ai/gateway.ts";
import { readNote, type NoteInput } from "../ai/status-reader.ts";
import { readForBuild } from "../files/documents.ts";
import { addMessage, readChat, touchChat, updateMessage, type Part, type Who } from "../kernel/chats.ts";
import { KernelError } from "../kernel/company.ts";
import { asPerson } from "../kernel/reads.ts";
import { applyNote, MAX_NOTE_CHARS, previewNote, type CouldNot } from "../kernel/update-notes.ts";
import { todayOf } from "../kernel/waiting.ts";
import { openFile } from "./files.ts";
import { workFor, type ChatJob } from "./work.ts";

export const TOO_LONG = `Bike reads notes of up to ${MAX_NOTE_CHARS.toLocaleString("en-US")} characters. Send it in two parts.`;
type Updates = Extract<Part, { kind: "updates" }>;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const applyLabel = (n: number) => `Apply ${plural(n, "change", "changes")}`;

// The chat as the reader takes it: the note and each answer, Bike's questions between them, and the files' text, up to
// the limit. A file Bike can't read, or the part past the limit, is said in what it couldn't place.
async function noteOf(tx: postgres.TransactionSql, w: Who, chatId: string): Promise<{ input: Omit<NoteInput, "company" | "person">; problems: CouldNot[] }> {
  const { messages } = await readChat(tx, w, chatId);
  const conversation: NoteInput["conversation"] = [];
  const documents: NoteInput["documents"] = [];
  const problems: CouldNot[] = [];
  let left = MAX_NOTE_CHARS;
  for (const m of messages) {
    if (m.from === "bike") {
      const asked = m.parts.flatMap((p) => (p.kind === "updates" ? p.questions : []));
      if (asked.length) conversation.push({ from: "bike", text: asked.join("\n") });
      continue;
    }
    if (m.text.trim()) {
      conversation.push({ from: "person", text: m.text.trim() });
      left -= m.text.length;
    }
    for (const p of m.parts) {
      if (p.kind !== "file" || /\.(png|jpe?g)$/i.test(p.name)) continue;
      const f = await openFile(tx, w, p.uploadId);
      const read = await readForBuild(f.name, f.body).catch((e: Error) => {
        problems.push({ what: f.name, why: e.message });
        return null;
      });
      for (const d of read?.docs ?? []) {
        const text = d.kind === "text" ? d.text : d.table.map((r) => r.join(", ")).join("\n");
        if (left <= 0) {
          problems.push({ what: d.name, why: TOO_LONG });
          continue;
        }
        if (text.length > left) problems.push({ what: d.name, why: `Bike read only its first part. ${TOO_LONG}` });
        documents.push({ name: d.name, text: text.slice(0, Math.max(0, left)) });
        left -= text.length;
      }
    }
  }
  return { input: { conversation, documents }, problems };
}

// The "update-note" job: the note read, its changes previewed, the preview as Bike's reply.
export async function runUpdateNote(sql: postgres.Sql, job: ChatJob): Promise<void> {
  const k = workFor(sql, job);
  try {
    const { input, problems } = await k.tx((tx) => noteOf(tx, k.w, job.chatId));
    const read = await readNote(sql, { company: job.company, person: job.person, ...input }, k.ai, k.now());
    const today = await k.tx((tx) => todayOf(tx, job.company, k.now()));
    const preview = await previewNote(sql, { company: job.company, person: job.person, way: "note", today, now: k.now() }, read.ops);
    const part: Updates = {
      kind: "updates",
      lines: preview.lines.map(({ op: _, ...l }) => l),
      ops: preview.lines.map((l) => l.op),
      couldNot: [...read.couldNot, ...preview.couldNot, ...problems],
      questions: read.questions,
    };
    const text = part.lines.length ? "Here’s what your note changes:" : part.questions.length ? "" : "Your note doesn’t change anything in your apps.";
    const apps = await asPerson(sql, job.company, job.person, k.now(), async (call) => [...new Set(part.ops.map((o) => call.setup.apps.find((a) => a.id === o.app)?.key ?? o.app))]);
    await k.tx(async (tx) => {
      await updateMessage(tx, k.w, job.replyId, { text, parts: [part], status: "done" });
      await touchChat(tx, k.w, job.chatId, { apps });
    });
  } catch (e) {
    if (!(e instanceof AiError)) console.error(e);
    await k.say({ text: e instanceof AiError || e instanceof KernelError ? e.message : TRY_AGAIN, parts: [], status: "failed" });
  }
}

// Apply: the ticked changes of the chat's latest preview, written as the person in one change set. The click is their
// message; Bike answers with what it did and an Undo, or, when the kernel refused one, with why and nothing written.
export async function applyUpdates(sql: postgres.Sql, w: Who, chatId: string, messageId: string, keep: number[]): Promise<void> {
  const { part, ops } = await sql.begin(async (tx) => {
    const { messages } = await readChat(tx, w, chatId);
    const latest = messages.findLast((m) => m.from === "bike" && m.parts.some((p) => p.kind === "updates"));
    const part = latest?.parts.find((p): p is Updates => p.kind === "updates");
    if (!latest || latest.id !== messageId || !part) throw new KernelError("That preview has been replaced. Apply the latest one.");
    if (part.applied) throw new KernelError("Those changes have already been made.");
    return { part, ops: [...new Set(keep)].filter((i) => Number.isInteger(i) && i >= 0 && i < part.ops.length).sort((a, b) => a - b).map((i) => part.ops[i]!) };
  });
  const now = w.now ?? new Date();
  const today = await sql.begin((tx) => todayOf(tx, w.company, now));
  let said: { text: string; parts: Part[] };
  try {
    const done = await applyNote(sql, { company: w.company, person: w.person, way: "note", today, now }, ops);
    said = { text: `Done: ${plural(ops.length, "change", "changes")} made.`, parts: [{ kind: "link", label: "Undo", href: `/undo?set=${done.changeSet}`, outline: true }] };
  } catch (e) {
    if (!(e instanceof KernelError)) throw e;
    said = { text: `Nothing was changed. ${e.message}`, parts: [] };
  }
  await sql.begin(async (tx) => {
    await addMessage(tx, w, chatId, { from: "person", text: applyLabel(ops.length) });
    if (said.parts.length) await updateMessage(tx, w, messageId, { parts: [{ ...part, applied: true }] });
    await addMessage(tx, w, chatId, { from: "bike", ...said });
  });
}
