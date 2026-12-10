// Statements and tax figures (Bike 1's server/kernel/books/statements.ts, 0.7 A5), worked out by the kernel from posted
// entries only; the AI never computes one. Nothing here knows a country's law: headings come from the chart (an
// account's heading is "Section › Line", e.g. "Current assets › Trade receivables"), the tax parts and return boxes
// from the company's country pack, and the tax on each journal line from its tag ("sale:cgst").
//   - the statement of profit and loss for a span, and the balance sheet on a day;
//   - the tax return's figures for a span (India: GSTR-3B), from the tagged lines;
//   - the sales detail for a span (India: GSTR-1's B2B invoices, B2C by place and rate, credit notes, the item codes);
//   - what was withheld from suppliers, by section and supplier (India: TDS);
//   - the year-end close, which carries a finished year's profit to reserves, once.
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { companyFormats } from "../kernel/settings.ts";
import { dayIn } from "../lib/format.ts";
import { mustAdmin, mustRead, S, type Tx, type Who } from "./access.ts";
import { isDay, yearLabel, yearOf, yearSpan } from "./dates.ts";
import { postGenerated, type LineInput } from "./journals.ts";
import { convert } from "./money.ts";
import type { Pack } from "./packs/format.ts";
import { setOff, setOffRule } from "./setoff.ts";
import { booksSetup } from "./setup.ts";

export type Span = { from: string; to: string };

type Sum = { id: string; code: string; name: string; kind: string; grp: string; net: number };

// Each account's posted debits less credits up to a day (and from one); the year-end close is left out of the profit
// and loss, which it empties.
async function sums(tx: Tx, w: Who, opts: { from?: string; to: string; withoutClose?: boolean }): Promise<Sum[]> {
  const rows = await tx.unsafe<Sum[]>(
    `select a.id, a.code, a.name, a.kind, a.grp, coalesce(sum(l.debit - l.credit), 0)::float8 as net
     from ${S(w)}.book_lines l join ${S(w)}.book_journals j on j.id = l.journal join ${S(w)}.book_accounts a on a.id = l.account
     where j.status = 'posted' and j.date <= $1 and ($2::date is null or j.date >= $2::date) and (not $3::boolean or j.kind <> 'year_close')
     group by a.id order by a.code`,
    [opts.to, opts.from ?? null, !!opts.withoutClose],
  );
  return [...rows];
}

function mustSpan(span: Span) {
  if (!isDay(span?.from) || !isDay(span?.to) || span.from > span.to) throw new KernelError("Pick a span: From on or before To.");
}

export type StatementLine = { heading: string; accounts: { id: string; code: string; name: string; amount: number }[]; amount: number };
export type StatementSection = { title: string; lines: StatementLine[]; amount: number };

// "Current assets › Trade receivables" is section and line; a heading with no section is its own line.
const split = (grp: string) => {
  const [section, line] = grp.split("›").map((s) => s.trim());
  return { section: section!, line: line ?? section! };
};

// Accounts under their headings, in the chart's order; sections ranked by rank, then as they first come.
function sectionsOf(rows: { s: Sum; amount: number }[], bySection: (s: Sum) => string, byLine: (s: Sum) => string, rank: (title: string, kinds: Set<string>) => number = () => 0): StatementSection[] {
  const out = new Map<string, { kinds: Set<string>; lines: Map<string, StatementLine> }>();
  for (const { s, amount } of rows) {
    if (!amount) continue;
    const sec = bySection(s);
    const had = out.get(sec) ?? { kinds: new Set<string>(), lines: new Map<string, StatementLine>() };
    const l = had.lines.get(byLine(s)) ?? { heading: byLine(s), accounts: [], amount: 0 };
    l.accounts.push({ id: s.id, code: s.code, name: s.name, amount });
    l.amount += amount;
    had.lines.set(l.heading, l);
    had.kinds.add(s.kind);
    out.set(sec, had);
  }
  return [...out.entries()]
    .map(([title, x], i) => ({ i, r: rank(title, x.kinds), section: { title, lines: [...x.lines.values()], amount: [...x.lines.values()].reduce((n, l) => n + l.amount, 0) } }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.section);
}

// The balance sheet's order on each side: equity first, then what's non-current, then what's current.
const sideRank = (title: string, kinds: Set<string>) => (kinds.has("equity") ? 0 : /^non-current/i.test(title) ? 1 : 2);

// Income, then expenses, each under its line's heading, and the profit (a loss is below zero).
export async function profitAndLoss(tx: Tx, w: Who, span: Span) {
  await mustRead(tx, w);
  mustSpan(span);
  const all = await sums(tx, w, { ...span, withoutClose: true });
  const income = sectionsOf(all.filter((s) => s.kind === "income").map((s) => ({ s, amount: -s.net })), () => "Income", (s) => split(s.grp).line);
  const expenses = sectionsOf(all.filter((s) => s.kind === "expense").map((s) => ({ s, amount: s.net })), () => "Expenses", (s) => split(s.grp).line);
  const totalIncome = income.reduce((n, x) => n + x.amount, 0);
  const totalExpenses = expenses.reduce((n, x) => n + x.amount, 0);
  return { span, income: income[0] ?? null, expenses: expenses[0] ?? null, totalIncome, totalExpenses, profit: totalIncome - totalExpenses };
}

// On a day: equity and liabilities, then assets. The profit not yet carried to reserves (since the last year-end
// close) shows under the reserves account's heading, so the two sides are always equal.
export async function balanceSheet(tx: Tx, w: Who, on: string) {
  await mustRead(tx, w);
  if (!isDay(on)) throw new KernelError("Pick a day.");
  const all = await sums(tx, w, { to: on });
  const unclosed = -all.filter((s) => s.kind === "income" || s.kind === "expense").reduce((n, s) => n + s.net, 0);
  const sideRows = (kinds: string[], sign: number) => all.filter((s) => kinds.includes(s.kind)).map((s) => ({ s, amount: sign * s.net }));
  const bySection = (s: Sum) => split(s.grp).section;
  const byLine = (s: Sum) => split(s.grp).line;
  const equityAndLiabilities = sectionsOf(sideRows(["equity", "liability"], -1), bySection, byLine, sideRank);
  if (unclosed) {
    const [r] = await tx.unsafe<{ grp: string }[]>(`select grp from ${S(w)}.book_accounts where role = 'reserves'`);
    const at = split(r?.grp ?? "Equity › Retained earnings");
    let funds = equityAndLiabilities.find((x) => x.title === at.section);
    if (!funds) equityAndLiabilities.unshift((funds = { title: at.section, lines: [], amount: 0 }));
    let reserves = funds.lines.find((l) => l.heading === at.line);
    if (!reserves) funds.lines.push((reserves = { heading: at.line, accounts: [], amount: 0 }));
    reserves.accounts.push({ id: "profit", code: "", name: "Profit not yet carried to reserves", amount: unclosed });
    reserves.amount += unclosed;
    funds.amount += unclosed;
  }
  const assets = sectionsOf(sideRows(["asset"], 1), bySection, byLine, sideRank);
  const total = (xs: StatementSection[]) => xs.reduce((n, x) => n + x.amount, 0);
  return { on, equityAndLiabilities, assets, totalEquityAndLiabilities: total(equityAndLiabilities), totalAssets: total(assets) };
}

// ── Tax ─────────────────────────────────────────────────────────────────────────────────────────────────────────

// The parts of the pack's tax, once each ({ name: "CGST", tag: "cgst" }), as the split names them.
export function taxParts(pack: Pack): { name: string; tag: string }[] {
  const seen = new Map<string, string>();
  for (const s of pack.tax.split) for (const p of s.parts) if (!seen.has(p.tag)) seen.set(p.tag, p.name);
  return [...seen.entries()].map(([tag, name]) => ({ name, tag }));
}

type Parts = Record<string, number>;
// A row's taxable value and each part of the tax, by its tag ({ taxable, cgst, sgst, igst }).
export type Figures = { taxable: number } & Parts;
const zero = (tags: string[]): Parts => Object.fromEntries(tags.map((t) => [t, 0]));
const plus = (a: Parts, b: Parts, sign = 1): Parts => Object.fromEntries(Object.keys(a).map((k) => [k, a[k]! + sign * (b[k] ?? 0)]));

// The tax return's figures for a span (India: GSTR-3B): the tax on sales and on purchases, each part summed from the
// posted lines tagged with it, each part's tax less its own credit (net, before any set-off), the tax to pay once the
// credit is set off as the pack's rule says (paid, books/setoff.ts; India's GSTR-3B table 6.1), and each of the
// pack's return boxes. A credit or debit note's
// lines go the other way, so it counts against. taxable: what was sold, less credit notes.
export async function taxReturn(tx: Tx, w: Who, span: Span) {
  await mustRead(tx, w);
  mustSpan(span);
  const b = await booksSetup(tx, w);
  const tags = taxParts(b.packed).map((p) => p.tag);
  const rows = await tx.unsafe<{ tag: string; net: number }[]>(
    `select t.tag, sum(l.credit - l.debit)::float8 as net
     from ${S(w)}.book_lines l join ${S(w)}.book_journals j on j.id = l.journal cross join unnest(l.tags) as t(tag)
     where j.status = 'posted' and j.date >= $1 and j.date <= $2 group by t.tag`,
    [span.from, span.to],
  );
  const net = new Map(rows.map((r) => [r.tag, r.net]));
  const onSide = (side: "sale" | "purchase", tag: string) => (side === "sale" ? 1 : -1) * (net.get(`${side}:${tag}`) ?? 0) || 0;
  const docs = await postedDocs(tx, w, ["invoice", "credit_note"], span);
  const taxable = docs.reduce((n, d) => n + (d.kind === "credit_note" ? -1 : 1) * home(d, d.taxable, b.currency), 0);
  const outward: Figures = { taxable, ...Object.fromEntries(tags.map((t) => [t, onSide("sale", t)])) };
  const itc = Object.fromEntries(tags.map((t) => [t, onSide("purchase", t)]));
  const left = Object.fromEntries(tags.map((t) => [t, outward[t]! - itc[t]!]));
  const ret = b.packed.returns[0];
  const boxes = (ret?.boxes ?? []).map((x) => ({ id: x.id, label: x.label, side: x.side, amount: x.tags.reduce((n, t) => n + (x.side === "sale" ? 1 : -1) * (net.get(t) ?? 0), 0) || 0 }));
  const sales = Object.fromEntries(tags.map((t) => [t, outward[t]!]));
  // Only where one tax's credit may pay another's (India); elsewhere each tax less its own credit is what's left.
  const paid = b.packed.tax.pattern === "credit" && b.packed.tax.setOff ? setOff(setOffRule(b.packed), sales, itc) : null;
  return { span, name: ret?.name ?? `${b.packed.tax.name} return`, outward, itc, net: left, paid, boxes };
}

type Doc = {
  id: string;
  kind: string;
  number: string;
  date: string;
  place: string;
  party: string;
  partyName: string;
  taxNumber: string;
  ownNumber: string;
  against: string | null;
  total: number;
  taxable: number;
  withheld: number;
  section: string;
  currency: string;
  rate: string | null;
};

async function postedDocs(tx: Tx, w: Who, kinds: string[], span: Span): Promise<Doc[]> {
  return [
    ...(await tx.unsafe<Doc[]>(
      `select d.id, d.kind, d.number, to_char(d.date, 'YYYY-MM-DD') as date, d.place, d.party, p.name as "partyName", p.tax_number as "taxNumber", p.own_number as "ownNumber",
         a.number as against, d.total::float8 as total, d.taxable::float8 as taxable, d.withheld::float8 as withheld, d.withholding_section as section, d.currency, d.rate::text as rate
       from ${S(w)}.book_documents d join ${S(w)}.book_parties p on p.id = d.party left join ${S(w)}.book_documents a on a.id = d.against
       where d.status = 'posted' and d.kind = any($1::text[]) and d.date >= $2 and d.date <= $3 order by d.date, d.number`,
      [kinds, span.from, span.to],
    )),
  ];
}

// An amount of a document in the company's currency, at the document's rate.
const home = (d: Doc, n: number, currency: string) => (d.rate && n ? convert(n, d.rate, d.currency, currency) : n);

// The sales detail for a span (India: GSTR-1): invoices to registered customers (with a tax number) by rate; the rest
// summed by place of supply and rate, their credit notes against; credit notes to registered customers; and every
// line summed by item code and rate. Each row has the taxable value and each part of the tax, by its tag.
export async function salesDetail(tx: Tx, w: Who, span: Span) {
  await mustRead(tx, w);
  mustSpan(span);
  const b = await booksSetup(tx, w);
  const parts = taxParts(b.packed);
  const tags = parts.map((p) => p.tag);
  const docs = await postedDocs(tx, w, ["invoice", "credit_note"], span);
  const ids = docs.map((d) => d.id);
  type Line = { document: string; item_code: string; quantity: string; tax_rate: number; taxable: number; taxes: Record<string, number> };
  const lines: Line[] = ids.length
    ? await tx.unsafe<{ document: string; item_code: string; quantity: string; tax_rate: number; taxable: number; taxes: Record<string, number> }[]>(
        `select document, item_code, quantity, tax_rate, taxable::float8 as taxable, taxes from ${S(w)}.book_document_lines where document = any($1::uuid[]) order by document, n`,
        [ids],
      ).then((r) => [...r])
    : [];
  const byDoc = new Map<string, typeof lines>();
  for (const l of lines) byDoc.set(l.document, [...(byDoc.get(l.document) ?? []), l]);
  // A line's taxable value and each part, in the company's currency.
  const figures = (d: Doc, l: (typeof lines)[number]) => ({ taxable: home(d, l.taxable, b.currency), ...Object.fromEntries(parts.map((p) => [p.tag, home(d, l.taxes[p.name] ?? 0, b.currency)])) });
  const zeros = () => ({ taxable: 0, ...zero(tags) });
  const byRate = (d: Doc) => {
    const m = new Map<number, Parts>();
    for (const l of byDoc.get(d.id) ?? []) m.set(l.tax_rate, plus(m.get(l.tax_rate) ?? zeros(), figures(d, l)));
    return [...m.entries()].sort((x, y) => x[0] - y[0]).map(([rate, t]) => ({ rate, ...(t as Figures) }));
  };
  const b2b = docs
    .filter((d) => d.kind === "invoice" && d.taxNumber)
    .flatMap((d) => byRate(d).map((r) => ({ taxNumber: d.taxNumber, party: d.partyName, number: d.number, date: d.date, value: home(d, d.total, b.currency), place: d.place, ...r })));
  const b2c = new Map<string, { place: string; rate: number; f: Parts }>();
  for (const d of docs.filter((x) => !x.taxNumber)) {
    const sign = d.kind === "credit_note" ? -1 : 1;
    for (const r of byRate(d)) {
      const key = `${d.place}:${r.rate}`;
      const had = b2c.get(key) ?? { place: d.place, rate: r.rate, f: zeros() };
      b2c.set(key, { ...had, f: plus(had.f, r, sign) });
    }
  }
  const notes = docs
    .filter((d) => d.kind === "credit_note" && d.taxNumber)
    .flatMap((d) => byRate(d).map((r) => ({ taxNumber: d.taxNumber, party: d.partyName, number: d.number, date: d.date, against: d.against, value: home(d, d.total, b.currency), place: d.place, ...r })));
  const items = new Map<string, { itemCode: string; rate: number; quantity: number; f: Parts }>();
  for (const d of docs) {
    const sign = d.kind === "credit_note" ? -1 : 1;
    for (const l of byDoc.get(d.id) ?? []) {
      const key = `${l.item_code}:${l.tax_rate}`;
      const had = items.get(key) ?? { itemCode: l.item_code, rate: l.tax_rate, quantity: 0, f: zeros() };
      items.set(key, { ...had, f: plus(had.f, figures(d, l), sign), quantity: had.quantity + sign * Number(l.quantity) });
    }
  }
  return {
    span,
    b2b,
    b2c: [...b2c.values()].sort((x, y) => x.place.localeCompare(y.place) || x.rate - y.rate).map(({ f, ...x }) => ({ ...x, ...(f as Figures) })),
    notes,
    items: [...items.values()].sort((x, y) => x.itemCode.localeCompare(y.itemCode) || x.rate - y.rate).map(({ f, ...x }) => ({ ...x, ...(f as Figures) })),
  };
}

// What was withheld on bills (less debit notes) in a span, by section and supplier (India: TDS).
export async function withholdingSummary(tx: Tx, w: Who, span: Span) {
  await mustRead(tx, w);
  mustSpan(span);
  const b = await booksSetup(tx, w);
  const docs = (await postedDocs(tx, w, ["bill", "debit_note"], span)).filter((d) => d.withheld);
  const out = new Map<string, { section: string; party: string; ownNumber: string; taxable: number; withheld: number }>();
  for (const d of docs) {
    const sign = d.kind === "debit_note" ? -1 : 1;
    const key = `${d.section}:${d.party}`;
    const had = out.get(key) ?? { section: d.section, party: d.partyName, ownNumber: d.ownNumber, taxable: 0, withheld: 0 };
    out.set(key, { ...had, taxable: had.taxable + sign * home(d, d.taxable, b.currency), withheld: had.withheld + sign * home(d, d.withheld, b.currency) });
  }
  return { span, rows: [...out.values()].sort((x, y) => x.section.localeCompare(y.section) || x.party.localeCompare(y.party)) };
}

// ── The year-end close ──────────────────────────────────────────────────────────────────────────────────────────

const CLOSES = (w: Who) =>
  `select number, to_char(date, 'YYYY-MM-DD') as date from ${S(w)}.book_journals where kind = 'year_close' and status = 'posted' and reversed_by is null and reverses is null`;

// Carries a financial year's profit to reserves: one journal on its last day that empties every income and expense
// account into the reserves account. Admins only, once a year (reversing it allows another), and only once the year
// is over.
export async function closeYear(tx: Tx, w: Who, year: number): Promise<{ id: string; number: string; profit: number }> {
  await mustAdmin(tx, w);
  if (!Number.isInteger(year)) throw new KernelError("Pick a year.");
  const { yearStart } = await companyFormats(tx, w.company);
  const now = w.now ?? new Date();
  const [c] = await tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${S(w)}.company`);
  const today = dayIn(now, c?.time_zone ?? "UTC");
  const label = yearLabel(year, yearStart);
  const { from, to } = yearSpan(year, yearStart);
  if (to >= today) throw new KernelError(`The year ${label} hasn't ended yet.`);
  const [done] = await tx.unsafe<{ number: string }[]>(`${CLOSES(w)} and date = $1`, [to]);
  if (done) throw new KernelError(`The year ${label} is already closed, by ${done.number}.`);
  const all = (await sums(tx, w, { from, to })).filter((s) => (s.kind === "income" || s.kind === "expense") && s.net);
  if (!all.length) throw new KernelError(`Nothing was posted to income or expenses in ${label}.`);
  const [reserves] = await tx.unsafe<{ id: string }[]>(`select id from ${S(w)}.book_accounts where role = 'reserves'`);
  if (!reserves) throw new KernelError("The books have no reserves account to carry the profit to.");
  const lines: LineInput[] = all.map((s) => (s.net > 0 ? { accountId: s.id, credit: s.net } : { accountId: s.id, debit: -s.net }));
  const profit = -all.reduce((n, s) => n + s.net, 0);
  if (profit) lines.push(profit > 0 ? { accountId: reserves.id, credit: profit } : { accountId: reserves.id, debit: -profit });
  const posted = await postGenerated(tx, w, { kind: "year_close", date: to, memo: `Year-end close ${label}: profit to reserves`, source: { year }, lines });
  await logEvent(tx, w.company, { at: now, who: w.person, event: "year.closed", details: { year: label, profit, number: posted.number } });
  return { ...posted, profit };
}

// The financial years already closed (a close not reversed), by the year they start in.
export async function closedYears(tx: Tx, w: Who): Promise<number[]> {
  await mustRead(tx, w);
  const { yearStart } = await companyFormats(tx, w.company);
  return (await tx.unsafe<{ date: string }[]>(CLOSES(w))).map((c) => yearOf(c.date, yearStart));
}
