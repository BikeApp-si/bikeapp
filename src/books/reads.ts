// Reading the books (Bike 1's server/kernel/books/reads.ts): an account's ledger, the trial balance and a journal.
// Worked out by the kernel from posted lines only; a draft moves nothing. Admins, accountants and viewers only.
import { KernelError } from "../kernel/company.ts";
import { mustRead, S, type Tx, type Who } from "./access.ts";
import type { AccountKind } from "./accounts.ts";

// Assets and expenses grow with debits; liabilities, equity and income with credits.
export const debitSide = (kind: AccountKind | string) => kind === "asset" || kind === "expense";

export type TrialRow = { id: string; code: string; name: string; kind: AccountKind; grp: string; debit: number; credit: number };

// Every account's posted debits and credits up to a date (and from one, when given), and its balance on its side.
export async function trialBalance(tx: Tx, w: Who, opts: { to: string; from?: string }): Promise<{ rows: TrialRow[]; debit: number; credit: number }> {
  await mustRead(tx, w);
  const sums = await tx.unsafe<{ id: string; code: string; name: string; kind: AccountKind; grp: string; net: string }[]>(
    `select a.id, a.code, a.name, a.kind, a.grp, coalesce(sum(l.debit - l.credit), 0)::text as net
     from ${S(w)}.book_lines l join ${S(w)}.book_journals j on j.id = l.journal join ${S(w)}.book_accounts a on a.id = l.account
     where j.status = 'posted' and j.date <= $1 and ($2::date is null or j.date >= $2::date)
     group by a.id order by a.code`,
    [opts.to, opts.from ?? null],
  );
  const rows: TrialRow[] = sums
    .map((s) => {
      const net = Number(s.net);
      return { id: s.id, code: s.code, name: s.name, kind: s.kind, grp: s.grp, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 };
    })
    .filter((r) => r.debit || r.credit);
  return { rows, debit: rows.reduce((n, r) => n + r.debit, 0), credit: rows.reduce((n, r) => n + r.credit, 0) };
}

export type LedgerLine = { journalId: string; number: string; date: string; memo: string; debit: number; credit: number; balance: number };

// One account's posted lines in a span, the balance before it, and the balance after each line, on the account's side.
export async function accountLedger(
  tx: Tx,
  w: Who,
  accountId: string,
  opts: { from: string; to: string },
): Promise<{ account: { id: string; code: string; name: string; kind: AccountKind }; opening: number; lines: LedgerLine[]; closing: number }> {
  await mustRead(tx, w);
  const [a] = await tx.unsafe<{ id: string; code: string; name: string; kind: AccountKind }[]>(`select id, code, name, kind from ${S(w)}.book_accounts where id = $1`, [accountId]);
  if (!a) throw new KernelError("That account doesn't exist.");
  const sign = debitSide(a.kind) ? 1 : -1;
  const [before] = await tx.unsafe<{ net: string }[]>(
    `select coalesce(sum(l.debit - l.credit), 0)::text as net from ${S(w)}.book_lines l join ${S(w)}.book_journals j on j.id = l.journal
     where l.account = $1 and j.status = 'posted' and j.date < $2`,
    [accountId, opts.from],
  );
  const lines = await tx.unsafe<{ journal: string; number: string; date: string; memo: string; line_memo: string; debit: number; credit: number }[]>(
    `select j.id as journal, j.number, j.date, j.memo, l.memo as line_memo, l.debit, l.credit from ${S(w)}.book_lines l join ${S(w)}.book_journals j on j.id = l.journal
     where l.account = $1 and j.status = 'posted' and j.date >= $2 and j.date <= $3 order by j.date, j.number, l.n`,
    [accountId, opts.from, opts.to],
  );
  const opening = sign * Number(before!.net);
  let running = opening;
  return {
    account: { id: a.id, code: a.code, name: a.name, kind: a.kind },
    opening,
    lines: lines.map((l) => {
      running += sign * (Number(l.debit) - Number(l.credit));
      return { journalId: l.journal, number: l.number, date: l.date, memo: l.line_memo || l.memo, debit: Number(l.debit), credit: Number(l.credit), balance: running };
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
  currency: string | null;
  rate: string | null;
  reverses: string | null;
  reversedBy: string | null;
  postedBy: string | null;
  source: unknown;
  // debit and credit in the company's currency; amount and currency as given, when the journal is in another.
  lines: { accountId: string; code: string; name: string; debit: number; credit: number; memo: string; amount: number | null; currency: string | null; tags: string[] }[];
};

export async function getJournal(tx: Tx, w: Who, id: string): Promise<JournalView> {
  await mustRead(tx, w);
  const [j] = await tx.unsafe<{ id: string; number: string | null; kind: string; date: string; memo: string; status: "draft" | "posted"; currency: string | null; rate: string | null; reverses: string | null; reversed_by: string | null; posted_by: string | null; source: unknown }[]>(
    `select j.id, j.number, j.kind, j.date, j.memo, j.status, j.currency, j.rate::text as rate, j.reverses, j.reversed_by, p.name as posted_by, j.source
     from ${S(w)}.book_journals j left join ${S(w)}.people p on p.id = j.posted_by where j.id = $1`,
    [id],
  );
  if (!j) throw new KernelError("That journal doesn't exist.");
  const lines = await tx.unsafe<{ account: string; code: string; name: string; debit: number; credit: number; memo: string; amount: number | null; currency: string | null; tags: string[] }[]>(
    `select l.account, a.code, a.name, l.debit, l.credit, l.memo, l.amount, l.currency, l.tags from ${S(w)}.book_lines l join ${S(w)}.book_accounts a on a.id = l.account where l.journal = $1 order by l.n`,
    [id],
  );
  return {
    id: j.id,
    number: j.number,
    kind: j.kind,
    date: j.date,
    memo: j.memo,
    status: j.status,
    currency: j.currency,
    rate: j.rate,
    reverses: j.reverses,
    reversedBy: j.reversed_by,
    postedBy: j.posted_by,
    source: j.source,
    lines: lines.map((l) => ({ accountId: l.account, code: l.code, name: l.name, debit: Number(l.debit), credit: Number(l.credit), memo: l.memo, amount: l.amount === null ? null : Number(l.amount), currency: l.currency, tags: l.tags })),
  };
}

export type JournalItem = { id: string; number: string | null; kind: string; date: string; memo: string; status: "draft" | "posted"; amount: number; reverses: string | null; reversedBy: string | null };

// Journals, newest first: drafts with no number yet, posted ones with theirs; amount is the debits' total.
export async function listJournals(tx: Tx, w: Who, opts: { limit?: number; offset?: number } = {}): Promise<JournalItem[]> {
  await mustRead(tx, w);
  const rows = await tx.unsafe<{ id: string; number: string | null; kind: string; date: string; memo: string; status: "draft" | "posted"; amount: string; reverses: string | null; reversed_by: string | null }[]>(
    `select j.id, j.number, j.kind, j.date, j.memo, j.status, coalesce((select sum(l.debit) from ${S(w)}.book_lines l where l.journal = j.id), 0)::text as amount, j.reverses, j.reversed_by
     from ${S(w)}.book_journals j order by j.date desc, j.seq desc limit $1 offset $2`,
    [Math.min(Math.max(opts.limit ?? 200, 1), 1000), Math.max(opts.offset ?? 0, 0)],
  );
  return rows.map((r) => ({ id: r.id, number: r.number, kind: r.kind, date: r.date, memo: r.memo, status: r.status, amount: Number(r.amount), reverses: r.reverses, reversedBy: r.reversed_by }));
}

// The months that have journals or were ever closed, newest first ("2026-10"), each open or closed.
export async function listPeriods(tx: Tx, w: Who): Promise<{ month: string; closedAt: Date | null }[]> {
  await mustRead(tx, w);
  const rows = await tx.unsafe<{ month: string; closed_at: Date | null }[]>(
    `select m.month, p.closed_at from (
       select to_char(date_trunc('month', date), 'YYYY-MM') as month from ${S(w)}.book_journals
       union select to_char(month, 'YYYY-MM') from ${S(w)}.book_periods
     ) m left join ${S(w)}.book_periods p on to_char(p.month, 'YYYY-MM') = m.month order by m.month desc`,
  );
  return rows.map((r) => ({ month: r.month, closedAt: r.closed_at }));
}
