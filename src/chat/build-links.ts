// Links from an export's ids (Dec 10): after a build's apps are made, their rows are linked to each other from
// the files' own ids (a deal's account and contact, an activity's deal and person), by exact values only
// (kernel/plans/link-match.ts). It runs as the last part of Build all, and, for a build made before this, when the admin
// says Link the rows (in their own AI, through approve). Only empty links are filled; what can't be matched is listed.
import type postgres from "postgres";
import { AiError, TRY_AGAIN } from "../ai/gateway.ts";
import { enqueue } from "../jobs/queue.ts";
import { addMessage, getPlan, plansIn, type Who } from "../kernel/chats.ts";
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import type { ReadTable } from "../kernel/plans/build.ts";
import type { Built } from "../kernel/plans/build-run.ts";
import { findLinks, type LinkSheet } from "../kernel/plans/link-match.ts";
import { fromColumns, loadSetup, tableOf } from "../kernel/setup.ts";
import { linkIn } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { readFiles, type BuildDraft } from "./build-read.ts";
import { workFor, type ChatJob, type Work } from "./work.ts";

type Outcome = { item: string; why: string };
const S = (w: Who) => q(schemaFor(w.company));
const count = (n: number) => n.toLocaleString("en-US");
const rowsOf = (s: { row?: { one: string; many: string } }, n: number) => `${count(n)} ${n === 1 ? (s.row?.one ?? "row") : (s.row?.many ?? "rows")}`;

// Finds and makes the links among the built apps' rows, in one change set; says what it did in 4d's words.
export async function linkBuilt(k: Work, built: Pick<Built, "app">[], tables: Pick<ReadTable, "file" | "table">[], chatId: string): Promise<Outcome[]> {
  if (!built.length || !tables.length) return [];
  const today = await k.call(async (call) => call.ctx.today);
  return k.build(async (tx) => {
    const setup = await loadSetup(tx, k.w.company, today);
    const sheets: LinkSheet[] = [];
    for (const b of built) {
      const a = setup.apps.find((x) => x.id === b.app);
      if (!a) continue;
      for (const sheet of a.file.sheets) {
        const rows = await tx.unsafe<Record<string, unknown>[]>(`select * from ${tableOf(setup, a, sheet)} order by __seq`);
        sheets.push({ app: a.id, key: a.key, sheet, rows: rows.map((r) => ({ id: String(r.__id), data: fromColumns(sheet, r) })) });
      }
    }
    const found = findLinks(sheets, tables.map((t) => ({ file: t.file, table: t.table })));
    const byRow = new Map<string, { app: string; sheet: string; row: string; values: Record<string, unknown> }>();
    for (const l of found.links)
      for (const s of l.set) {
        const u = byRow.get(s.row) ?? byRow.set(s.row, { app: l.app, sheet: l.sheet.id, row: s.row, values: {} }).get(s.row)!;
        u.values[l.column.id] = s.target;
      }
    const out: Outcome[] = [];
    if (!byRow.size && !found.links.some((l) => l.unmatched.length) && !found.skipped.length) return out;
    const ctx = { company: k.w.company, person: k.w.person, way: "screen" as const, today, now: k.now() };
    const done = byRow.size ? await linkIn(tx, ctx, [...byRow.values()]) : null;
    for (const l of found.links) {
      const what = l.column.name.toLowerCase();
      if (l.set.length) out.push({ item: rowsOf(l.sheet, l.set.length), why: `Linked to their ${what} by ${l.from} in ${l.file}.` });
      if (l.unmatched.length) {
        const first = l.unmatched[0]!.value;
        out.push({ item: rowsOf(l.sheet, l.unmatched.length), why: `${l.from} “${first}”${l.unmatched.length > 1 ? " and others" : ""} isn't in ${l.to.sheet.name}. Left without a ${what}.` });
      }
    }
    for (const s of found.skipped) out.push({ item: s.sheet.name, why: `${s.why}, so ${s.column.name.toLowerCase()} was left empty.` });
    await logEvent(tx, k.w.company, {
      at: k.now(),
      who: k.w.person,
      event: "import.linked",
      details: { rows: byRow.size, changeSet: done?.changeSet ?? null, links: found.links.map((l) => ({ sheet: l.sheet.name, column: l.column.name, from: l.from, file: l.file, linked: l.set.length, unmatched: l.unmatched.length })) },
      chat: chatId,
    });
    return out;
  });
}

// A build that is done, in a chat: its plan, made before links came in.
export async function builtPlanOf(tx: postgres.TransactionSql, w: Who, chatId: string) {
  return (await plansIn(tx, w, chatId)).findLast((p) => p.status === "created" && (p.draft as { kind?: string } | null)?.kind === "build") ?? null;
}

export type LinkJob = ChatJob & { planId: string };

// Link the rows: the admin's message, and Bike's reply working until the links are made.
export async function startLinks(tx: postgres.TransactionSql, w: Who, chatId: string, label: string) {
  const plan = await builtPlanOf(tx, w, chatId);
  if (!plan) throw new KernelError("There is no build in this chat to link.");
  const [active] = await tx.unsafe(`select 1 from ${S(w)}.jobs where kind = 'build-link' and payload->>'planId' = $1 and status in ('queued', 'running')`, [plan.id]);
  if (active) throw new KernelError("Bike is already linking these rows.");
  await addMessage(tx, w, chatId, { from: "person", text: label });
  const replyId = await addMessage(tx, w, chatId, { from: "bike", text: "Linking the rows from your files…", status: "working" });
  await enqueue(tx, w.company, w.person, "build-link", { company: w.company, person: w.person, chatId, replyId, planId: plan.id, ...(w.now ? { now: w.now.toISOString() } : {}) } satisfies LinkJob, {
    message: replyId,
    ...(w.now ? { at: w.now } : {}),
  });
}

export async function runLinks(sql: postgres.Sql, job: LinkJob): Promise<void> {
  const k = workFor(sql, job);
  try {
    const plan = await k.tx((tx) => getPlan(tx, k.w, job.planId));
    const draft = plan.draft as BuildDraft & { build?: { built: Built[] } };
    const { tables } = await readFiles(k, draft.files);
    const out = await linkBuilt(k, draft.build?.built ?? [], tables, job.chatId);
    const text = out.length ? ["Linked the rows from your files:", ...out.map((o) => `- ${o.item}: ${o.why}`)].join("\n") : "There was nothing to link: no file column matched another file's ids.";
    await k.say({ text, parts: [], status: "done" });
  } catch (e) {
    const known = e instanceof AiError || e instanceof KernelError;
    if (!known) console.error(e);
    await k.say({ text: known ? e.message : TRY_AGAIN, parts: [], status: "failed" });
  }
}
