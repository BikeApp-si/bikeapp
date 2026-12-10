// A person's message on Home, and what Bike does with it (Bike 1's server/chat/send.ts, the build path). The messages
// are written now, in the caller's transaction, with a job for the worker (the AI calls, Create), so the page shows it
// moving as it polls. Everyone may write to Bike (decided Dec 6); building, customizing and reports are admins' only.
import type postgres from "postgres";
import { readForBuild } from "../files/documents.ts";
import { fileDetail } from "../files/read.ts";
import { SheetError } from "../files/sheet-reader.ts";
import { enqueue } from "../jobs/queue.ts";
import { addMessage, plansIn, readChat, startChat, waitingPlan, type Part, type Who } from "../kernel/chats.ts";
import { KernelError } from "../kernel/company.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import type { CreateJob } from "./create.ts";
import type { DesignJob } from "./design.ts";
import { openFile } from "./files.ts";
import type { ImportJob } from "./import.ts";
import { addFoundChoices, importChecked, type ImportIntoJob } from "./import-into.ts";
import type { ChatJob } from "./work.ts";
import { MAX_NOTE_CHARS } from "../kernel/update-notes.ts";
import { TOO_LONG } from "./update-note.ts";

type Tx = postgres.TransactionSql;

async function isAdmin(tx: Tx, w: Who): Promise<boolean> {
  const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${q(schemaFor(w.company))}.people where id = $1`, [w.person]);
  return !!p?.admin;
}

// fileIds: files the person attached to this message (chat/files.ts). Each is opened here, which also checks they may.
// into: an app to import the attached CSV into (5i's Import a spreadsheet), for a new chat; intoSheet: which of its
// sheets, from the app's ⋯ menu (N2), when it isn't the first one the person can add to.
// update: a new chat that is an update from a note (H1, update-note.ts), for anyone.
export async function send(tx: Tx, w: Who, chatId: string | null, text: string, fileIds: string[], into?: string, intoSheet?: string, opts: { update?: boolean } = {}): Promise<{ chatId: string; replyId: string | null }> {
  if (!text.trim() && !fileIds.length) throw new KernelError("Type a message first.");
  const files = [];
  for (const id of fileIds.slice(0, 5)) {
    const f = await openFile(tx, w, id);
    files.push({ uploadId: id, name: f.name, body: f.body, detail: await fileDetail(f.name, f.body) });
  }
  const parts: Part[] = files.map((f) => ({ kind: "file", uploadId: f.uploadId, name: f.name, detail: f.detail }));
  const admin = await isAdmin(tx, w);
  const chat = chatId ?? (await startChat(tx, w, opts.update ? "update" : admin ? "capability" : "task", { text: text.trim(), parts })).chatId;
  if (chatId) await addMessage(tx, w, chat, { from: "person", text: text.trim(), parts });
  const kind = (await readChat(tx, w, chat)).chat.kind;
  if (kind === "update" && text.length > MAX_NOTE_CHARS) throw new KernelError(TOO_LONG);
  // A task chat (someone's own work): Bike doesn't answer one yet; the day runs by point and click.
  if (kind === "task") return { chatId: chat, replyId: null };
  const replyId = await addMessage(tx, w, chat, { from: "bike", text: "", status: "working" });
  const job: ChatJob = { company: w.company, person: w.person, chatId: chat, replyId, ...(w.now ? { now: w.now.toISOString() } : {}) };
  const queue = (jobKind: string, payload: object) => enqueue(tx, w.company, w.person, jobKind, payload, { message: replyId, ...(w.now ? { at: w.now } : {}) });

  // ── An update from a note, or an answer to Bike's questions about it: the note read (again) (H1). ──
  if (kind === "update") {
    await queue("update-note", job);
    return { chatId: chat, replyId };
  }
  // ── A reply in a report chat changes the report (11e): the report part's "report" job (src/chat/report.ts). ──
  if (kind === "report") {
    await queue("report", { chatId: chat, replyId, text: text.trim(), again: null });
    return { chatId: chat, replyId };
  }
  // A reply in a build chat plans the build again (4b), with any files it brings, until Build all.
  if (kind === "build") {
    const last = (await plansIn(tx, w, chat)).at(-1);
    if (last && (last.status === "created" || (last.draft as { build?: unknown }).build)) throw new KernelError("This plan is being built, so it can’t change now.");
    await queue("build-read", { ...job, text: text.trim() });
    return { chatId: chat, replyId };
  }
  const csv = files.find((f) => /\.csv$/i.test(f.name));
  if (csv && into && !chatId) {
    await queue("import-into", { ...job, uploadId: csv.uploadId, capabilityId: into, ...(intoSheet ? { sheetId: intoSheet } : {}) } satisfies ImportIntoJob);
    return { chatId: chat, replyId };
  }
  if (csv && (await waitingPlan(tx, w, chat))) {
    await queue("import", { ...job, uploadId: csv.uploadId } satisfies ImportJob);
    return { chatId: chat, replyId };
  }

  // Documents are read now (they are the person's own files) and go to the designer as data: the text of Word and
  // PDF files, and each table's name, header and row count, so it can tell a build (§5).
  const documents: DesignJob["documents"] = [];
  const tables: NonNullable<DesignJob["tables"]> = [];
  for (const f of files.filter((x) => !/\.(png|jpe?g)$/i.test(x.name))) {
    const read = await readForBuild(f.name, f.body).catch((e: unknown) => {
      throw e instanceof SheetError ? new KernelError(e.message) : e;
    });
    for (const d of read.docs) {
      if (d.kind === "text") documents.push({ name: d.name, pages: d.pages, text: d.text });
      else tables.push({ file: d.name, from: d.from, rows: Math.max(0, d.table.length - 1), header: d.table[0] ?? [] });
    }
  }
  await queue("design", { ...job, text: text.trim(), documents, tables } satisfies DesignJob);
  return { chatId: chat, replyId };
}

// Create from a plan (5h, 5j), or Go ahead without it (5l): the person's click is their message.
export async function create(tx: Tx, w: Who, chatId: string, planId: string, label: string, opts: { withImport: boolean; withoutRestructure: boolean }): Promise<void> {
  await addMessage(tx, w, chatId, { from: "person", text: label });
  const replyId = await addMessage(tx, w, chatId, { from: "bike", text: "", parts: [{ kind: "status", head: "Part", rows: [] }], status: "working" });
  const job: CreateJob = { company: w.company, person: w.person, chatId, replyId, planId, ...opts, ...(w.now ? { now: w.now.toISOString() } : {}) };
  await enqueue(tx, w.company, w.person, "create", job, { message: replyId, ...(w.now ? { at: w.now } : {}) });
}

// "Import N rows" (5i's Import a spreadsheet): done now, in this transaction; the click is the person's message.
export async function importNow(tx: Tx, w: Who, chatId: string, messageId: string, label: string) {
  await addMessage(tx, w, chatId, { from: "person", text: label });
  const done = await importChecked(tx, w, chatId, messageId);
  await addMessage(tx, w, chatId, { from: "bike", text: done.text, parts: done.parts });
}

// S3's "Add “Personal” to Leave type": done now, in this transaction, with the click as the admin's message.
export async function addChoicesNow(tx: Tx, w: Who, chatId: string, messageId: string, column: string, label: string) {
  await addMessage(tx, w, chatId, { from: "person", text: label });
  const done = await addFoundChoices(tx, w, chatId, messageId, column);
  await addMessage(tx, w, chatId, { from: "bike", text: done.text, parts: done.parts });
}
