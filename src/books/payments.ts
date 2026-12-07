// Receipts from customers and payments to suppliers (Bike 1's server/kernel/books/payments.ts). Posted as soon as
// recorded, with the next number of their series. Each settles open invoices or bills, never more than is open on one
// (the documents are locked while it's worked out) and never more than it brings; what's left stays on the party's
// account. A wrong one is reversed, which posts an equal and opposite journal and frees what it settled.
//   receipt  Dr bank or cash · Dr withholding receivable (what the customer withheld) · Cr what customers owe
//   payment  Dr what we owe · Cr bank or cash
// In another currency: a payment settles documents in its own currency, at its own day's rate. What it settles comes
// off what's owed at the value the documents were booked at; the difference from what it's worth today is a realised
// exchange gain or loss, in the same journal.
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { mustPost, mustRead, S, type Tx, type Who } from "./access.ts";
import { openAmounts, openValue } from "./documents.ts";
import { isDay } from "./dates.ts";
import { postGenerated, reverseJournal, type LineInput } from "./journals.ts";
import { convert, isKnownCurrency, minorWord, moneyText, readRate } from "./money.ts";
import { partyRow } from "./parties.ts";
import { booksSetup } from "./setup.ts";

export type PaymentKind = "receipt" | "payment";
// amount and withheld: in the payment's currency; rate: company currency per one unit of it, on the payment's day.
export type PaymentInput = { kind: PaymentKind; partyId: string; date: string; accountId: string; amount: number; withheld?: number; memo?: string; currency?: string; rate?: string; allocations: { documentId: string; amount: number }[] };

const PARTY: Record<PaymentKind, { party: string; doc: string }> = { receipt: { party: "customer", doc: "invoice" }, payment: { party: "supplier", doc: "bill" } };
const whole = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);

type Doc = { id: string; kind: string; status: string; party: string; number: string | null; currency: string; rate: string | null };

export async function recordPayment(tx: Tx, w: Who, input: PaymentInput): Promise<{ id: string; number: string }> {
  await mustPost(tx, w);
  const b = await booksSetup(tx, w);
  const p = PARTY[input.kind];
  if (!p) throw new KernelError("Pick receipt or payment.");
  if (!isDay(input.date)) throw new KernelError("Date is required.");
  const party = await partyRow(tx, w, input.partyId);
  if (!party || party.kind !== p.party) throw new KernelError(`Pick a ${p.party}.`);
  const currency = (input.currency ?? "").trim().toUpperCase() || party.currency || b.currency;
  let rate: string | null = null;
  if (currency !== b.currency) {
    if (!isKnownCurrency(currency)) throw new KernelError(`${currency} isn't a currency Bike knows.`);
    if (!readRate(input.rate)) throw new KernelError(`Give the rate for ${currency} as a number above zero, like 83.25.`);
    rate = input.rate!.trim();
  }
  const money = (n: number) => moneyText(n, currency, b.grouping);
  const W = b.packed.withholding;
  const withheld = input.kind === "receipt" ? (input.withheld ?? 0) : 0;
  if (!whole(input.amount) || input.amount <= 0) throw new KernelError("An amount is above zero.");
  if (!whole(withheld)) throw new KernelError(`${W?.name ?? "What's withheld"} is a whole number of ${minorWord(currency)}, not below zero.`);
  if (withheld && !W) throw new KernelError("Nothing is withheld in this country.");
  const [account] = isId(input.accountId) ? await tx.unsafe<{ id: string; kind: string; active: boolean }[]>(`select id, kind, active from ${S(w)}.book_accounts where id = $1`, [input.accountId]) : [];
  if (!account || account.kind !== "asset" || !account.active) throw new KernelError(`Pick the bank or cash account it ${input.kind === "receipt" ? "came into" : "went out of"}.`);
  const allocations = (input.allocations ?? []).filter((a) => a.amount);
  for (const a of allocations) if (!whole(a.amount)) throw new KernelError(`What's settled on each is a whole number of ${minorWord(currency)}, not below zero.`);
  const settled = allocations.reduce((n, a) => n + a.amount, 0);
  const brings = input.amount + withheld;
  if (settled > brings) throw new KernelError(`That settles ${money(settled)}, more than the ${money(brings)} it brings.`);
  const ids = allocations.map((a) => a.documentId);
  if (new Set(ids).size !== ids.length) throw new KernelError(`Each ${p.doc} is settled once in a ${input.kind}.`);
  const docs = ids.length && ids.every(isId)
    ? await tx.unsafe<Doc[]>(`select id, kind, status, party, number, currency, rate::text as rate from ${S(w)}.book_documents where id = any($1::uuid[]) order by id for update`, [ids])
    : [];
  const open = await openAmounts(tx, w, docs.map((d) => d.id));
  for (const a of allocations) {
    const d = docs.find((x) => x.id === a.documentId);
    if (!d || d.kind !== p.doc || d.status !== "posted" || d.party !== party.id) throw new KernelError(`A ${input.kind} settles posted ${p.doc}s of the same ${p.party}.`);
    if (d.currency !== currency) throw new KernelError(`${d.number} is in ${d.currency}; a ${input.kind} settles ${p.doc}s in its own currency.`);
    const left = open.get(d.id) ?? 0;
    if (a.amount > left) throw new KernelError(`${d.number} has ${money(left)} open, less than ${money(a.amount)}.`);
  }
  // What each settlement takes off the books in the company's currency: what was booked for it. All that's open takes
  // all that's left, so nothing is left behind by rounding.
  const today = (n: number) => (rate ? convert(n, rate, currency, b.currency) : n);
  const values = new Map<string, number>();
  for (const a of allocations) {
    const d = docs.find((x) => x.id === a.documentId)!;
    values.set(a.documentId, !d.rate ? a.amount : a.amount === open.get(d.id) ? await openValue(tx, w, d.id) : convert(a.amount, d.rate, currency, b.currency));
  }
  const role = async (r: string) => {
    const [x] = await tx.unsafe<{ id: string }[]>(`select id from ${S(w)}.book_accounts where role = $1`, [r]);
    if (!x) throw new KernelError(`The books have no account for ${r.replace(/_/g, " ")}. Start the books first.`);
    return x.id;
  };
  const receipt = input.kind === "receipt";
  const owedAccount = await role(receipt ? "receivable" : "payable");
  // What the party owes moves on the side opposite the money: by settlement, at its booked value, and the rest at today's.
  const partyLines: LineInput[] = allocations.map((a) => ({ accountId: owedAccount, [receipt ? "credit" : "debit"]: a.amount, value: values.get(a.documentId), memo: party.name }));
  if (brings > settled) partyLines.push({ accountId: owedAccount, [receipt ? "credit" : "debit"]: brings - settled, value: today(brings - settled), memo: party.name });
  const lines: LineInput[] = receipt
    ? [{ accountId: account.id, debit: input.amount, value: today(input.amount) }, ...(withheld ? [{ accountId: await role(W!.receivable), debit: withheld, value: today(withheld), memo: `${W!.name} deducted by the customer` }] : []), ...partyLines]
    : [...partyLines, { accountId: account.id, credit: input.amount, value: today(input.amount) }];
  if (rate) {
    const debits = lines.reduce((n, l) => n + (l.debit ? l.value! : 0), 0);
    const credits = lines.reduce((n, l) => n + (l.credit ? l.value! : 0), 0);
    const diff = debits - credits;
    if (diff > 0) lines.push({ accountId: await role("fx_gain"), credit: diff, home: true, memo: "Exchange gain" });
    if (diff < 0) lines.push({ accountId: await role("fx_loss"), debit: -diff, home: true, memo: "Exchange loss" });
  } else for (const l of lines) delete l.value;
  // The payment row needs the journal's number, and the journal the payment's id: the id is chosen first.
  const id = crypto.randomUUID();
  const memo = (input.memo ?? "").trim();
  const posted = await postGenerated(tx, w, {
    kind: input.kind,
    date: input.date,
    memo: `${receipt ? "Receipt from" : "Payment to"} ${party.name}${memo ? ` · ${memo}` : ""}`,
    source: { payment: id },
    ...(rate ? { currency, rate } : {}),
    lines,
  });
  await tx.unsafe(`insert into ${S(w)}.book_payments (id, kind, party, number, date, account, amount, withheld, currency, rate, memo, journal, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`, [
    id, input.kind, party.id, posted.number, input.date, account.id, input.amount, withheld, currency, rate, memo, posted.id, w.person,
  ] as never[]);
  for (const a of allocations)
    await tx.unsafe(`insert into ${S(w)}.book_allocations (payment, document, amount, value) values ($1, $2, $3, $4)`, [id, a.documentId, a.amount, values.get(a.documentId)!]);
  await logEvent(tx, w.company, {
    at: w.now ?? new Date(),
    who: w.person,
    event: "payment.recorded",
    details: {
      kind: input.kind,
      number: posted.number,
      party: party.name,
      amount: input.amount,
      withheld,
      settles: allocations.map((a) => ({ number: docs.find((d) => d.id === a.documentId)!.number, amount: a.amount })),
      ...(rate ? { currency, rate } : {}),
    },
  });
  return { id, number: posted.number };
}

// Reverses a receipt or payment: its journal is reversed (once), and what it settled is open again.
export async function reversePayment(tx: Tx, w: Who, id: string, on?: string): Promise<{ id: string; number: string }> {
  await mustPost(tx, w);
  const [p] = isId(id) ? await tx.unsafe<{ number: string; journal: string; reversed_by: string | null }[]>(`select number, journal, reversed_by from ${S(w)}.book_payments where id = $1 for update`, [id]) : [];
  if (!p) throw new KernelError("That receipt or payment doesn't exist.");
  if (p.reversed_by) throw new KernelError(`${p.number} is already reversed.`);
  const reversal = await reverseJournal(tx, w, p.journal, on);
  await tx.unsafe(`update ${S(w)}.book_payments set reversed_by = $2 where id = $1`, [id, reversal.id]);
  return reversal;
}

export type PaymentView = {
  id: string;
  kind: PaymentKind;
  number: string;
  partyId: string;
  partyName: string;
  date: string;
  accountName: string;
  amount: number;
  withheld: number;
  currency: string;
  rate: string | null;
  memo: string;
  reversed: boolean;
  settled: { documentId: string; number: string | null; amount: number }[];
};

export async function listPayments(tx: Tx, w: Who, kind: PaymentKind, opts: { partyId?: string } = {}): Promise<PaymentView[]> {
  await mustRead(tx, w);
  const list = await tx.unsafe<Omit<PaymentView, "settled">[]>(
    `select p.id, p.kind, p.number, p.party as "partyId", pa.name as "partyName", to_char(p.date, 'YYYY-MM-DD') as date, a.name as "accountName", p.amount::float8 as amount,
       p.withheld::float8 as withheld, p.currency, p.rate::text as rate, p.memo, p.reversed_by is not null as reversed
     from ${S(w)}.book_payments p join ${S(w)}.book_parties pa on pa.id = p.party join ${S(w)}.book_accounts a on a.id = p.account
     where p.kind = $1 and ($2::uuid is null or p.party = $2::uuid) order by p.date desc, p.created_at desc, p.seq desc`,
    [kind, opts.partyId ?? null],
  );
  const ids = list.map((x) => x.id);
  const allocs = ids.length
    ? await tx.unsafe<{ payment: string; documentId: string; number: string | null; amount: number }[]>(
        `select a.payment, a.document as "documentId", d.number, a.amount::float8 as amount from ${S(w)}.book_allocations a join ${S(w)}.book_documents d on d.id = a.document where a.payment = any($1::uuid[]) order by d.seq`,
        [ids],
      )
    : [];
  return list.map((p) => ({ ...p, settled: allocs.filter((a) => a.payment === p.id).map(({ payment: _p, ...a }) => a) }));
}
