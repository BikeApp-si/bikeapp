// Chats with Bike (F9), from Bike 1's server/kernel/chats.ts: their messages and the plans in them. A chat is its
// author's alone. In Freewheel everyone may chat (decided Dec 6, E1 question 1): anyone asks Bike to do their work
// (a task chat, done through the kernel with their own access); admins also build, customize and ask for reports.
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { KernelError } from "./company.ts";
import { logEvent } from "./events.ts";
import type { CheckedFile } from "./plans/import-check.ts";
import type { CouldNot, NoteLine } from "./update-notes.ts";

type Db = postgres.TransactionSql | postgres.Sql;
export type Who = { company: string; person: string; now?: Date };

// What a message holds besides its text: text and simple tables, with buttons for choices; a Step / Status list
// shows work in progress. Drawn by the page kit; the kinds that need the AI paths come with F11 and F16.
export type Part =
  | { kind: "status"; head: "Step" | "Part" | "Capability"; rows: { label: string; state: "done" | "doing" | "next" | "failed" | "waiting"; count?: string }[]; note?: string }
  | { kind: "table"; head?: string; columns: string[]; rows: string[][] }
  | { kind: "plan"; planId: string }
  | { kind: "change"; planId: string }
  | { kind: "file"; uploadId: string; name: string; detail: string }
  | { kind: "note"; tone: "warning"; title: string; text: string }
  | { kind: "buttons"; buttons: { action: string; label: string; primary?: boolean }[] }
  | { kind: "link"; label: string; href: string; outline?: boolean }
  | { kind: "text"; text: string; muted?: boolean }
  | { kind: "heading"; text: string }
  | { kind: "report"; reportId: string; brief?: boolean }
  | { kind: "collapsed"; text: string }
  // F16 · company rules: a Company rules preview, drawn from its plan's draft.
  | { kind: "company"; planId: string }
  // F16 · Customize: a guide answer (C2), which explains and changes nothing; section is the heading of the text it's
  // about, refusal that it answers a change Bike couldn't make. And advice (C3): what to add first, later, and on top.
  | { kind: "guide"; section: string | null; refusal?: boolean }
  | { kind: "advice"; groups: { title: string; items: { title: string; why: string; fields: string[]; place: "here" | "capability" | "view" | "report" | "not_yet" }[] }[]; start: string }
  // F16 · the import path (src/chat/import.ts, import-into.ts): a file waiting with a plan (5g); a file checked against
  // an app that exists, with its Import button (5i, S3); and the reply that says its rows came in.
  | { kind: "import"; planId: string }
  | { kind: "import_rows"; capabilityId: string; sheetId?: string; capability: string; rows: { one: string; many: string }; draft: CheckedFile }
  | { kind: "imported"; messageId: string }
  // H1 · Update from a note: what the note changes, each with a tick (lines[i] is ops[i]), what Bike couldn't place
  // and its questions; applied once the person clicks Apply.
  | { kind: "updates"; lines: Omit<NoteLine, "op">[]; ops: NoteLine["op"][]; couldNot: CouldNot[]; questions: string[]; applied?: boolean };

// A build saves its status under the code's word, "Capability"; people read "App".
export const statusHead = (head: string): string => (head === "Capability" ? "App" : head);

export type Message = { id: string; from: "person" | "bike"; text: string; parts: Part[]; status: "working" | "done" | "failed"; at: Date };

// task: someone's own work, done with their access (anyone); update: an update from a note (anyone, H1); the rest are
// admins' (a new chat starts as capability).
export type ChatKind = "task" | "update" | "capability" | "customize" | "report" | "build" | "company";
const ADMIN_KINDS = new Set<ChatKind>(["capability", "customize", "report", "build", "company"]);

export type Chat = { id: string; author: string; kind: ChatKind; title: string | null; apps: string[]; createdAt: Date; updatedAt: Date };

const S = (w: Who) => q(schemaFor(w.company));
const at = (w: Who) => (w.now ?? new Date()).toISOString();

async function isAdmin(tx: Db, w: Who) {
  const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${S(w)}.people where id = $1`, [w.person]);
  return !!p?.admin;
}

async function mine(tx: Db, w: Who, chatId: string): Promise<Chat> {
  const [c] = /^[0-9a-f-]{36}$/i.test(chatId)
    ? await tx.unsafe<Chat[]>(`select id, author, kind, title, apps, created_at as "createdAt", updated_at as "updatedAt" from ${S(w)}.chats where id = $1 and author = $2`, [chatId, w.person])
    : [];
  if (!c) throw new KernelError("That chat doesn't exist.");
  return c;
}

// A new chat, started by its first message. Building, customizing and reports are for admins.
export async function startChat(tx: Db, w: Who, kind: ChatKind, first: { text: string; parts?: Part[] }) {
  if (ADMIN_KINDS.has(kind) && !(await isAdmin(tx, w))) throw new KernelError("Only admins can do that.");
  if (!first.text.trim() && !first.parts?.length) throw new KernelError("Type a message first.");
  const [chat] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.chats (author, kind, created_at, updated_at) values ($1, $2, $3, $3) returning id`, [w.person, kind, at(w)]);
  const messageId = await addMessage(tx, w, chat!.id, { from: "person", text: first.text, parts: first.parts ?? [] });
  return { chatId: chat!.id, messageId };
}

export async function addMessage(tx: Db, w: Who, chatId: string, m: { from: "person" | "bike"; text: string; parts?: Part[]; status?: Message["status"] }) {
  await mine(tx, w, chatId);
  if (m.from === "person" && !m.text.trim() && !m.parts?.length) throw new KernelError("Type a message first.");
  const [row] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.messages (chat, from_, text, parts, status, at) values ($1, $2, $3, $4, $5, $6) returning id`, [
    chatId, m.from, m.text, tx.json((m.parts ?? []) as never), m.status ?? "done", at(w),
  ]);
  await tx.unsafe(`update ${S(w)}.chats set updated_at = $2 where id = $1`, [chatId, at(w)]);
  return row!.id;
}

// A Bike message is written as it is worked on: its Step / Status list moves, then its reply replaces it.
export async function updateMessage(tx: Db, w: Who, messageId: string, m: { text?: string; parts?: Part[]; status?: Message["status"] }) {
  const [msg] = /^[0-9a-f-]{36}$/i.test(messageId) ? await tx.unsafe<{ chat: string; from_: string }[]>(`select chat, from_ from ${S(w)}.messages where id = $1`, [messageId]) : [];
  if (!msg) throw new KernelError("That message doesn't exist.");
  await mine(tx, w, msg.chat);
  if (msg.from_ !== "bike") throw new KernelError("Only Bike's messages change after they are sent.");
  await tx.unsafe(`update ${S(w)}.messages set text = coalesce($2, text), parts = coalesce($3, parts), status = coalesce($4, status) where id = $1`, [
    messageId, m.text ?? null, m.parts ? tx.json(m.parts as never) : null, m.status ?? null,
  ]);
}

// The chat and its messages, oldest first.
export async function readChat(tx: Db, w: Who, chatId: string): Promise<{ chat: Chat; messages: Message[] }> {
  const chat = await mine(tx, w, chatId);
  const list = await tx.unsafe<(Message & { from_: Message["from"] })[]>(`select id, from_, text, parts, status, at from ${S(w)}.messages where chat = $1 order by seq`, [chatId]);
  return { chat, messages: list.map((m) => ({ id: m.id, from: m.from_, text: m.text, parts: m.parts, status: m.status, at: m.at })) };
}

// The apps a chat touched and its title, once known.
export async function touchChat(tx: Db, w: Who, chatId: string, set: { title?: string; apps?: string[] }) {
  const chat = await mine(tx, w, chatId);
  const apps = set.apps ? [...new Set([...chat.apps, ...set.apps])] : null;
  if (set.title && !chat.title) await tx.unsafe(`update ${S(w)}.chats set title = $2 where id = $1`, [chatId, set.title.slice(0, 80)]);
  if (apps && apps.length !== chat.apps.length) await tx.unsafe(`update ${S(w)}.chats set apps = $2 where id = $1`, [chatId, apps]);
}

// A Customize chat is named again by each change set it applies (12b); other chats keep their first title.
export async function renameChat(tx: Db, w: Who, chatId: string, title: string) {
  const chat = await mine(tx, w, chatId);
  if (chat.kind !== "customize") throw new KernelError("Only a Customize chat is named again.");
  await tx.unsafe(`update ${S(w)}.chats set title = $2 where id = $1`, [chatId, title.slice(0, 80)]);
}

// A new admin chat that asks about data becomes a report chat; one that needs several apps, a build; one that asks
// Bike to do someone's work, a task.
export async function turnInto(tx: Db, w: Who, chatId: string, kind: "report" | "build" | "task") {
  const chat = await mine(tx, w, chatId);
  if (chat.kind !== "capability") throw new KernelError(`Only a new chat can become a ${kind}.`);
  await tx.unsafe(`update ${S(w)}.chats set kind = $2 where id = $1`, [chatId, kind]);
}

// --- plans ------------------------------------------------------------------------------------------------

export type StoredPlan = { id: string; version: number; draft: unknown; status: "waiting" | "replaced" | "created"; app: string | null; messageId: string | null };
const PLAN = `id, version, draft, status, app, message as "messageId"`;

// A checked plan in the chat. A new version replaces the waiting one; its event says which.
export async function savePlan(tx: postgres.TransactionSql, w: Who, chatId: string, messageId: string, draft: unknown, words: { name: string; summary: string }): Promise<StoredPlan> {
  await mine(tx, w, chatId);
  const [last] = await tx.unsafe<StoredPlan[]>(`select ${PLAN} from ${S(w)}.plans where chat = $1 order by version desc limit 1`, [chatId]);
  if (last?.status === "created") throw new KernelError(`${words.name} has already been created.`);
  const version = (last?.version ?? 0) + 1;
  if (last) await tx.unsafe(`update ${S(w)}.plans set status = 'replaced' where id = $1`, [last.id]);
  const [row] = await tx.unsafe<StoredPlan[]>(`insert into ${S(w)}.plans (chat, message, version, draft, created_at) values ($1, $2, $3, $4, $5) returning ${PLAN}`, [
    chatId, messageId, version, tx.json(draft as never), at(w),
  ]);
  await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, event: version === 1 ? "plan.drafted" : "plan.tweaked", details: { plan: words.name, version, summary: words.summary }, chat: chatId });
  return row!;
}

export async function getPlan(tx: Db, w: Who, planId: string): Promise<StoredPlan & { chatId: string }> {
  const [p] = /^[0-9a-f-]{36}$/i.test(planId) ? await tx.unsafe<(StoredPlan & { chatId: string })[]>(`select ${PLAN}, chat as "chatId" from ${S(w)}.plans where id = $1`, [planId]) : [];
  if (!p) throw new KernelError("That plan doesn't exist.");
  await mine(tx, w, p.chatId);
  return p;
}

export async function plansIn(tx: Db, w: Who, chatId: string): Promise<StoredPlan[]> {
  await mine(tx, w, chatId);
  return [...(await tx.unsafe<StoredPlan[]>(`select ${PLAN} from ${S(w)}.plans where chat = $1 order by version`, [chatId]))];
}

export async function waitingPlan(tx: Db, w: Who, chatId: string): Promise<StoredPlan | null> {
  return (await plansIn(tx, w, chatId)).findLast((p) => p.status === "waiting") ?? null;
}

// Marks a plan created, once its change is applied.
export async function markCreated(tx: Db, w: Who, planId: string, app: string | null, changeSet: string | null) {
  await tx.unsafe(`update ${S(w)}.plans set status = 'created', app = $2, change_set = $3 where id = $1`, [planId, app, changeSet]);
}

// A plan's own state as it is worked on (a build's progress, a file to import with it): not a new version.
export async function updateWaitingPlan(tx: Db, w: Who, planId: string, draft: unknown) {
  const p = await getPlan(tx, w, planId);
  if (p.status !== "waiting") throw new KernelError("That plan has been replaced or created.");
  await tx.unsafe(`update ${S(w)}.plans set draft = $2 where id = $1`, [planId, tx.json(draft as never)]);
}
