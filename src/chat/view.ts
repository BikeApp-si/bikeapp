// A chat as Home shows it (5b–5l), from Bike 1's server/chat/view.ts, the plan parts: its messages, and each plan in
// it with what the reply, the card and the side panel need, worked out on the server. A reply still working reads as
// stopped once its jobs have ended without finishing it (the worker stopped), or after 10 minutes when it has none.
// A report chat's runs are drawn by the report part (report-view.tsx).
import type postgres from "postgres";
import { chatHome, dateLines } from "../kernel/chat-list.ts";
import { plansIn, readChat, type Message, type Who } from "../kernel/chats.ts";
import { movesOf } from "../kernel/customize/link-instead.ts";
import { planMove } from "../kernel/customize/move.ts";
import { moveView, type MoveView } from "../kernel/customize/move-view.ts";
import { addedLines, renderCapabilityText, type TextSection } from "../kernel/customize/text.ts";
import { planContext } from "../kernel/plans/context.ts";
import { canMove } from "../kernel/plans/plan.ts";
import { readCall, todayOf } from "../kernel/waiting.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { planNow } from "./import.ts";
import type { ImportDraft, PlanDraft } from "./types.ts";

export const STALE_MS = 10 * 60 * 1000;

export type PlanView = {
  id: string;
  version: number;
  latest: number; // the chat's newest plan version ("v2 of 2")
  status: "waiting" | "replaced" | "created";
  app: string | null;
  name: string;
  icon: string;
  rows: { one: string; many: string }; // what its first sheet's rows are called
  summary: string;
  lead: string;
  brief: string | null;
  leftOut: string | null;
  experience: PlanDraft["design"]["experience"];
  alsoChanges: { capability: string; change: string; reason: string }[];
  // Data moves Bike can't do yet, named only (5l). One it can (M27) is an Also change, with its preview in moves.
  restructures: { capability: string; change: string; reason: string }[];
  moves: MoveView[]; // what each data move does to today's rows, from the kernel; only while the plan waits
  rules: { when: string; then: string }[];
  rulesFrom: string | null;
  preview: string;
  import: ImportDraft | null;
  sections: TextSection[]; // the side panel, as plain text
};

export type ChatView = { id: string; kind: string; reports?: Record<string, unknown>; messages: (Message & { stale: boolean })[]; dates: Record<string, string>; plans: Record<string, PlanView>; working: boolean };

export async function chatView(tx: postgres.TransactionSql, w: Who, chatId: string, opts: { timeZone?: string } = {}): Promise<ChatView> {
  const now = w.now ?? new Date();
  const S = q(schemaFor(w.company));
  // The jobs of the chat's replies, read before the replies themselves: a job that ends while this view is drawn then
  // has its reply read already finished, never still "working" beside a job that's done, which read as stopped.
  const jobsOf = new Map<string, string[]>();
  for (const j of await tx.unsafe<{ message: string; status: string }[]>(`select j.message, j.status from ${S}.jobs j join ${S}.messages m on m.id = j.message where m.chat = $1`, [chatId]))
    jobsOf.set(j.message, [...(jobsOf.get(j.message) ?? []), j.status]);
  const { chat, messages } = await readChat(tx, w, chatId);
  // Only an app plan has a card and panel. A Customize change or a company rule has neither here: those chats open in
  // their own place (chatHome, #12); a build's plan (4b) is drawn from its reply's parts.
  const stored = (await plansIn(tx, w, chatId)).filter((p) => (p.draft as { kind?: string }).kind === undefined && (p.draft as Partial<PlanDraft>).design);
  const latest = Math.max(0, ...stored.map((p) => p.version));
  const plans: Record<string, PlanView> = {};
  if (stored.length) {
    const call = await readCall(tx, w.company, w.person, await todayOf(tx, w.company, now));
    const pc = await planContext(call);
    for (const p of stored) {
      const draft = p.draft as PlanDraft;
      const d = draft.design;
      const checked = planNow(draft, pc);
      const files = new Map([...pc.files, ...[...checked.edited].map(([id, e]) => [id, e.after] as const), [draft.newId, checked.file]]);
      const added = [...checked.edited.values()].flatMap((e) => addedLines(e.before, e.after, pc.personName));
      const moves =
        p.status === "waiting" && !checked.problems.length
          ? await Promise.all([...checked.edited].flatMap(([id, e]) => movesOf(id, e.before, e.after)).map(async (m) => moveView(await planMove(tx, { before: pc.files, after: files, keys: pc.keys, company: w.company }, m))))
          : [];
      plans[p.id] = {
        id: p.id,
        version: p.version,
        latest,
        status: p.status,
        app: p.app,
        name: d.capability!.name,
        icon: d.capability!.icon,
        rows: checked.file.sheets[0]?.row ?? { one: "row", many: "rows" },
        summary: draft.summary,
        lead: d.lead,
        brief: d.brief,
        leftOut: d.left_out,
        experience: d.experience,
        alsoChanges: d.also_changes.filter((a) => a.kind === "add" || canMove(a)).map((a) => ({ capability: a.sheet ? `${a.capability} › ${a.sheet}` : a.capability, change: a.change, reason: a.reason })),
        restructures: d.also_changes.filter((a) => a.kind === "restructure" && !canMove(a)).map((a) => ({ capability: a.capability, change: a.change, reason: a.reason })),
        moves,
        rules: draft.rules.map((r) => ({ when: r.when, then: r.then })),
        rulesFrom: d.rules_from,
        preview: draft.preview,
        import: draft.import ?? null,
        sections: renderCapabilityText(checked.file, { capId: draft.newId, files, personName: pc.personName, viewerId: w.person, formats: pc.formats }, { alsoChanges: added, suggested: d.suggested_connections }),
      };
    }
  }
  // A reply can have several jobs (Build all, then the answer to its one question): it has stopped only when none of
  // them is still queued or running, whatever order the rows come in.
  const stale = (m: Message) => {
    if (m.status !== "working") return false;
    const its = jobsOf.get(m.id);
    return its ? its.every((s) => s === "done" || s === "failed") : now.getTime() - new Date(m.at).getTime() > STALE_MS;
  };
  const shown = messages.map((m) => ({ ...m, stale: stale(m) }));
  const dates = dateLines(shown, opts.timeZone ?? "UTC", now);
  return { id: chatId, kind: chat.kind, messages: shown, dates, plans, working: shown.some((m) => m.status === "working" && !m.stale) };
}

// Where a chat opens when its old Home link is followed (#12): a Customize chat in its app's Customize tab, Company
// rules in Ontology; null for a chat Home draws itself.
export async function chatPlace(tx: postgres.TransactionSql, w: Who, chatId: string): Promise<string | null> {
  const { chat } = await readChat(tx, w, chatId);
  const keys = new Set((await tx.unsafe<{ key: string }[]>(`select key from ${q(schemaFor(w.company))}.apps`)).map((a) => a.key));
  const href = chatHome(chat, (k) => keys.has(k));
  return href.startsWith("/home") ? null : href;
}
