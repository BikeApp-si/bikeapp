// Invoices and credit notes, bills and debit notes (Bike 1's server/kernel/books/documents.ts). A document is a draft
// until it is posted; then it takes the next number of its series, posts its journal in the same transaction, and
// never changes (the database refuses too). A wrong one is corrected by a note against it.
//
// The tax is the tax engine's (tax.ts), read from the company's country pack: the place of supply is the party's
// region against the company's (or abroad, for a party in another country), and each part of the tax posts to the
// account its role names, tagged for the returns. Nothing here knows a country's law.
//
// A document in another currency keeps its money in that currency, with its rate; its journal is converted at that
// rate by the ledger, and what is open on it is in its own currency.
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { mustPost, mustRead, S, type Tx, type Who } from "./access.ts";
import { checkProblem } from "./checks.ts";
import { isDay } from "./dates.ts";
import { postGenerated, type LineInput } from "./journals.ts";
import { convert, isKnownCurrency, minorWord, moneyText, readRate } from "./money.ts";
import type { Place } from "./packs/format.ts";
import { partyRow, type PartyRow } from "./parties.ts";
import { booksSetup, regionName, type BooksSetup } from "./setup.ts";
import { computeTax, milli, rateLabelFor, ratesOn, TaxError, taxPostings, withholdingSection, type Taxed } from "./tax.ts";

export type DocKind = "invoice" | "credit_note" | "bill" | "debit_note";
// price: per unit, in the document currency's minor units; taxRate: in the pack's rate scale (India: 1800 is 18%).
export type DocLineInput = { description: string; itemCode?: string; quantity: number | string; unit?: string; price: number; taxRate: number; accountId?: string | null };
// place: the region of supply, when not the party's; rate: company currency per one unit of the document's currency.
export type DocInput = {
  kind: DocKind;
  partyId: string;
  date: string;
  dueDate?: string | null;
  place?: string;
  againstId?: string | null;
  memo?: string;
  partyRef?: string;
  withholdingSection?: string;
  withheld?: number;
  currency?: string;
  rate?: string;
  lines: DocLineInput[];
};

const PARTY_OF: Record<DocKind, "customer" | "supplier"> = { invoice: "customer", credit_note: "customer", bill: "supplier", debit_note: "supplier" };
export const DOC_NAMES: Record<DocKind, string> = { invoice: "Invoice", credit_note: "Credit note", bill: "Bill", debit_note: "Debit note" };
const NO_DOC = "That document doesn't exist.";
const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);

type DocRow = {
  id: string;
  kind: DocKind;
  status: "draft" | "posted";
  number: string | null;
  party: string;
  date: string;
  due_date: string | null;
  place: string;
  against: string | null;
  memo: string;
  party_ref: string;
  withholding_section: string;
  withheld: number;
  currency: string;
  rate: string | null;
  taxable: number;
  taxes: Record<string, number>;
  round_off: number;
  total: number;
  value: number | null;
  journal: string | null;
};
type LineRow = { n: number; description: string; item_code: string; quantity: string; unit: string; price: number; tax_rate: number; account: string | null; taxable: number; taxes: Record<string, number> };

// A document's columns as DocRow reads them; t: the table's alias, with its dot.
const docColumns = (t = "") =>
  `${t}id, ${t}kind, ${t}status, ${t}number, ${t}party, to_char(${t}date, 'YYYY-MM-DD') as date, to_char(${t}due_date, 'YYYY-MM-DD') as due_date, ${t}place, ${t}against, ${t}memo,
  ${t}party_ref, ${t}withholding_section, ${t}withheld::float8 as withheld, ${t}currency, ${t}rate::text as rate, ${t}taxable::float8 as taxable, ${t}taxes,
  ${t}round_off::float8 as round_off, ${t}total::float8 as total, ${t}value::float8 as value, ${t}journal`;

async function docRow(tx: Tx, w: Who, id: unknown, lock = false): Promise<DocRow | null> {
  if (!isId(id)) return null;
  const [d] = await tx.unsafe<DocRow[]>(`select ${docColumns()} from ${S(w)}.book_documents where id = $1${lock ? " for update" : ""}`, [id]);
  return d ?? null;
}

async function roleAccount(tx: Tx, w: Who, role: string) {
  const [a] = await tx.unsafe<{ id: string }[]>(`select id from ${S(w)}.book_accounts where role = $1`, [role]);
  if (!a) throw new KernelError(`The books have no account for ${role.replace(/_/g, " ")}. Start the books first.`);
  return a.id;
}

type Checked = { party: PartyRow; place: string; placeKind: Place; figures: Taxed; section: string; withheld: number; currency: string; rate: string | null };

// Checks a document against the chart and the rules, and works out its figures. posting: every line needs its item
// code (where the pack has one), and the company its region (where the pack has regions).
async function checkDocument(tx: Tx, w: Who, b: BooksSetup, input: DocInput, posting: boolean): Promise<Checked> {
  const pack = b.packed;
  if (!(input.kind in PARTY_OF)) throw new KernelError("There's no such kind of document.");
  if (!isDay(input.date)) throw new KernelError("Date is required.");
  if (input.dueDate && (!isDay(input.dueDate) || input.dueDate < input.date)) throw new KernelError("The due date is on or after the date.");
  const party = await partyRow(tx, w, input.partyId);
  if (!party || party.kind !== PARTY_OF[input.kind]) throw new KernelError(`Pick a ${PARTY_OF[input.kind]}.`);
  if (!input.lines?.length) throw new KernelError("A document needs at least one line.");
  const currency = (input.currency ?? "").trim().toUpperCase() || party.currency || b.currency;
  let rate: string | null = null;
  if (currency !== b.currency) {
    if (!isKnownCurrency(currency)) throw new KernelError(`${currency} isn't a currency Bike knows.`);
    if (!readRate(input.rate)) throw new KernelError(`Give the rate for ${currency} as a number above zero, like 83.25.`);
    rate = input.rate!.trim();
  }
  const rates = ratesOn(pack, input.date, b.rates);
  const ids = [...new Set(input.lines.map((l) => l.accountId).filter(isId))];
  const accounts = ids.length ? await tx.unsafe<{ id: string; name: string; active: boolean }[]>(`select id, name, active from ${S(w)}.book_accounts where id = any($1::uuid[])`, [ids]) : [];
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const code = pack.tax.itemCode;
  const problems: string[] = [];
  input.lines.forEach((l, i) => {
    const n = `Line ${i + 1}`;
    if (!String(l.description ?? "").trim()) problems.push(`${n}: a description is required.`);
    const q = milli(l.quantity);
    if (q === null || q === 0) problems.push(`${n}: a quantity is a number above zero, with up to 3 decimals.`);
    if (!Number.isSafeInteger(l.price) || l.price < 0) problems.push(`${n}: a rate is a whole number of ${minorWord(currency)}, not below zero.`);
    if (pack.tax.pattern !== "none" && !rates.includes(l.taxRate)) problems.push(`${n}: ${pack.tax.name} is one of ${rates.map(rateLabelFor(pack)).join(", ")} on that date.`);
    const codeProblem = posting && code ? checkProblem(code.check, l.itemCode ?? "") : null;
    if (codeProblem) problems.push(`${n}: ${codeProblem}`);
    if (l.accountId) {
      const a = byId.get(l.accountId);
      if (!a) problems.push(`${n}: pick an account.`);
      else if (!a.active) problems.push(`${n}: ${a.name} is no longer in use.`);
    }
  });
  if (problems.length) throw new KernelError(problems[0]!, problems);
  const hasRegions = pack.regions.length > 0;
  if (posting && hasRegions && !b.region) throw new KernelError(`Set the company's ${pack.regionWord} in Accounts › Setup before posting.`);
  const abroad = !!party.country && !!b.country && party.country !== b.country;
  const place = abroad ? "" : (input.place ?? "").trim() || party.region || b.region;
  if (place && hasRegions && !regionName(pack, place)) throw new KernelError("Pick a place of supply.");
  const placeKind: Place = abroad ? "abroad" : !place || place === b.region ? "same_region" : "other_region";
  // Withholding: deducted on bills and their debit notes, at the section's rate unless the person posting says otherwise.
  const W = pack.withholding;
  const section = (input.withholdingSection ?? "").trim();
  const given = input.withheld;
  if (PARTY_OF[input.kind] === "customer") {
    if (section || given) throw new KernelError(W ? `${W.name} is deducted on bills, not on sales.` : "Nothing is withheld in this country.");
  } else if (section || given) {
    if (!W) throw new KernelError("Nothing is withheld in this country.");
    if (section && !withholdingSection(pack, section)) throw new KernelError(`Pick a ${W.name} section.`);
    if (given !== undefined && (!Number.isSafeInteger(given) || given < 0)) throw new KernelError(`${W.name} is a whole number of ${minorWord(currency)}, not below zero.`);
  }
  let figures: Taxed;
  try {
    figures = computeTax(
      pack,
      { date: input.date, side: PARTY_OF[input.kind] === "customer" ? "sale" : "purchase", place: placeKind, lines: input.lines.map((l) => ({ quantity: l.quantity, price: l.price, rate: l.taxRate })), withholding: section ? { section, amount: given } : undefined, foreign: currency !== b.currency, region: place || undefined, nexus: b.nexus },
      b.rates,
    );
  } catch (e) {
    if (e instanceof TaxError) throw new KernelError(e.message);
    throw e;
  }
  const withheld = section ? figures.withheld : (given ?? 0);
  if (W && withheld > figures.taxable) throw new KernelError(`${W.name} can't be more than the taxable value.`);
  return { party, place, placeKind, figures, section, withheld, currency, rate };
}

// A draft document, new or changed. It takes no number and moves nothing.
export async function saveDocument(tx: Tx, w: Who, input: DocInput & { id?: string }): Promise<{ id: string }> {
  await mustPost(tx, w);
  return writeDraft(tx, w, input, w.person);
}

// A new draft a company rule raises (drafts.ts): with the authority the admin gave the rule by saving it, and no
// creator, for a person who may post to check and post.
export async function saveRuleDraft(tx: Tx, w: Who, input: DocInput): Promise<{ id: string }> {
  return writeDraft(tx, w, input, null);
}

async function writeDraft(tx: Tx, w: Who, input: DocInput & { id?: string }, creator: string | null): Promise<{ id: string }> {
  const b = await booksSetup(tx, w);
  const c = await checkDocument(tx, w, b, input, false);
  const f = c.figures;
  const head = [input.kind, input.partyId, input.date, input.dueDate || null, c.place, input.againstId || null, (input.memo ?? "").trim(), (input.partyRef ?? "").trim(), c.section, c.withheld, c.currency, c.rate, f.taxable, tx.json(f.parts as never), f.roundOff, f.total];
  const cols = "kind, party, date, due_date, place, against, memo, party_ref, withholding_section, withheld, currency, rate, taxable, taxes, round_off, total";
  let id = input.id;
  if (id) {
    const d = await docRow(tx, w, id, true);
    if (!d) throw new KernelError(NO_DOC);
    if (d.status !== "draft") throw new KernelError(`A posted ${DOC_NAMES[d.kind].toLowerCase()} never changes. Correct it with a note against it.`);
    if (d.kind !== input.kind) throw new KernelError("A document keeps its kind.");
    await tx.unsafe(`delete from ${S(w)}.book_document_lines where document = $1`, [id]);
    await tx.unsafe(`update ${S(w)}.book_documents set (${cols}) = (${head.map((_, i) => `$${i + 2}`).join(", ")}) where id = $1`, [id, ...head] as never[]);
  } else {
    const [made] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.book_documents (${cols}, created_by) values (${head.map((_, i) => `$${i + 1}`).join(", ")}, $${head.length + 1}) returning id`, [...head, creator] as never[]);
    id = made!.id;
  }
  for (const [i, l] of input.lines.entries())
    await tx.unsafe(`insert into ${S(w)}.book_document_lines (document, n, description, item_code, quantity, unit, price, tax_rate, account, taxable, taxes) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, [
      id, i + 1, String(l.description).trim(), (l.itemCode ?? "").trim(), String(l.quantity).trim(), (l.unit ?? "").trim(), l.price, l.taxRate, l.accountId || null, f.lines[i]!.taxable, tx.json(f.lines[i]!.parts as never),
    ] as never[]);
  return { id };
}

export async function deleteDocument(tx: Tx, w: Who, id: string): Promise<{ id: string }> {
  await mustPost(tx, w);
  const d = await docRow(tx, w, id, true);
  if (!d) throw new KernelError(NO_DOC);
  if (d.status !== "draft") throw new KernelError(`A posted ${DOC_NAMES[d.kind].toLowerCase()} is never removed. Correct it with a note against it.`);
  await tx.unsafe(`delete from ${S(w)}.book_document_lines where document = $1`, [id]);
  await tx.unsafe(`delete from ${S(w)}.book_documents where id = $1`, [id]);
  return { id };
}

// What is still open on posted invoices or bills, in each one's currency: its total (less what was withheld on it),
// less notes against it, less what payments not reversed have settled.
export async function openAmounts(tx: Tx, w: Who, ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map();
  const rows = await tx.unsafe<{ id: string; open: string }[]>(
    `select d.id, (d.total - d.withheld
       - coalesce((select sum(n.total - n.withheld) from ${S(w)}.book_documents n where n.against = d.id and n.status = 'posted'), 0)
       - coalesce((select sum(a.amount) from ${S(w)}.book_allocations a join ${S(w)}.book_payments p on p.id = a.payment where a.document = d.id and p.reversed_by is null), 0))::text as open
     from ${S(w)}.book_documents d where d.id = any($1::uuid[])`,
    [ids],
  );
  return new Map(rows.map((r) => [r.id, Number(r.open)]));
}

// What is still open on a posted invoice or bill in the company's currency, as booked: its value, less its notes' and
// the settlements' values. A payment that settles all that's open takes exactly this off, so nothing is left behind.
export async function openValue(tx: Tx, w: Who, id: string): Promise<number> {
  const [r] = await tx.unsafe<{ open: string }[]>(
    `select (coalesce(d.value, 0)
       - coalesce((select sum(n.value) from ${S(w)}.book_documents n where n.against = d.id and n.status = 'posted'), 0)
       - coalesce((select sum(a.value) from ${S(w)}.book_allocations a join ${S(w)}.book_payments p on p.id = a.payment where a.document = d.id and p.reversed_by is null), 0))::text as open
     from ${S(w)}.book_documents d where d.id = $1`,
    [id],
  );
  return Number(r?.open ?? 0);
}

// Posts a draft: numbers it, posts its journal, and locks it.
//   invoice      Dr what the customer owes · Cr each income account · Cr each part of the tax on sales
//   credit note  the other way round, against a posted invoice of the same customer, up to what's open on it
//   bill         Dr each expense account · Dr each part of the tax on purchases · Cr what we owe · Cr withheld
//   debit note   the other way round, against a posted bill
// A part of the tax on purchases with no account of its own (tax without credit) is part of each line's cost.
export async function postDocument(tx: Tx, w: Who, id: string): Promise<{ id: string; number: string }> {
  await mustPost(tx, w);
  const b = await booksSetup(tx, w);
  const pack = b.packed;
  const d = await docRow(tx, w, id, true);
  if (!d) throw new KernelError(NO_DOC);
  if (d.status !== "draft") throw new KernelError(`${d.number} is already posted.`);
  const kind = d.kind;
  const lines = [...(await tx.unsafe<LineRow[]>(`select n, description, item_code, quantity, unit, price::float8 as price, tax_rate, account, taxable::float8 as taxable, taxes from ${S(w)}.book_document_lines where document = $1 order by n`, [id]))];
  const input: DocInput = {
    kind,
    partyId: d.party,
    date: d.date,
    place: d.place,
    withholdingSection: d.withholding_section,
    withheld: d.withheld,
    currency: d.currency,
    rate: d.rate ?? undefined,
    lines: lines.map((l) => ({ description: l.description, itemCode: l.item_code, quantity: l.quantity, price: l.price, taxRate: l.tax_rate, accountId: l.account })),
  };
  const { party, placeKind, figures, currency, rate } = await checkDocument(tx, w, b, input, true);
  const money = (n: number) => moneyText(n, currency, b.grouping);
  const note = kind === "credit_note" || kind === "debit_note";
  if (kind === "bill") {
    if (!d.party_ref) throw new KernelError("Put in the supplier's own number for this bill.");
    const [twice] = await tx.unsafe<{ number: string }[]>(`select number from ${S(w)}.book_documents where kind = 'bill' and party = $1 and party_ref = $2 and status = 'posted'`, [d.party, d.party_ref]);
    if (twice) throw new KernelError(`${party.name}'s bill ${d.party_ref} is already in the books, as ${twice.number}.`);
  }
  if (note) {
    const against = d.against ? await docRow(tx, w, d.against, true) : null;
    const want = kind === "credit_note" ? "invoice" : "bill";
    if (!against || against.kind !== want || against.status !== "posted" || against.party !== d.party) throw new KernelError(`A ${DOC_NAMES[kind].toLowerCase()} is against a posted ${want} of the same ${PARTY_OF[kind]}.`);
    if (against.currency !== currency) throw new KernelError(`A ${DOC_NAMES[kind].toLowerCase()} is in the same currency as the ${want} it's against, ${against.currency}.`);
    const open = (await openAmounts(tx, w, [against.id])).get(against.id) ?? 0;
    if (figures.total > open) throw new KernelError(`${against.number} has ${money(open)} open, less than this ${DOC_NAMES[kind].toLowerCase()}'s ${money(figures.total)}.`);
  }
  const sales = kind === "invoice" || kind === "credit_note";
  const side = sales ? "sale" : "purchase";
  const defaultAccount = await roleAccount(tx, w, sales ? "sales" : "purchases");
  const partyAccount = await roleAccount(tx, w, sales ? "receivable" : "payable");
  // The side each amount goes on for an invoice or a bill; a note swaps them.
  const income = sales !== note; // Cr income or tax on sales for an invoice and a debit note
  const put = (credit: boolean, accountId: string, amount: number, memo = "", tags?: string[]): LineInput => (credit ? { accountId, credit: amount, memo, tags } : { accountId, debit: amount, memo, tags });
  const owed = figures.total - d.withheld;
  const journal: LineInput[] = [put(!income, partyAccount, owed, party.name)];
  const postings = taxPostings(pack, side, placeKind, figures);
  const cost = postings.filter((p) => !p.role).map((p) => p.part);
  lines.forEach((l, i) => {
    const t = figures.lines[i]!;
    journal.push(put(income, l.account ?? defaultAccount, t.taxable + cost.reduce((n, part) => n + (t.parts[part] ?? 0), 0), l.description));
  });
  for (const p of postings) if (p.role) journal.push(put(income, await roleAccount(tx, w, p.role), p.amount, "", [p.tag]));
  const W = pack.withholding;
  if (d.withheld && W) journal.push(put(!income, await roleAccount(tx, w, W.payable), d.withheld, d.withholding_section ? `${W.name} ${d.withholding_section}` : W.name));
  if (figures.roundOff) journal.push(put(figures.roundOff > 0 === income, await roleAccount(tx, w, pack.tax.roundRole ?? "round_off"), Math.abs(figures.roundOff)));
  const posted = await postGenerated(tx, w, {
    kind,
    date: d.date,
    memo: `${DOC_NAMES[kind]} · ${party.name}${d.party_ref ? ` · ${d.party_ref}` : ""}`,
    source: { document: id },
    ...(rate ? { currency, rate } : {}),
    lines: journal,
  });
  const value = rate ? convert(owed, rate, currency, b.currency) : owed;
  await tx.unsafe(`update ${S(w)}.book_documents set status = 'posted', number = $2, journal = $3, posted_at = $4, value = $5, taxable = $6, taxes = $7, round_off = $8, total = $9 where id = $1`, [
    id, posted.number, posted.id, (w.now ?? new Date()).toISOString(), value, figures.taxable, tx.json(figures.parts as never), figures.roundOff, figures.total,
  ] as never[]);
  await logEvent(tx, w.company, {
    at: w.now ?? new Date(),
    who: w.person,
    event: "document.posted",
    details: { kind, number: posted.number, party: party.name, total: figures.total, date: d.date, ...(rate ? { currency, rate } : {}) },
  });
  return { id, number: posted.number };
}

// Saves and posts in one go (the form's Post).
export async function postNewDocument(tx: Tx, w: Who, input: DocInput & { id?: string }): Promise<{ id: string; number: string }> {
  const { id } = await saveDocument(tx, w, input);
  return postDocument(tx, w, id);
}

// parts: each part of the tax ({ CGST: 2280_86, SGST: 2280_86 }); money in the document's currency.
export type DocumentView = {
  id: string;
  kind: DocKind;
  number: string | null;
  partyId: string;
  partyName: string;
  partyRef: string;
  date: string;
  dueDate: string | null;
  place: string;
  againstId: string | null;
  againstNumber: string | null;
  memo: string;
  status: "draft" | "posted";
  currency: string;
  rate: string | null;
  taxable: number;
  parts: Record<string, number>;
  roundOff: number;
  total: number;
  withholdingSection: string;
  withheld: number;
  open: number | null;
  journalId: string | null;
};

function viewOf(d: DocRow, partyName: string, open: number | null, againstNumber: string | null): DocumentView {
  return {
    id: d.id,
    kind: d.kind,
    number: d.number,
    partyId: d.party,
    partyName,
    partyRef: d.party_ref,
    date: d.date,
    dueDate: d.due_date,
    place: d.place,
    againstId: d.against,
    againstNumber,
    memo: d.memo,
    status: d.status,
    currency: d.currency,
    rate: d.rate,
    taxable: d.taxable,
    parts: d.taxes,
    roundOff: d.round_off,
    total: d.total,
    withholdingSection: d.withholding_section,
    withheld: d.withheld,
    open,
    journalId: d.journal,
  };
}

const owes = (d: DocRow) => d.status === "posted" && (d.kind === "invoice" || d.kind === "bill");

// Documents of some kinds, newest first, each with what's open on it (invoices and bills, once posted).
export async function listDocuments(tx: Tx, w: Who, kinds: DocKind[], opts: { partyId?: string } = {}): Promise<DocumentView[]> {
  await mustRead(tx, w);
  const docs = await tx.unsafe<(DocRow & { party_name: string; against_number: string | null })[]>(
    `select ${docColumns("d.")}, p.name as party_name, a.number as against_number
     from ${S(w)}.book_documents d join ${S(w)}.book_parties p on p.id = d.party left join ${S(w)}.book_documents a on a.id = d.against
     where d.kind = any($1::text[]) and ($2::uuid is null or d.party = $2::uuid) order by d.date desc, d.created_at desc, d.seq desc`,
    [kinds, opts.partyId ?? null],
  );
  const open = await openAmounts(tx, w, docs.filter(owes).map((d) => d.id));
  return docs.map((d) => viewOf(d, d.party_name, open.get(d.id) ?? null, d.against_number));
}

export async function getDocument(tx: Tx, w: Who, id: string) {
  await mustRead(tx, w);
  const d = await docRow(tx, w, id);
  if (!d) throw new KernelError(NO_DOC);
  const party = (await partyRow(tx, w, d.party))!;
  const lines = await tx.unsafe<(LineRow & { account_name: string | null })[]>(
    `select l.n, l.description, l.item_code, l.quantity, l.unit, l.price::float8 as price, l.tax_rate, l.account, a.name as account_name, l.taxable::float8 as taxable, l.taxes
     from ${S(w)}.book_document_lines l left join ${S(w)}.book_accounts a on a.id = l.account where l.document = $1 order by l.n`,
    [id],
  );
  const open = owes(d) ? ((await openAmounts(tx, w, [id])).get(id) ?? 0) : null;
  const against = d.against ? await docRow(tx, w, d.against) : null;
  const notes = await tx.unsafe<{ id: string; kind: DocKind; number: string; total: number; date: string }[]>(
    `select id, kind, number, total::float8 as total, to_char(date, 'YYYY-MM-DD') as date from ${S(w)}.book_documents where against = $1 and status = 'posted' order by seq`,
    [id],
  );
  const settled = await tx.unsafe<{ paymentId: string; number: string; date: string; amount: number }[]>(
    `select p.id as "paymentId", p.number, to_char(p.date, 'YYYY-MM-DD') as date, a.amount::float8 as amount
     from ${S(w)}.book_allocations a join ${S(w)}.book_payments p on p.id = a.payment where a.document = $1 and p.reversed_by is null order by p.seq`,
    [id],
  );
  return {
    document: viewOf(d, party.name, open, against?.number ?? null),
    party: { id: party.id, name: party.name, taxNumber: party.tax_number, region: party.region, country: party.country, address: party.address, email: party.email },
    lines: lines.map((l) => ({ description: l.description, itemCode: l.item_code, quantity: l.quantity, unit: l.unit, price: l.price, taxRate: l.tax_rate, accountId: l.account, accountName: l.account_name, taxable: l.taxable, parts: l.taxes })),
    notes: [...notes],
    settled: [...settled],
  };
}
