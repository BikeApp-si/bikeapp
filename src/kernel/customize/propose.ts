// A Customize change waiting in its chat (6c, 6f, 6h): what was asked for, kept as the changes the kernel applies,
// their words (what changes and where), and the version it was made against. The AI writes these from an admin's
// words (F16); the kernel checks, previews and applies them. One app's chat per admin; a change is replaced by the
// next one asked for, and once applied the chat goes on.
import type postgres from "postgres";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { addMessage, startChat, touchChat, updateMessage, type Part, type Who } from "../chats.ts";
import { KernelError } from "../company.ts";
import { logEvent } from "../events.ts";
import type { Change } from "./changes.ts";

export type Waiting = {
  kind: "customize";
  app: string;
  basedOn: number;
  title: string; // what the change is called: "Legal review step"
  reply: string; // Bike's words above the table
  changes: Change[];
  words: { explain: string; where: string }[];
};
export type WaitingPlan = { id: string; chatId: string; status: "waiting" | "replaced" | "created"; draft: Waiting; messageId: string | null };

const S = (w: Who) => q(schemaFor(w.company));
type Db = postgres.TransactionSql | postgres.Sql;

// This admin's Customize chat for the app, the latest one.
export async function customizeChat(tx: Db, w: Who, appId: string): Promise<string | null> {
  const [c] = await tx.unsafe<{ id: string }[]>(`select id from ${S(w)}.chats where author = $1 and kind = 'customize' and $2 = any(apps) order by updated_at desc limit 1`, [w.person, appId]);
  return c?.id ?? null;
}

// The admin's message in the app's chat (a new chat for the first).
export async function sayInCustomize(tx: postgres.TransactionSql, w: Who, appId: string, text: string): Promise<{ chatId: string; messageId: string }> {
  const chatId = await customizeChat(tx, w, appId);
  if (chatId) return { chatId, messageId: await addMessage(tx, w, chatId, { from: "person", text }) };
  const started = await startChat(tx, w, "customize", { text });
  await touchChat(tx, w, started.chatId, { apps: [appId], title: text });
  return started;
}

// Bike's preview of a change, as a waiting plan in the chat; any change still waiting there is replaced.
export async function proposeChange(tx: postgres.TransactionSql, w: Who, chatId: string, draft: Waiting): Promise<WaitingPlan> {
  if (!draft.changes.length) throw new KernelError("There is nothing to change.");
  const messageId = await addMessage(tx, w, chatId, { from: "bike", text: draft.reply, parts: [] });
  await tx.unsafe(`update ${S(w)}.plans set status = 'replaced' where chat = $1 and status = 'waiting'`, [chatId]);
  const [{ v }] = (await tx.unsafe<{ v: number }[]>(`select coalesce(max(version), 0) + 1 as v from ${S(w)}.plans where chat = $1`, [chatId])) as unknown as [{ v: number }];
  const [row] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.plans (chat, message, version, draft, app, created_at) values ($1, $2, $3, $4, $5, $6) returning id`, [
    chatId, messageId, v, tx.json(draft as never), draft.app, (w.now ?? new Date()).toISOString(),
  ]);
  await updateMessage(tx, w, messageId, { parts: [{ kind: "change", planId: row!.id } satisfies Part] });
  await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, app: draft.app, event: "customize.preview", details: { version: draft.basedOn + 1, changes: draft.words.map((x) => x.explain).join("; ") }, chat: chatId });
  return { id: row!.id, chatId, status: "waiting", draft, messageId };
}

export async function waitingChange(tx: Db, w: Who, planId: string): Promise<WaitingPlan> {
  const [p] = /^[0-9a-f-]{36}$/i.test(planId)
    ? await tx.unsafe<WaitingPlan[]>(`select p.id, p.chat as "chatId", p.status, p.draft, p.message as "messageId" from ${S(w)}.plans p join ${S(w)}.chats c on c.id = p.chat where p.id = $1 and c.author = $2 and c.kind = 'customize'`, [planId, w.person])
    : [];
  if (!p) throw new KernelError("That preview has been replaced or applied.");
  return p;
}

export async function plansOf(tx: Db, w: Who, chatId: string): Promise<WaitingPlan[]> {
  return [...(await tx.unsafe<WaitingPlan[]>(`select id, chat as "chatId", status, draft, message as "messageId" from ${S(w)}.plans where chat = $1 order by version`, [chatId]))];
}
