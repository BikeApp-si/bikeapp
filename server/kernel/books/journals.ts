import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { bookAccounts, bookJournals, bookLines, bookPeriods, bookSeries, bookSettings } from "@/db/schema";
import { formatMoney, US, type Formats } from "@/lib/format";
import { record } from "../audit";
import { AccessError, KernelError, startWork, type KernelCtx, type Work } from "../context";
import { atomic, type Tx } from "../tx";
import { mustAdmin, mustPost } from "./access";
import { isDay, monthOf, yearLabel, yearOf } from "./dates";

// Journals (0.7, A1), the rules that never bend:
//   - debits equal credits, on every journal posted;
//   - a posted journal is never changed or removed: a wrong one is reversed, once, by an equal and opposite one;
//   - a closed month stays closed: nothing is posted into it, and only an admin reopens it, saying why;
//   - numbers are gapless: a journal takes the next number of its kind's series for its financial year only when it
//     is posted, in the same transaction, with the series row locked; a draft has none.

export type LineInput = { accountId: string; debit?: number; credit?: number; memo?: string };
export type JournalInput = { date: string; memo?: string; lines: LineInput[] };

// The series a kind of document numbers from, and its prefix. GST asks for at most 16 characters.
export const PREFIXES: Record<string, string> = { journal: "JV", invoice: "INV", credit_note: "CN", bill: "BILL", debit_note: "DN", receipt: "RCT", payment: "PAY", year_close: "YE" };

const amount = (n: unknown) => (n === undefined || n === null || n === 0 ? 0 : n);

// Checks a journal's lines against the chart: each line one side, a whole number of paise above zero, on an account
// in use. balanced: debits must equal credits (posting); a draft may be saved before it balances.
async function checkLines(tx: Tx, lines: LineInput[], balanced: boolean, fmt: Formats = US) {
  if (lines.length < 2) throw new KernelError("A journal needs at least two lines.");
  const problems: string[] = [];
  lines.forEach((l, i) => {
    const d = amount(l.debit);
    const c = amount(l.credit);
    for (const v of [d, c]) if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) problems.push(`Line ${i + 1}: an amount is a whole number of paise, not below zero.`);
    if ((d === 0) === (c === 0)) problems.push(`Line ${i + 1}: put the amount in Debit or in Credit, not both.`);
  });
  const ids = [...new Set(lines.map((l) => l.accountId))];
  const found = ids.length ? await tx.select({ id: bookAccounts.id, active: bookAccounts.active, name: bookAccounts.name }).from(bookAccounts).where(inArray(bookAccounts.id, ids)) : [];
  const byId = new Map(found.map((a) => [a.id, a]));
  lines.forEach((l, i) => {
    const a = byId.get(l.accountId);
    if (!a) problems.push(`Line ${i + 1}: pick an account.`);
    else if (!a.active) problems.push(`Line ${i + 1}: ${a.name} is no longer in use.`);
  });
  if (problems.length) throw new KernelError(problems[0]!, problems);
  const debits = lines.reduce((n, l) => n + (amount(l.debit) as number), 0);
  const credits = lines.reduce((n, l) => n + (amount(l.credit) as number), 0);
  if (balanced && debits !== credits) throw new KernelError(`Debits and credits must be equal: debits ${formatMoney(debits, fmt)}, credits ${formatMoney(credits, fmt)}.`);
  return { debits, credits };
}

async function writeLines(w: Work, journalId: string, lines: LineInput[]) {
  await w.tx.insert(bookLines).values(
    lines.map((l, i) => ({ workspaceId: w.ctx.workspaceId, journalId, seq: i + 1, accountId: l.accountId, debit: amount(l.debit) as number, credit: amount(l.credit) as number, memo: (l.memo ?? "").trim() })),
  );
}

export async function isClosed(tx: Tx, date: string) {
  const [p] = await tx.select({ closedAt: bookPeriods.closedAt }).from(bookPeriods).where(eq(bookPeriods.month, monthOf(date)));
  return !!p?.closedAt;
}

const monthName = (d: string) => new Date(`${monthOf(d)}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

async function mustBeOpen(tx: Tx, date: string) {
  if (await isClosed(tx, date)) throw new KernelError(`${monthName(date)} is closed, so nothing can be posted into it.`);
}

// The next number of a kind's series for the financial year of a date, taken under a lock until the transaction ends.
// A series takes the company's prefix for its kind when it starts (A2), and keeps it all year.
async function takeNumber(w: Work, kind: string, date: string) {
  const yearStart = w.loaded.formats.yearStart;
  const year = yearOf(date, yearStart);
  const [set] = await w.tx.select({ prefixes: bookSettings.prefixes }).from(bookSettings);
  const prefix = set?.prefixes[kind] || PREFIXES[kind] || "JV";
  await w.tx.insert(bookSeries).values({ workspaceId: w.ctx.workspaceId, kind, year, prefix }).onConflictDoNothing();
  const [s] = await w.tx
    .select()
    .from(bookSeries)
    .where(and(eq(bookSeries.kind, kind), eq(bookSeries.year, year)))
    .for("update");
  const number = `${s!.prefix}/${yearLabel(year, yearStart)}/${String(s!.next).padStart(4, "0")}`;
  if (number.length > 16) throw new KernelError(`${number} is longer than the 16 characters a number may have.`);
  await w.tx.update(bookSeries).set({ next: s!.next + 1 }).where(and(eq(bookSeries.kind, kind), eq(bookSeries.year, year)));
  return number;
}

// A draft journal, new or changed. It takes no number and moves no balance.
export async function saveDraft(tx: Tx, ctx: KernelCtx, input: JournalInput & { id?: string }) {
  return atomic(tx, async (tx) => {
    const w = await startWork(tx, ctx);
    await mustPost(tx, ctx);
    if (!isDay(input.date)) throw new KernelError("Date is required.");
    await checkLines(tx, input.lines, false);
    let id = input.id;
    if (id) {
      const [j] = await tx.select().from(bookJournals).where(eq(bookJournals.id, id)).for("update");
      if (!j) throw new AccessError("That journal doesn't exist.");
      if (j.status !== "draft") throw new KernelError("A posted journal never changes. To correct it, reverse it.");
      await tx.delete(bookLines).where(eq(bookLines.journalId, id));
      await tx.update(bookJournals).set({ date: input.date, memo: (input.memo ?? "").trim() }).where(eq(bookJournals.id, id));
    } else {
      const [made] = await tx.insert(bookJournals).values({ workspaceId: ctx.workspaceId, date: input.date, memo: (input.memo ?? "").trim(), createdBy: ctx.actor.id }).returning({ id: bookJournals.id });
      id = made!.id;
    }
    await writeLines(w, id, input.lines);
    return { id };
  });
}

export async function deleteDraft(tx: Tx, ctx: KernelCtx, id: string) {
  return atomic(tx, async (tx) => {
    await mustPost(tx, ctx);
    const [j] = await tx.select().from(bookJournals).where(eq(bookJournals.id, id)).for("update");
    if (!j) throw new AccessError("That journal doesn't exist.");
    if (j.status !== "draft") throw new KernelError("A posted journal is never removed. To correct it, reverse it.");
    await tx.delete(bookLines).where(eq(bookLines.journalId, id));
    await tx.delete(bookJournals).where(eq(bookJournals.id, id));
    return { id };
  });
}

// Posts a draft inside a write already started: balanced, into an open month, numbered.
export async function postIn(w: Work, id: string) {
  const [j] = await w.tx.select().from(bookJournals).where(eq(bookJournals.id, id)).for("update");
  if (!j) throw new AccessError("That journal doesn't exist.");
  if (j.status !== "draft") throw new KernelError(`${j.number} is already posted.`);
  const lines = await w.tx.select().from(bookLines).where(eq(bookLines.journalId, id)).orderBy(asc(bookLines.seq));
  const { debits } = await checkLines(w.tx, lines, true, w.loaded.formats);
  await mustBeOpen(w.tx, j.date);
  const number = await takeNumber(w, j.kind, j.date);
  await w.tx.update(bookJournals).set({ status: "posted", number, postedBy: w.ctx.actor.id, postedAt: w.now }).where(eq(bookJournals.id, id));
  await record(w.tx, w.ctx, { who: w.ctx.actor.email, event: "journal.posted", details: { number, date: j.date, amount: debits, memo: j.memo, lines: lines.length }, at: w.now });
  return { id, number };
}

// A journal Bike writes itself for a document or a payment (A3, A4): made and posted at once, numbered from its kind's
// series. Lines on the same account and side are added together; the kernel checks it like any other.
export async function postGenerated(w: Work, input: { kind: string; date: string; memo: string; sourceId: string; lines: LineInput[] }) {
  const merged = new Map<string, LineInput>();
  for (const l of input.lines) {
    if (!l.debit && !l.credit) continue;
    const key = `${l.accountId}:${l.debit ? "d" : "c"}`;
    const had = merged.get(key);
    merged.set(key, had ? { ...had, debit: (had.debit ?? 0) + (l.debit ?? 0), credit: (had.credit ?? 0) + (l.credit ?? 0) } : { ...l });
  }
  const [made] = await w.tx
    .insert(bookJournals)
    .values({ workspaceId: w.ctx.workspaceId, kind: input.kind, date: input.date, memo: input.memo, sourceId: input.sourceId, createdBy: w.ctx.actor.id })
    .returning({ id: bookJournals.id });
  await writeLines(w, made!.id, [...merged.values()]);
  return postIn(w, made!.id);
}

export async function postJournal(tx: Tx, ctx: KernelCtx, id: string) {
  return atomic(tx, async (tx) => {
    const w = await startWork(tx, ctx);
    await mustPost(tx, ctx);
    return postIn(w, id);
  });
}

// A journal written and posted at once.
export async function postNew(tx: Tx, ctx: KernelCtx, input: JournalInput) {
  return atomic(tx, async (tx) => {
    const { id } = await saveDraft(tx, ctx, input);
    const w = await startWork(tx, ctx);
    return postIn(w, id);
  });
}

// A wrong journal is reversed, once, by an equal and opposite one dated in an open month (today unless given).
export async function reverseJournal(tx: Tx, ctx: KernelCtx, id: string, on?: string) {
  return atomic(tx, async (tx) => {
    const w = await startWork(tx, ctx);
    await mustPost(tx, ctx);
    const [j] = await tx.select().from(bookJournals).where(eq(bookJournals.id, id)).for("update");
    if (!j) throw new AccessError("That journal doesn't exist.");
    if (j.status !== "posted") throw new KernelError("Only a posted journal is reversed. A draft is changed or removed.");
    if (j.reversedBy) throw new KernelError(`${j.number} is already reversed.`);
    if (j.reverses) throw new KernelError(`${j.number} reverses another journal, so it can't be reversed.`);
    const date = on ?? w.today;
    if (!isDay(date)) throw new KernelError("Date is required.");
    if (date < j.date) throw new KernelError(`A reversal can't be dated before ${j.number} itself.`);
    const lines = await tx.select().from(bookLines).where(eq(bookLines.journalId, id)).orderBy(asc(bookLines.seq));
    const [made] = await tx
      .insert(bookJournals)
      .values({ workspaceId: ctx.workspaceId, kind: j.kind, date, memo: `Reverses ${j.number}`, reverses: j.id, sourceId: j.sourceId, createdBy: ctx.actor.id })
      .returning({ id: bookJournals.id });
    await writeLines(w, made!.id, lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, memo: l.memo })));
    const posted = await postIn(w, made!.id);
    await tx.update(bookJournals).set({ reversedBy: made!.id }).where(eq(bookJournals.id, id));
    await record(tx, ctx, { who: ctx.actor.email, event: "journal.reversed", details: { number: j.number, by: posted.number, date }, at: w.now });
    return posted;
  });
}

// A month closed: nothing more is posted into it. An accountant or admin closes it; only an admin reopens it.
export async function closePeriod(tx: Tx, ctx: KernelCtx, month: string) {
  return atomic(tx, async (tx) => {
    const w = await startWork(tx, ctx);
    await mustPost(tx, ctx);
    const first = `${month}-01`;
    if (!/^\d{4}-\d{2}$/.test(month) || !isDay(first)) throw new KernelError("Pick a month.");
    if (await isClosed(tx, first)) throw new KernelError(`${monthName(first)} is already closed.`);
    const [drafts] = await tx.select({ n: sql<number>`count(*)::int` }).from(bookJournals).where(and(eq(bookJournals.status, "draft"), sql`date_trunc('month', ${bookJournals.date}) = ${first}::date`));
    if (drafts!.n) throw new KernelError(`${monthName(first)} has ${drafts!.n === 1 ? "a draft" : `${drafts!.n} drafts`} still to post or remove.`);
    await tx
      .insert(bookPeriods)
      .values({ workspaceId: ctx.workspaceId, month: first, closedAt: w.now, closedBy: ctx.actor.id })
      .onConflictDoUpdate({ target: [bookPeriods.workspaceId, bookPeriods.month], set: { closedAt: w.now, closedBy: ctx.actor.id } });
    await record(tx, ctx, { who: ctx.actor.email, event: "period.closed", details: { month: monthName(first) }, at: w.now });
    return { month };
  });
}

export async function reopenPeriod(tx: Tx, ctx: KernelCtx, month: string, why: string) {
  return atomic(tx, async (tx) => {
    const w = await startWork(tx, ctx);
    await mustAdmin(tx, ctx);
    const first = `${month}-01`;
    if (!why?.trim()) throw new KernelError("Say why the month is reopened; it goes in the Audit log.");
    if (!(await isClosed(tx, first))) throw new KernelError(`${monthName(first)} is open.`);
    await tx.update(bookPeriods).set({ closedAt: null, closedBy: null }).where(eq(bookPeriods.month, first));
    await record(tx, ctx, { who: ctx.actor.email, event: "period.reopened", details: { month: monthName(first), why: why.trim() }, at: w.now });
    return { month };
  });
}
