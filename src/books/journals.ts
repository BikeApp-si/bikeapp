// Journals (Bike 1's server/kernel/books/journals.ts), the rules that never bend:
//   - debits equal credits, on every journal posted;
//   - a posted journal is never changed or removed: a wrong one is reversed, once, by an equal and opposite one;
//   - a closed month stays closed: nothing is posted into it, and only an admin reopens it, saying why;
//   - numbers are gapless: a journal takes the next number of its kind's series for its financial year only when it
//     is posted, in the same transaction, with the series row locked; a draft has none.
// New here: a journal in another currency. Its lines are given in that currency and kept as given; the kernel works
// out each line in the company's currency at the journal's rate, and puts a rounding difference of at most one minor
// unit a line on the exchange rounding account.
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { companyFormats } from "../kernel/settings.ts";
import { dayIn, type Formats } from "../lib/format.ts";
import { mustAdmin, mustPost, S, type Tx, type Who } from "./access.ts";
import { isDay, monthOf, yearLabel, yearOf } from "./dates.ts";
import { convert, isKnownCurrency, minorWord, moneyText, readRate } from "./money.ts";

// debit and credit: in the journal's currency's minor units (the company's unless the journal names another).
// In a journal in another currency, Bike's own journals may also give value: the line in the company's currency when
// it isn't at the journal's rate (what an invoice was booked at, when a payment settles it); and home: a line in the
// company's currency only (an exchange gain or loss).
export type LineInput = { accountId: string; debit?: number; credit?: number; memo?: string; tags?: string[]; value?: number; home?: boolean };
// currency and rate: a journal in another currency; rate is company currency per one unit of it, as "83.25".
export type JournalInput = { date: string; memo?: string; currency?: string; rate?: string; lines: LineInput[] };

// The series a kind of document numbers from, and its prefix. GST asks for at most 16 characters.
export const PREFIXES: Record<string, string> = { journal: "JV", invoice: "INV", credit_note: "CN", bill: "BILL", debit_note: "DN", receipt: "RCT", payment: "PAY", year_close: "YE" };

type Ctx = { formats: Formats; today: string; now: Date };
type Fx = { currency: string; rate: string } | null;
type Stored = { n: number; account: string; debit: number; credit: number; memo: string; amount: number | null; currency: string | null; tags: string[] };
type JournalRow = { id: string; kind: string; status: "draft" | "posted"; number: string | null; date: string; memo: string; currency: string | null; rate: string | null; reverses: string | null; reversed_by: string | null; source: unknown };

const amount = (n: unknown) => (n === undefined || n === null || n === 0 ? 0 : n);

async function ctxOf(tx: Tx, w: Who): Promise<Ctx> {
  const now = w.now ?? new Date();
  const [c] = await tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${S(w)}.company`);
  return { formats: await companyFormats(tx, w.company), today: dayIn(now, c?.time_zone ?? "UTC"), now };
}

const money = (n: number, currency: string, f: Formats) => moneyText(n, currency, f.grouping);

// The journal's own currency, when it names one other than the company's, with its rate.
function fxOf(input: { currency?: string; rate?: string }, f: Formats): Fx {
  const c = input.currency?.trim();
  if (!c || c === f.currency) return null;
  if (!isKnownCurrency(c)) throw new KernelError(`${c} isn't a currency Bike knows.`);
  if (!readRate(input.rate)) throw new KernelError(`Give the rate for ${c} as a number above zero, like 83.25.`);
  return { currency: c, rate: input.rate!.trim() };
}

// Checks a journal's lines: each line one side, a whole number of minor units above zero, on an account in use.
async function checkLines(tx: Tx, w: Who, lines: LineInput[], currency: string) {
  if (!Array.isArray(lines) || lines.length < 2) throw new KernelError("A journal needs at least two lines.");
  const problems: string[] = [];
  lines.forEach((l, i) => {
    const d = amount(l.debit);
    const c = amount(l.credit);
    for (const v of [d, c]) if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) problems.push(`Line ${i + 1}: an amount is a whole number of ${minorWord(currency)}, not below zero.`);
    if ((d === 0) === (c === 0)) problems.push(`Line ${i + 1}: put the amount in Debit or in Credit, not both.`);
  });
  const ids = [...new Set(lines.map((l) => l.accountId).filter((id) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)))];
  const found = ids.length ? await tx.unsafe<{ id: string; active: boolean; name: string }[]>(`select id, active, name from ${S(w)}.book_accounts where id = any($1::uuid[])`, [ids]) : [];
  const byId = new Map(found.map((a) => [a.id, a]));
  lines.forEach((l, i) => {
    const a = byId.get(l.accountId);
    if (!a) problems.push(`Line ${i + 1}: pick an account.`);
    else if (!a.active) problems.push(`Line ${i + 1}: ${a.name} is no longer in use.`);
  });
  if (problems.length) throw new KernelError(problems[0]!, problems);
}

// The lines as kept: in the company's currency, and as given when the journal is in another.
function toStored(lines: LineInput[], fx: Fx, f: Formats): Omit<Stored, "n">[] {
  return lines.map((l, i) => {
    const given = (amount(l.debit) || amount(l.credit)) as number;
    const side = amount(l.debit) ? "debit" : "credit";
    const own = fx && !l.home ? fx : null;
    const value = own ? (l.value ?? convert(given, own.rate, own.currency, f.currency)) : given;
    if (value === 0) throw new KernelError(`Line ${i + 1}: the amount is too small to convert at this rate.`);
    return { account: l.accountId, debit: side === "debit" ? value : 0, credit: side === "credit" ? value : 0, memo: (l.memo ?? "").trim(), amount: own ? given : null, currency: own?.currency ?? null, tags: l.tags ?? [] };
  });
}

async function writeLines(tx: Tx, w: Who, journal: string, lines: Omit<Stored, "n">[], from = 1) {
  for (const [i, l] of lines.entries())
    await tx.unsafe(`insert into ${S(w)}.book_lines (journal, n, account, debit, credit, memo, amount, currency, tags) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[])`, [
      journal, from + i, l.account, l.debit, l.credit, l.memo, l.amount, l.currency, l.tags,
    ] as never[]);
}

const linesOf = async (tx: Tx, w: Who, journal: string) =>
  [...(await tx.unsafe<Stored[]>(`select n, account, debit, credit, memo, amount, currency, tags from ${S(w)}.book_lines where journal = $1 order by n`, [journal]))];

const journalOf = async (tx: Tx, w: Who, id: string) => {
  const [j] = await tx.unsafe<JournalRow[]>(`select id, kind, status, number, date, memo, currency, rate::text as rate, reverses, reversed_by, source from ${S(w)}.book_journals where id = $1 for update`, [id]);
  if (!j) throw new KernelError("That journal doesn't exist.");
  return j;
};

export async function isClosed(tx: Tx, w: Who, date: string): Promise<boolean> {
  const [p] = await tx.unsafe<{ closed_at: Date | null }[]>(`select closed_at from ${S(w)}.book_periods where month = $1`, [monthOf(date)]);
  return !!p?.closed_at;
}

const monthName = (d: string) => new Date(`${monthOf(d)}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

async function mustBeOpen(tx: Tx, w: Who, date: string) {
  if (await isClosed(tx, w, date)) throw new KernelError(`${monthName(date)} is closed, so nothing can be posted into it.`);
}

// The next number of a kind's series for the financial year of a date, taken under a lock until the transaction ends.
// A series takes the company's prefix for its kind when it starts, and keeps it all year.
async function takeNumber(tx: Tx, w: Who, c: Ctx, kind: string, date: string) {
  const yearStart = c.formats.yearStart;
  const year = yearOf(date, yearStart);
  const [set] = await tx.unsafe<{ prefixes: Record<string, string> }[]>(`select prefixes from ${S(w)}.book_settings`);
  const prefix = set?.prefixes?.[kind] || PREFIXES[kind] || "JV";
  await tx.unsafe(`insert into ${S(w)}.book_series (kind, year, prefix) values ($1, $2, $3) on conflict do nothing`, [kind, year, prefix]);
  const [s] = await tx.unsafe<{ prefix: string; next: number }[]>(`select prefix, next from ${S(w)}.book_series where kind = $1 and year = $2 for update`, [kind, year]);
  const number = `${s!.prefix}/${yearLabel(year, yearStart)}/${String(s!.next).padStart(4, "0")}`;
  if (number.length > 16) throw new KernelError(`${number} is longer than the 16 characters a number may have.`);
  await tx.unsafe(`update ${S(w)}.book_series set next = next + 1 where kind = $1 and year = $2`, [kind, year]);
  return { number, year };
}

// A draft journal, new or changed. It takes no number and moves no balance.
export async function saveDraft(tx: Tx, w: Who, input: JournalInput & { id?: string }): Promise<{ id: string }> {
  await mustPost(tx, w);
  const c = await ctxOf(tx, w);
  if (!isDay(input.date)) throw new KernelError("Date is required.");
  const fx = fxOf(input, c.formats);
  await checkLines(tx, w, input.lines, fx?.currency ?? c.formats.currency);
  const lines = toStored(input.lines, fx, c.formats);
  let id = input.id;
  if (id) {
    const j = await journalOf(tx, w, id);
    if (j.status !== "draft") throw new KernelError("A posted journal never changes. To correct it, reverse it.");
    await tx.unsafe(`delete from ${S(w)}.book_lines where journal = $1`, [id]);
    await tx.unsafe(`update ${S(w)}.book_journals set date = $2, memo = $3, currency = $4, rate = $5 where id = $1`, [id, input.date, (input.memo ?? "").trim(), fx?.currency ?? null, fx?.rate ?? null]);
  } else {
    const [made] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.book_journals (date, memo, currency, rate, created_by) values ($1, $2, $3, $4, $5) returning id`, [
      input.date, (input.memo ?? "").trim(), fx?.currency ?? null, fx?.rate ?? null, w.person,
    ]);
    id = made!.id;
  }
  await writeLines(tx, w, id, lines);
  return { id };
}

export async function deleteDraft(tx: Tx, w: Who, id: string): Promise<{ id: string }> {
  await mustPost(tx, w);
  const j = await journalOf(tx, w, id);
  if (j.status !== "draft") throw new KernelError("A posted journal is never removed. To correct it, reverse it.");
  await tx.unsafe(`delete from ${S(w)}.book_lines where journal = $1`, [id]);
  await tx.unsafe(`delete from ${S(w)}.book_journals where id = $1`, [id]);
  return { id };
}

const sum = (lines: { debit: number; credit: number }[], side: "debit" | "credit") => lines.reduce((n, l) => n + Number(l[side]), 0);

// Debits equal credits. In another currency: as given first, then in the company's, where a difference of at most one
// minor unit a converted line is rounding, put on the exchange rounding account.
async function balance(tx: Tx, w: Who, c: Ctx, j: JournalRow, lines: Stored[]) {
  const f = c.formats;
  if (j.currency) {
    const given = lines.filter((l) => l.amount !== null);
    const d = given.reduce((n, l) => n + (Number(l.debit) ? Number(l.amount) : 0), 0);
    const cr = given.reduce((n, l) => n + (Number(l.credit) ? Number(l.amount) : 0), 0);
    if (d !== cr) throw new KernelError(`Debits and credits must be equal: debits ${money(d, j.currency, f)}, credits ${money(cr, j.currency, f)}.`);
    const diff = sum(lines, "debit") - sum(lines, "credit");
    if (diff !== 0 && Math.abs(diff) <= given.length) {
      const [acc] = await tx.unsafe<{ id: string; active: boolean }[]>(`select id, active from ${S(w)}.book_accounts where role = 'fx_rounding'`);
      if (!acc?.active)
        throw new KernelError(`After converting from ${j.currency}, debits and credits differ by ${money(Math.abs(diff), f.currency, f)}, and there's no exchange rounding account to put it on.`);
      const line = { account: acc.id, debit: diff < 0 ? -diff : 0, credit: diff > 0 ? diff : 0, memo: "Exchange rounding", amount: null, currency: null, tags: [] };
      await writeLines(tx, w, j.id, [line], lines.length + 1);
      lines.push({ n: lines.length + 1, ...line });
    }
  }
  const debits = sum(lines, "debit");
  const credits = sum(lines, "credit");
  if (debits !== credits) throw new KernelError(`Debits and credits must be equal: debits ${money(debits, f.currency, f)}, credits ${money(credits, f.currency, f)}.`);
  return debits;
}

async function postIn(tx: Tx, w: Who, c: Ctx, id: string): Promise<{ id: string; number: string }> {
  const j = await journalOf(tx, w, id);
  if (j.status !== "draft") throw new KernelError(`${j.number} is already posted.`);
  const lines = await linesOf(tx, w, id);
  await checkLines(tx, w, lines.map((l) => ({ accountId: l.account, debit: Number(l.debit), credit: Number(l.credit) })), c.formats.currency);
  const debits = await balance(tx, w, c, j, lines);
  await mustBeOpen(tx, w, j.date);
  const { number, year } = await takeNumber(tx, w, c, j.kind, j.date);
  await tx.unsafe(`update ${S(w)}.book_journals set status = 'posted', number = $2, year = $3, posted_by = $4, posted_at = $5 where id = $1`, [id, number, year, w.person, c.now.toISOString()]);
  await logEvent(tx, w.company, {
    at: c.now,
    who: w.person,
    event: "journal.posted",
    details: { number, date: j.date, amount: debits, memo: j.memo, lines: lines.length, ...(j.currency ? { currency: j.currency, rate: j.rate } : {}) },
  });
  return { id, number };
}

export async function postJournal(tx: Tx, w: Who, id: string): Promise<{ id: string; number: string }> {
  await mustPost(tx, w);
  return postIn(tx, w, await ctxOf(tx, w), id);
}

// A journal written and posted at once.
export async function postNew(tx: Tx, w: Who, input: JournalInput): Promise<{ id: string; number: string }> {
  const { id } = await saveDraft(tx, w, input);
  return postIn(tx, w, await ctxOf(tx, w), id);
}

// A journal Bike writes itself for a document or a payment: made and posted at once, numbered from its kind's series.
// Lines on the same account and side are added together; the kernel checks it like any other. The caller has checked
// who may do this (mustPost) and runs it in its own transaction.
export async function postGenerated(
  tx: Tx,
  w: Who,
  input: { kind: string; date: string; memo: string; source?: unknown; currency?: string; rate?: string; lines: LineInput[] },
): Promise<{ id: string; number: string }> {
  const c = await ctxOf(tx, w);
  if (!isDay(input.date)) throw new KernelError("Date is required.");
  const merged = new Map<string, LineInput>();
  for (const l of input.lines) {
    if (!l.debit && !l.credit) continue;
    const key = `${l.accountId}:${l.debit ? "d" : "c"}:${(l.tags ?? []).join(",")}:${l.home ? "h" : ""}:${l.value === undefined ? "" : "v"}`;
    const had = merged.get(key);
    const value = had?.value === undefined ? undefined : had.value + (l.value ?? 0);
    merged.set(key, had ? { ...had, debit: (had.debit ?? 0) + (l.debit ?? 0), credit: (had.credit ?? 0) + (l.credit ?? 0), value } : { ...l });
  }
  const fx = fxOf(input, c.formats);
  const list = [...merged.values()];
  await checkLines(tx, w, list, fx?.currency ?? c.formats.currency);
  const [made] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.book_journals (kind, date, memo, currency, rate, source, created_by) values ($1, $2, $3, $4, $5, $6, $7) returning id`, [
    input.kind, input.date, input.memo, fx?.currency ?? null, fx?.rate ?? null, input.source === undefined ? null : tx.json(input.source as never), w.person,
  ] as never[]);
  await writeLines(tx, w, made!.id, toStored(list, fx, c.formats));
  return postIn(tx, w, c, made!.id);
}

// A wrong journal is reversed, once, by an equal and opposite one dated in an open month (today unless given).
export async function reverseJournal(tx: Tx, w: Who, id: string, on?: string): Promise<{ id: string; number: string }> {
  await mustPost(tx, w);
  const c = await ctxOf(tx, w);
  const j = await journalOf(tx, w, id);
  if (j.status !== "posted") throw new KernelError("Only a posted journal is reversed. A draft is changed or removed.");
  if (j.reversed_by) throw new KernelError(`${j.number} is already reversed.`);
  if (j.reverses) throw new KernelError(`${j.number} reverses another journal, so it can't be reversed.`);
  const date = on ?? c.today;
  if (!isDay(date)) throw new KernelError("Date is required.");
  if (date < j.date) throw new KernelError(`A reversal can't be dated before ${j.number} itself.`);
  const lines = await linesOf(tx, w, id);
  const [made] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.book_journals (kind, date, memo, currency, rate, reverses, source, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`, [
    j.kind, date, `Reverses ${j.number}`, j.currency, j.rate, j.id, j.source === null ? null : tx.json(j.source as never), w.person,
  ] as never[]);
  await writeLines(tx, w, made!.id, lines.map((l) => ({ ...l, debit: Number(l.credit), credit: Number(l.debit) })));
  const posted = await postIn(tx, w, c, made!.id);
  await tx.unsafe(`update ${S(w)}.book_journals set reversed_by = $2 where id = $1`, [id, made!.id]);
  await logEvent(tx, w.company, { at: c.now, who: w.person, event: "journal.reversed", details: { number: j.number, by: posted.number, date } });
  return posted;
}

// A month closed: nothing more is posted into it. An accountant or admin closes it; only an admin reopens it.
export async function closePeriod(tx: Tx, w: Who, month: string): Promise<{ month: string }> {
  await mustPost(tx, w);
  const c = await ctxOf(tx, w);
  const first = `${month}-01`;
  if (!/^\d{4}-\d{2}$/.test(month) || !isDay(first)) throw new KernelError("Pick a month.");
  if (await isClosed(tx, w, first)) throw new KernelError(`${monthName(first)} is already closed.`);
  const [drafts] = await tx.unsafe<{ n: number }[]>(`select count(*)::int as n from ${S(w)}.book_journals where status = 'draft' and date_trunc('month', date) = $1::date`, [first]);
  if (drafts!.n) throw new KernelError(`${monthName(first)} has ${drafts!.n === 1 ? "a draft" : `${drafts!.n} drafts`} still to post or remove.`);
  await tx.unsafe(`insert into ${S(w)}.book_periods (month, closed_at, closed_by) values ($1, $2, $3) on conflict (month) do update set closed_at = excluded.closed_at, closed_by = excluded.closed_by`, [
    first, c.now.toISOString(), w.person,
  ]);
  await logEvent(tx, w.company, { at: c.now, who: w.person, event: "period.closed", details: { month: monthName(first) } });
  return { month };
}

export async function reopenPeriod(tx: Tx, w: Who, month: string, why: string): Promise<{ month: string }> {
  await mustAdmin(tx, w);
  const first = `${month}-01`;
  if (!why?.trim()) throw new KernelError("Say why the month is reopened; it goes in the Audit log.");
  if (!/^\d{4}-\d{2}$/.test(month) || !isDay(first)) throw new KernelError("Pick a month.");
  if (!(await isClosed(tx, w, first))) throw new KernelError(`${monthName(first)} is open.`);
  await tx.unsafe(`update ${S(w)}.book_periods set closed_at = null, closed_by = null where month = $1`, [first]);
  await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, event: "period.reopened", details: { month: monthName(first), why: why.trim() } });
  return { month };
}
