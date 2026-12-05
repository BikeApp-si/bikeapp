import { and, asc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { bookAccounts, bookDocumentLines, bookDocuments, bookJournals, bookLines, bookParties } from "@/db/schema";
import { record } from "../audit";
import { KernelError, startWork, type KernelCtx } from "../context";
import { atomic, type Tx } from "../tx";
import { mustAdmin, mustRead } from "./access";
import { isDay, yearLabel, yearSpan } from "./dates";
import { postGenerated } from "./journals";

// Statements and tax figures (0.7, A5), worked out by the kernel from posted entries only. The AI never computes one.
//   - the statement of profit and loss for a span, and the balance sheet on a day, in Schedule III's order, each
//     account under its heading (an account's heading is "Section › Line", e.g. "Current assets › Trade receivables");
//   - GSTR-1's figures for a span (B2B invoices, B2C by place and rate, credit notes, the HSN summary) and GSTR-3B's
//     (outward tax, input tax credit, what's left to pay); no filing, which is a connection and stays out;
//   - TDS deducted by section;
//   - the year-end close, which carries the year's profit to reserves.

type Sum = { id: string; code: string; name: string; kind: string; grp: string; net: number };

// Each account's posted debits less credits in a span; the year-end close is left out of the P&L (it empties it).
async function sums(tx: Tx, opts: { from?: string; to: string; withoutClose?: boolean }): Promise<Sum[]> {
  const rows = await tx
    .select({ id: bookAccounts.id, code: bookAccounts.code, name: bookAccounts.name, kind: bookAccounts.kind, grp: bookAccounts.grp, net: sql<string>`coalesce(sum(${bookLines.debit} - ${bookLines.credit}), 0)` })
    .from(bookLines)
    .innerJoin(bookJournals, eq(bookJournals.id, bookLines.journalId))
    .innerJoin(bookAccounts, eq(bookAccounts.id, bookLines.accountId))
    .where(and(eq(bookJournals.status, "posted"), lte(bookJournals.date, opts.to), opts.from ? gte(bookJournals.date, opts.from) : undefined, opts.withoutClose ? ne(bookJournals.kind, "year_close") : undefined))
    .groupBy(bookAccounts.id)
    .orderBy(asc(bookAccounts.code));
  return rows.map((r) => ({ ...r, net: Number(r.net) }));
}

export type StatementLine = { heading: string; accounts: { id: string; code: string; name: string; amount: number }[]; amount: number };
export type StatementSection = { title: string; lines: StatementLine[]; amount: number };

const split = (grp: string) => {
  const [section, line] = grp.split(" › ");
  return { section: section!.trim(), line: (line ?? section)!.trim() };
};

function sectionsOf(rows: { s: Sum; amount: number }[], order: string[], bySection: (s: Sum) => string, byLine: (s: Sum) => string): StatementSection[] {
  const out = new Map<string, Map<string, StatementLine>>();
  for (const { s, amount } of rows) {
    if (!amount) continue;
    const sec = bySection(s);
    const line = byLine(s);
    const lines = out.get(sec) ?? new Map();
    const l = lines.get(line) ?? { heading: line, accounts: [], amount: 0 };
    l.accounts.push({ id: s.id, code: s.code, name: s.name, amount });
    l.amount += amount;
    lines.set(line, l);
    out.set(sec, lines);
  }
  const rank = (t: string) => (order.indexOf(t) < 0 ? order.length : order.indexOf(t));
  return [...out.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]))
    .map(([title, lines]) => ({ title, lines: [...lines.values()], amount: [...lines.values()].reduce((n, l) => n + l.amount, 0) }));
}

// Schedule III, Part II: income, then expenses, then the profit (a loss is below zero).
export async function profitAndLoss(tx: Tx, ctx: KernelCtx, span: { from: string; to: string }) {
  await mustRead(tx, ctx);
  if (!isDay(span.from) || !isDay(span.to) || span.from > span.to) throw new KernelError("Pick a span: From on or before To.");
  const all = await sums(tx, { ...span, withoutClose: true });
  const income = sectionsOf(all.filter((s) => s.kind === "income").map((s) => ({ s, amount: -s.net })), ["Revenue from operations", "Other income"], () => "Income", (s) => split(s.grp).line);
  const expenses = sectionsOf(all.filter((s) => s.kind === "expense").map((s) => ({ s, amount: s.net })), [], () => "Expenses", (s) => split(s.grp).line);
  const totalIncome = income.reduce((n, x) => n + x.amount, 0);
  const totalExpenses = expenses.reduce((n, x) => n + x.amount, 0);
  return { span, income: income[0] ?? null, expenses: expenses[0] ?? null, totalIncome, totalExpenses, profit: totalIncome - totalExpenses };
}

// Schedule III, Part I, on a day: equity and liabilities, then assets. The profit not yet carried to reserves (since the
// last year-end close) shows under Reserves and surplus, so the two sides are always equal.
export async function balanceSheet(tx: Tx, ctx: KernelCtx, on: string) {
  await mustRead(tx, ctx);
  if (!isDay(on)) throw new KernelError("Pick a day.");
  const all = await sums(tx, { to: on });
  const unclosed = -all.filter((s) => s.kind === "income" || s.kind === "expense").reduce((n, s) => n + s.net, 0);
  const sideRows = (kinds: string[], sign: number) => all.filter((s) => kinds.includes(s.kind)).map((s) => ({ s, amount: sign * s.net }));
  const equityAndLiabilities = sectionsOf(sideRows(["equity", "liability"], -1), ["Shareholders' funds", "Non-current liabilities", "Current liabilities"], (s) => split(s.grp).section, (s) => split(s.grp).line);
  if (unclosed) {
    let funds = equityAndLiabilities.find((x) => x.title === "Shareholders' funds");
    if (!funds) equityAndLiabilities.unshift((funds = { title: "Shareholders' funds", lines: [], amount: 0 }));
    let reserves = funds.lines.find((l) => l.heading === "Reserves and surplus");
    if (!reserves) funds.lines.push((reserves = { heading: "Reserves and surplus", accounts: [], amount: 0 }));
    reserves.accounts.push({ id: "profit", code: "", name: "Profit not yet carried to reserves", amount: unclosed });
    reserves.amount += unclosed;
    funds.amount += unclosed;
  }
  const assets = sectionsOf(sideRows(["asset"], 1), ["Non-current assets", "Current assets"], (s) => split(s.grp).section, (s) => split(s.grp).line);
  const total = (xs: StatementSection[]) => xs.reduce((n, x) => n + x.amount, 0);
  return { on, equityAndLiabilities, assets, totalEquityAndLiabilities: total(equityAndLiabilities), totalAssets: total(assets) };
}

// ── GST ──────────────────────────────────────────────────────────────────────────────────────────────────────────

type Doc = typeof bookDocuments.$inferSelect & { gstin: string; party: string };

async function postedDocs(tx: Tx, kinds: string[], span: { from: string; to: string }): Promise<Doc[]> {
  const rows = await tx
    .select({ d: bookDocuments, gstin: bookParties.gstin, party: bookParties.name })
    .from(bookDocuments)
    .innerJoin(bookParties, eq(bookParties.id, bookDocuments.partyId))
    .where(and(eq(bookDocuments.status, "posted"), inArray(bookDocuments.kind, kinds), gte(bookDocuments.date, span.from), lte(bookDocuments.date, span.to)))
    .orderBy(asc(bookDocuments.date), asc(bookDocuments.number));
  return rows.map((r) => ({ ...r.d, gstin: r.gstin, party: r.party }));
}

type Taxes = { taxable: number; igst: number; cgst: number; sgst: number };
const zero = (): Taxes => ({ taxable: 0, igst: 0, cgst: 0, sgst: 0 });
const add = (a: Taxes, b: Taxes, sign = 1) => ({ taxable: a.taxable + sign * b.taxable, igst: a.igst + sign * b.igst, cgst: a.cgst + sign * b.cgst, sgst: a.sgst + sign * b.sgst });

export async function gstr1(tx: Tx, ctx: KernelCtx, span: { from: string; to: string }) {
  await mustRead(tx, ctx);
  const docs = await postedDocs(tx, ["invoice", "credit_note"], span);
  const ids = docs.map((d) => d.id);
  const lines = ids.length ? await tx.select().from(bookDocumentLines).where(inArray(bookDocumentLines.documentId, ids)).orderBy(asc(bookDocumentLines.seq)) : [];
  const byDoc = new Map<string, typeof lines>();
  for (const l of lines) byDoc.set(l.documentId, [...(byDoc.get(l.documentId) ?? []), l]);
  const numbers = new Map(docs.map((d) => [d.id, d.number]));
  // Each document's lines by GST rate, as GSTR-1 asks.
  const byRate = (d: Doc) => {
    const m = new Map<number, Taxes>();
    for (const l of byDoc.get(d.id) ?? []) m.set(l.gstRate, add(m.get(l.gstRate) ?? zero(), l));
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([rate, t]) => ({ rate, ...t }));
  };
  const b2b = docs.filter((d) => d.kind === "invoice" && d.gstin).flatMap((d) => byRate(d).map((r) => ({ gstin: d.gstin, party: d.party, number: d.number!, date: d.date, value: d.total, placeOfSupply: d.placeOfSupply, ...r })));
  // B2C, summed by place of supply and rate (large inter-state B2C invoices are listed alike in 0.7).
  const b2c = new Map<string, { placeOfSupply: string; rate: number } & Taxes>();
  for (const d of docs.filter((x) => !x.gstin)) {
    const sign = d.kind === "credit_note" ? -1 : 1;
    for (const r of byRate(d)) {
      const key = `${d.placeOfSupply}:${r.rate}`;
      const had = b2c.get(key) ?? { placeOfSupply: d.placeOfSupply, rate: r.rate, ...zero() };
      b2c.set(key, { ...had, ...add(had, r, sign) });
    }
  }
  const notes = docs.filter((d) => d.kind === "credit_note" && d.gstin).flatMap((d) => byRate(d).map((r) => ({ gstin: d.gstin, party: d.party, number: d.number!, date: d.date, against: d.againstId ? (numbers.get(d.againstId) ?? null) : null, value: d.total, placeOfSupply: d.placeOfSupply, ...r })));
  const hsn = new Map<string, { hsn: string; rate: number; quantity: number } & Taxes>();
  for (const d of docs) {
    const sign = d.kind === "credit_note" ? -1 : 1;
    for (const l of byDoc.get(d.id) ?? []) {
      const key = `${l.hsn}:${l.gstRate}`;
      const had = hsn.get(key) ?? { hsn: l.hsn, rate: l.gstRate, quantity: 0, ...zero() };
      hsn.set(key, { ...had, ...add(had, l, sign), quantity: had.quantity + sign * Number(l.quantity) });
    }
  }
  return { span, b2b, b2c: [...b2c.values()].sort((a, b) => a.placeOfSupply.localeCompare(b.placeOfSupply) || a.rate - b.rate), notes, hsn: [...hsn.values()].sort((a, b) => a.hsn.localeCompare(b.hsn) || a.rate - b.rate) };
}

export async function gstr3b(tx: Tx, ctx: KernelCtx, span: { from: string; to: string }) {
  await mustRead(tx, ctx);
  const total = (docs: Doc[]) => docs.reduce((t, d) => add(t, d, d.kind === "credit_note" || d.kind === "debit_note" ? -1 : 1), zero());
  const outward = total(await postedDocs(tx, ["invoice", "credit_note"], span));
  const itc = total(await postedDocs(tx, ["bill", "debit_note"], span));
  const net = { igst: outward.igst - itc.igst, cgst: outward.cgst - itc.cgst, sgst: outward.sgst - itc.sgst };
  return { span, outward, itc: { igst: itc.igst, cgst: itc.cgst, sgst: itc.sgst }, net };
}

// TDS deducted on bills (less debit notes) in a span, by section and supplier.
export async function tdsSummary(tx: Tx, ctx: KernelCtx, span: { from: string; to: string }) {
  await mustRead(tx, ctx);
  const docs = (await postedDocs(tx, ["bill", "debit_note"], span)).filter((d) => d.tds);
  const out = new Map<string, { section: string; party: string; pan: string; taxable: number; tds: number }>();
  const pans = new Map((await tx.select({ id: bookParties.id, pan: bookParties.pan }).from(bookParties)).map((p) => [p.id, p.pan]));
  for (const d of docs) {
    const sign = d.kind === "debit_note" ? -1 : 1;
    const key = `${d.tdsSection}:${d.partyId}`;
    const had = out.get(key) ?? { section: d.tdsSection, party: d.party, pan: pans.get(d.partyId) ?? "", taxable: 0, tds: 0 };
    out.set(key, { ...had, taxable: had.taxable + sign * d.taxable, tds: had.tds + sign * d.tds });
  }
  return { span, rows: [...out.values()].sort((a, b) => a.section.localeCompare(b.section) || a.party.localeCompare(b.party)) };
}

// ── The year-end close ──────────────────────────────────────────────────────────────────────────────────────────

// Carries a financial year's profit to reserves: one journal on its last day that empties every income and expense
// account into Reserves and surplus. Admins only, once a year (reversing it allows another).
export async function closeYear(tx: Tx, ctx: KernelCtx, year: number) {
  return atomic(tx, async (tx) => {
    const w = await startWork(tx, ctx);
    await mustAdmin(tx, ctx);
    const yearStart = w.loaded.formats.yearStart;
    if (!Number.isInteger(year)) throw new KernelError("Pick a year.");
    const { from, to } = yearSpan(year, yearStart);
    if (to >= w.today) throw new KernelError(`The year ${yearLabel(year, yearStart)} hasn't ended yet.`);
    const [done] = await tx
      .select({ number: bookJournals.number })
      .from(bookJournals)
      .where(and(eq(bookJournals.kind, "year_close"), eq(bookJournals.date, to), eq(bookJournals.status, "posted"), isNull(bookJournals.reversedBy), isNull(bookJournals.reverses)));
    if (done) throw new KernelError(`The year ${yearLabel(year, yearStart)} is already closed, by ${done.number}.`);
    const all = (await sums(tx, { from, to })).filter((s) => (s.kind === "income" || s.kind === "expense") && s.net);
    if (!all.length) throw new KernelError(`Nothing was posted to income or expenses in ${yearLabel(year, yearStart)}.`);
    const [reserves] = await tx.select({ id: bookAccounts.id }).from(bookAccounts).where(eq(bookAccounts.taxRole, "reserves"));
    const lines = all.map((s) => (s.net > 0 ? { accountId: s.id, credit: s.net } : { accountId: s.id, debit: -s.net }));
    const profit = -all.reduce((n, s) => n + s.net, 0);
    lines.push(profit > 0 ? { accountId: reserves!.id, credit: profit } : { accountId: reserves!.id, debit: -profit });
    const posted = await postGenerated(w, { kind: "year_close", date: to, memo: `Year-end close ${yearLabel(year, yearStart)}: profit to reserves`, sourceId: crypto.randomUUID(), lines });
    await record(tx, ctx, { who: ctx.actor.email, event: "year.closed", details: { year: yearLabel(year, yearStart), profit, number: posted.number }, at: w.now });
    return { ...posted, profit };
  });
}

// The financial years already closed (a close not reversed), by the year they start in.
export async function closedYears(tx: Tx, ctx: KernelCtx, yearStart: number) {
  await mustRead(tx, ctx);
  const closes = await tx
    .select({ date: bookJournals.date })
    .from(bookJournals)
    .where(and(eq(bookJournals.kind, "year_close"), eq(bookJournals.status, "posted"), isNull(bookJournals.reversedBy), isNull(bookJournals.reverses)));
  return closes.map((c) => Number(c.date.slice(0, 4)) - (yearStart === 1 ? 0 : 1));
}
