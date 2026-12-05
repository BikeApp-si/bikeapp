import { and, asc, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { bookAccounts, bookJournals, bookLines, bookPeriods, people } from "@/db/schema";
import { AccessError, type KernelCtx } from "../context";
import type { Tx } from "../tx";
import { mustRead } from "./access";
import type { AccountKind } from "./accounts";

// Reading the books (0.7, A1): balances, an account's ledger, the trial balance, journals and months. Worked out by the
// kernel from posted lines only; a draft moves nothing. Admins, accountants and viewers only.

// Assets and expenses grow with debits; liabilities, equity and income with credits.
export const debitSide = (kind: AccountKind | string) => kind === "asset" || kind === "expense";

export type TrialRow = { id: string; code: string; name: string; kind: AccountKind; grp: string; debit: number; credit: number };

// Every account's posted debits and credits up to a date (and from one, when given), and its balance on its side.
export async function trialBalance(tx: Tx, ctx: KernelCtx, opts: { to: string; from?: string }) {
  await mustRead(tx, ctx);
  const sums = await tx
    .select({ id: bookAccounts.id, code: bookAccounts.code, name: bookAccounts.name, kind: bookAccounts.kind, grp: bookAccounts.grp, debit: sql<string>`coalesce(sum(${bookLines.debit}), 0)`, credit: sql<string>`coalesce(sum(${bookLines.credit}), 0)` })
    .from(bookLines)
    .innerJoin(bookJournals, eq(bookJournals.id, bookLines.journalId))
    .innerJoin(bookAccounts, eq(bookAccounts.id, bookLines.accountId))
    .where(and(eq(bookJournals.status, "posted"), lte(bookJournals.date, opts.to), opts.from ? gte(bookJournals.date, opts.from) : undefined))
    .groupBy(bookAccounts.id)
    .orderBy(asc(bookAccounts.code));
  const rows: TrialRow[] = sums
    .map((s) => {
      const net = Number(s.debit) - Number(s.credit);
      return { id: s.id, code: s.code, name: s.name, kind: s.kind as AccountKind, grp: s.grp, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
    })
    .filter((r) => r.debit || r.credit);
  return { rows, debit: rows.reduce((n, r) => n + r.debit, 0), credit: rows.reduce((n, r) => n + r.credit, 0) };
}

// One account's posted lines in a span, the balance before it, and the balance after each line, on the account's side.
export async function accountLedger(tx: Tx, ctx: KernelCtx, accountId: string, opts: { from: string; to: string }) {
  await mustRead(tx, ctx);
  const [a] = await tx.select().from(bookAccounts).where(eq(bookAccounts.id, accountId));
  if (!a) throw new AccessError("That account doesn't exist.");
  const sign = debitSide(a.kind) ? 1 : -1;
  const posted = and(eq(bookLines.accountId, accountId), eq(bookJournals.status, "posted"));
  const [before] = await tx
    .select({ net: sql<string>`coalesce(sum(${bookLines.debit} - ${bookLines.credit}), 0)` })
    .from(bookLines)
    .innerJoin(bookJournals, eq(bookJournals.id, bookLines.journalId))
    .where(and(posted, lt(bookJournals.date, opts.from)));
  const lines = await tx
    .select({ journalId: bookJournals.id, number: bookJournals.number, date: bookJournals.date, memo: bookJournals.memo, lineMemo: bookLines.memo, debit: bookLines.debit, credit: bookLines.credit })
    .from(bookLines)
    .innerJoin(bookJournals, eq(bookJournals.id, bookLines.journalId))
    .where(and(posted, gte(bookJournals.date, opts.from), lte(bookJournals.date, opts.to)))
    .orderBy(asc(bookJournals.date), asc(bookJournals.number), asc(bookLines.seq));
  const opening = sign * Number(before!.net);
  let running = opening;
  return {
    account: { id: a.id, code: a.code, name: a.name, kind: a.kind as AccountKind },
    opening,
    lines: lines.map((l) => {
      running += sign * (l.debit - l.credit);
      return { journalId: l.journalId, number: l.number!, date: l.date, memo: l.lineMemo || l.memo, debit: l.debit, credit: l.credit, balance: running };
    }),
    closing: running,
  };
}

export type JournalView = {
  id: string;
  number: string | null;
  kind: string;
  date: string;
  memo: string;
  status: "draft" | "posted";
  reverses: string | null;
  reversedBy: string | null;
  postedBy: string | null;
  lines: { accountId: string; code: string; name: string; debit: number; credit: number; memo: string }[];
};

export async function listJournals(tx: Tx, ctx: KernelCtx, opts: { limit?: number } = {}) {
  await mustRead(tx, ctx);
  const js = await tx.select().from(bookJournals).orderBy(desc(bookJournals.date), desc(bookJournals.createdAt)).limit(opts.limit ?? 200);
  return Promise.all(js.map((j) => journalView(tx, j)));
}

export async function getJournal(tx: Tx, ctx: KernelCtx, id: string) {
  await mustRead(tx, ctx);
  const [j] = await tx.select().from(bookJournals).where(eq(bookJournals.id, id));
  if (!j) throw new AccessError("That journal doesn't exist.");
  return journalView(tx, j);
}

async function journalView(tx: Tx, j: typeof bookJournals.$inferSelect): Promise<JournalView> {
  const lines = await tx
    .select({ accountId: bookLines.accountId, code: bookAccounts.code, name: bookAccounts.name, debit: bookLines.debit, credit: bookLines.credit, memo: bookLines.memo })
    .from(bookLines)
    .innerJoin(bookAccounts, eq(bookAccounts.id, bookLines.accountId))
    .where(eq(bookLines.journalId, j.id))
    .orderBy(asc(bookLines.seq));
  const [by] = j.postedBy ? await tx.select({ name: people.name }).from(people).where(eq(people.id, j.postedBy)) : [];
  return { id: j.id, number: j.number, kind: j.kind, date: j.date, memo: j.memo, status: j.status as "draft" | "posted", reverses: j.reverses, reversedBy: j.reversedBy, postedBy: by?.name ?? null, lines };
}

// The months that have journals, or are closed, newest first, each open or closed.
export async function listPeriods(tx: Tx, ctx: KernelCtx) {
  await mustRead(tx, ctx);
  const used = await tx.select({ month: sql<string>`to_char(date_trunc('month', ${bookJournals.date}), 'YYYY-MM-DD')` }).from(bookJournals).groupBy(sql`1`);
  const closed = await tx.select().from(bookPeriods);
  const months = new Set([...used.map((u) => u.month), ...closed.map((c) => c.month)]);
  const byMonth = new Map(closed.map((c) => [c.month, c]));
  return [...months]
    .sort()
    .reverse()
    .map((m) => ({ month: m.slice(0, 7), closedAt: byMonth.get(m)?.closedAt ?? null }));
}
