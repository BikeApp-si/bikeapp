import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { bookAccounts, bookAllocations, bookDocumentLines, bookDocuments, bookParties, bookPayments, bookSettings } from "@/db/schema";
import { formatMoney } from "@/lib/format";
import { gstRatesOn, hsnProblem, rateLabel, stateName } from "@/lib/india";
import { milli, taxLines } from "@/lib/gst";
import { tdsOn, tdsSection } from "@/lib/tds";

export { milli, taxLines };
import { record } from "../audit";
import { AccessError, KernelError, startWork, type KernelCtx, type Work } from "../context";
import { atomic, type Tx } from "../tx";
import { mustPost, mustRead } from "./access";
import { isDay } from "./dates";
import { postGenerated, type LineInput } from "./journals";

// Tax invoices and credit notes (0.7, A3); bills and debit notes use the same rules (A4). A document is a draft until
// it is posted; then it takes the next number of its series, posts its journal in the same transaction, and never
// changes (the database refuses too). A wrong one is corrected by a credit or debit note against it.
//
// GST: each line's taxable value is quantity × rate; its tax is the line's GST rate of that, as CGST and SGST (half
// each) when the place of supply is the company's own state, else as IGST. Each tax is rounded to the paisa per line;
// the total is rounded to the rupee, the difference kept as round off.

export type DocKind = "invoice" | "credit_note" | "bill" | "debit_note";
export type DocLineInput = { description: string; hsn?: string; quantity: number | string; unit?: string; rate: number; gstRate: number; accountId?: string | null };
export type DocInput = { kind: DocKind; partyId: string; date: string; dueDate?: string | null; placeOfSupply?: string; againstId?: string | null; memo?: string; partyRef?: string; tdsSection?: string; tds?: number; lines: DocLineInput[] };

const PARTY_OF: Record<DocKind, "customer" | "supplier"> = { invoice: "customer", credit_note: "customer", bill: "supplier", debit_note: "supplier" };
export const DOC_NAMES: Record<DocKind, string> = { invoice: "Invoice", credit_note: "Credit note", bill: "Bill", debit_note: "Debit note" };

async function companyState(tx: Tx) {
  const [s] = await tx.select({ state: bookSettings.state }).from(bookSettings);
  return s?.state ?? "";
}

async function roleAccount(tx: Tx, role: string) {
  const [a] = await tx.select({ id: bookAccounts.id }).from(bookAccounts).where(eq(bookAccounts.taxRole, role));
  if (!a) throw new KernelError(`The books have no account for ${role.replace(/_/g, " ")}. Start the books first.`);
  return a.id;
}

// Checks a document against the chart and the rules, and works out its figures. posting: every line needs its HSN or
// SAC, and the company its state.
async function checkDocument(tx: Tx, input: DocInput, posting: boolean) {
  if (!(input.kind in PARTY_OF)) throw new KernelError("There's no such kind of document.");
  if (!isDay(input.date)) throw new KernelError("Date is required.");
  if (input.dueDate && (!isDay(input.dueDate) || input.dueDate < input.date)) throw new KernelError("The due date is on or after the date.");
  const [party] = await tx.select().from(bookParties).where(eq(bookParties.id, input.partyId ?? ""));
  if (!party || party.kind !== PARTY_OF[input.kind]) throw new KernelError(`Pick a ${PARTY_OF[input.kind]}.`);
  if (!input.lines?.length) throw new KernelError("A document needs at least one line.");
  const rates = gstRatesOn(input.date);
  const ids = [...new Set(input.lines.map((l) => l.accountId).filter((a): a is string => !!a))];
  const accounts = ids.length ? await tx.select().from(bookAccounts).where(inArray(bookAccounts.id, ids)) : [];
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const problems: string[] = [];
  input.lines.forEach((l, i) => {
    const n = `Line ${i + 1}`;
    if (!String(l.description ?? "").trim()) problems.push(`${n}: a description is required.`);
    const q = milli(l.quantity);
    if (q === null || q === 0) problems.push(`${n}: a quantity is a number above zero, with up to 3 decimals.`);
    if (!Number.isSafeInteger(l.rate) || l.rate < 0) problems.push(`${n}: a rate is a whole number of paise, not below zero.`);
    if (!rates.includes(l.gstRate)) problems.push(`${n}: GST is one of ${rates.map(rateLabel).join(", ")} on that date.`);
    if (posting && hsnProblem(l.hsn ?? "")) problems.push(`${n}: ${hsnProblem(l.hsn ?? "")}`);
    if (l.accountId) {
      const a = byId.get(l.accountId);
      if (!a) problems.push(`${n}: pick an account.`);
      else if (!a.active) problems.push(`${n}: ${a.name} is no longer in use.`);
    }
  });
  if (problems.length) throw new KernelError(problems[0]!, problems);
  const ours = await companyState(tx);
  if (posting && !ours) throw new KernelError("Set the company's state in Accounts › Setup before posting.");
  const place = (input.placeOfSupply ?? "").trim() || party.state || ours;
  if (place && !stateName(place)) throw new KernelError("Pick a place of supply.");
  const figures = taxLines(input.lines, !place || place === ours);
  // TDS (A4): deducted on bills and their debit notes, at the section's rate unless the person posting says otherwise.
  const section = (input.tdsSection ?? "").trim();
  let tds = 0;
  if (PARTY_OF[input.kind] === "customer") {
    if (section || input.tds) throw new KernelError("TDS is deducted on bills, not on sales.");
  } else {
    if (section && !tdsSection(section)) throw new KernelError("Pick a TDS section.");
    tds = input.tds ?? tdsOn(figures.taxable, tdsSection(section));
    if (!Number.isSafeInteger(tds) || tds < 0) throw new KernelError("TDS is a whole number of paise, not below zero.");
    if (tds > figures.taxable) throw new KernelError("TDS can't be more than the taxable value.");
  }
  return { party, place, figures, section, tds };
}

// A draft document, new or changed. It takes no number and moves nothing.
export async function saveDocument(tx: Tx, ctx: KernelCtx, input: DocInput & { id?: string }) {
  return atomic(tx, async (tx) => {
    await mustPost(tx, ctx);
    return writeDraft(tx, ctx.workspaceId, ctx.actor.id, input);
  });
}

// A6: where a draft came from, when a rule raised it from an app's row.
export type DraftSource = { capabilityId: string; rowId: string; rule: string };

// A draft as the kernel writes it, for a person (saveDocument) or a rule (drafts.ts), checked the same way.
export async function writeDraft(tx: Tx, workspaceId: string, by: string | null, input: DocInput & { id?: string }, source?: DraftSource) {
  const { place, figures, section, tds } = await checkDocument(tx, input, false);
  const head = {
    kind: input.kind,
    partyId: input.partyId,
    date: input.date,
    dueDate: input.dueDate || null,
    placeOfSupply: place,
    againstId: input.againstId || null,
    memo: (input.memo ?? "").trim(),
    partyRef: (input.partyRef ?? "").trim(),
    tdsSection: section,
    tds,
    taxable: figures.taxable,
    cgst: figures.cgst,
    sgst: figures.sgst,
    igst: figures.igst,
    roundOff: figures.roundOff,
    total: figures.total,
  };
  let id = input.id;
  if (id) {
    const [d] = await tx.select().from(bookDocuments).where(eq(bookDocuments.id, id)).for("update");
    if (!d) throw new AccessError("That document doesn't exist.");
    if (d.status !== "draft") throw new KernelError(`A posted ${DOC_NAMES[d.kind as DocKind].toLowerCase()} never changes. Correct it with a note against it.`);
    if (d.kind !== input.kind) throw new KernelError("A document keeps its kind.");
    await tx.delete(bookDocumentLines).where(eq(bookDocumentLines.documentId, id));
    await tx.update(bookDocuments).set(head).where(eq(bookDocuments.id, id));
  } else {
    const from = source ? { sourceCapabilityId: source.capabilityId, sourceRowId: source.rowId, sourceRule: source.rule } : {};
    const [made] = await tx.insert(bookDocuments).values({ workspaceId, ...head, createdBy: by, ...from }).returning({ id: bookDocuments.id });
    id = made!.id;
  }
  await tx.insert(bookDocumentLines).values(
    input.lines.map((l, i) => ({
      workspaceId,
      documentId: id!,
      seq: i + 1,
      description: String(l.description).trim(),
      hsn: (l.hsn ?? "").trim(),
      quantity: String(l.quantity).trim(),
      unit: (l.unit ?? "").trim(),
      rate: l.rate,
      gstRate: l.gstRate,
      accountId: l.accountId || null,
      ...figures.lines[i]!,
    })),
  );
  return { id: id! };
}

export async function deleteDocument(tx: Tx, ctx: KernelCtx, id: string) {
  return atomic(tx, async (tx) => {
    await mustPost(tx, ctx);
    const [d] = await tx.select().from(bookDocuments).where(eq(bookDocuments.id, id)).for("update");
    if (!d) throw new AccessError("That document doesn't exist.");
    if (d.status !== "draft") throw new KernelError(`A posted ${DOC_NAMES[d.kind as DocKind].toLowerCase()} is never removed. Correct it with a note against it.`);
    await tx.delete(bookDocumentLines).where(eq(bookDocumentLines.documentId, id));
    await tx.delete(bookDocuments).where(eq(bookDocuments.id, id));
    return { id };
  });
}

// What is still open on a posted invoice or bill: its total (less TDS deducted on it), less notes against it, less
// what payments not reversed have settled.
export async function openAmounts(tx: Tx, ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const docs = await tx.select({ id: bookDocuments.id, total: bookDocuments.total, tds: bookDocuments.tds }).from(bookDocuments).where(inArray(bookDocuments.id, ids));
  const notes = await tx
    .select({ id: bookDocuments.againstId, sum: sql<string>`sum(${bookDocuments.total} - ${bookDocuments.tds})` })
    .from(bookDocuments)
    .where(and(inArray(bookDocuments.againstId, ids), eq(bookDocuments.status, "posted")))
    .groupBy(bookDocuments.againstId);
  const paid = await tx
    .select({ id: bookAllocations.documentId, sum: sql<string>`sum(${bookAllocations.amount})` })
    .from(bookAllocations)
    .innerJoin(bookPayments, eq(bookPayments.id, bookAllocations.paymentId))
    .where(and(inArray(bookAllocations.documentId, ids), isNull(bookPayments.reversedBy)))
    .groupBy(bookAllocations.documentId);
  const open = new Map(docs.map((d) => [d.id, d.total - d.tds]));
  for (const n of notes) open.set(n.id!, (open.get(n.id!) ?? 0) - Number(n.sum));
  for (const p of paid) open.set(p.id, (open.get(p.id) ?? 0) - Number(p.sum));
  return open;
}

// Posts a draft: numbers it, posts its journal, and locks it.
//   invoice      Dr what the customer owes · Cr each income account · Cr output CGST, SGST or IGST
//   credit note  the other way round, against a posted invoice of the same customer, up to what's open on it
//   bill         Dr each expense account · Dr input CGST, SGST or IGST · Cr what we owe · Cr TDS payable (A4)
//   debit note   the other way round, against a posted bill
export async function postDocument(tx: Tx, ctx: KernelCtx, id: string) {
  return atomic(tx, async (tx) => {
    const w = await startWork(tx, ctx);
    await mustPost(tx, ctx);
    return postDocumentIn(w, id);
  });
}

async function postDocumentIn(w: Work, id: string) {
  const tx = w.tx;
  const [d] = await tx.select().from(bookDocuments).where(eq(bookDocuments.id, id)).for("update");
  if (!d) throw new AccessError("That document doesn't exist.");
  if (d.status !== "draft") throw new KernelError(`${d.number} is already posted.`);
  const kind = d.kind as DocKind;
  const lines = await tx.select().from(bookDocumentLines).where(eq(bookDocumentLines.documentId, id)).orderBy(asc(bookDocumentLines.seq));
  const input: DocInput = { kind, partyId: d.partyId, date: d.date, placeOfSupply: d.placeOfSupply, tdsSection: d.tdsSection, tds: d.tds, lines: lines.map((l) => ({ description: l.description, hsn: l.hsn, quantity: l.quantity, rate: l.rate, gstRate: l.gstRate, accountId: l.accountId })) };
  const { party, figures } = await checkDocument(tx, input, true);
  const note = kind === "credit_note" || kind === "debit_note";
  if (kind === "bill") {
    if (!d.partyRef) throw new KernelError("Put in the supplier's own number for this bill.");
    const [twice] = await tx.select({ number: bookDocuments.number }).from(bookDocuments).where(and(eq(bookDocuments.kind, "bill"), eq(bookDocuments.partyId, d.partyId), eq(bookDocuments.partyRef, d.partyRef), eq(bookDocuments.status, "posted")));
    if (twice) throw new KernelError(`${party.name}'s bill ${d.partyRef} is already in the books, as ${twice.number}.`);
  }
  if (note) {
    const [against] = d.againstId ? await tx.select().from(bookDocuments).where(eq(bookDocuments.id, d.againstId)).for("update") : [];
    const want = kind === "credit_note" ? "invoice" : "bill";
    if (!against || against.kind !== want || against.status !== "posted" || against.partyId !== d.partyId) throw new KernelError(`A ${DOC_NAMES[kind].toLowerCase()} is against a posted ${want} of the same ${PARTY_OF[kind]}.`);
    const open = (await openAmounts(tx, [against.id])).get(against.id) ?? 0;
    if (figures.total > open) throw new KernelError(`${against.number} has ${formatMoney(open, w.loaded.formats)} open, less than this ${DOC_NAMES[kind].toLowerCase()}'s ${formatMoney(figures.total, w.loaded.formats)}.`);
  }
  const sales = kind === "invoice" || kind === "credit_note";
  const defaultAccount = await roleAccount(tx, sales ? "sales" : "purchases");
  const party_ = await roleAccount(tx, sales ? "receivable" : "payable");
  const taxes = sales ? ["output_cgst", "output_sgst", "output_igst"] : ["input_cgst", "input_sgst", "input_igst"];
  const [cg, sg, ig] = await Promise.all(taxes.map((t) => roleAccount(tx, t)));
  // The side each amount goes on for an invoice or a bill; a note swaps them.
  const income = sales !== note; // Cr income or output tax for an invoice and a debit note
  const side = (credit: boolean, accountId: string, amount: number, memo = ""): LineInput => (credit ? { accountId, credit: amount, memo } : { accountId, debit: amount, memo });
  const journal: LineInput[] = [side(!income, party_, figures.total - d.tds, party.name)];
  lines.forEach((l, i) => journal.push(side(income, l.accountId ?? defaultAccount, figures.lines[i]!.taxable, l.description)));
  journal.push(side(income, cg!, figures.cgst), side(income, sg!, figures.sgst), side(income, ig!, figures.igst));
  if (d.tds) journal.push(side(!income, await roleAccount(tx, "tds_payable"), d.tds, d.tdsSection ? `TDS ${d.tdsSection}` : "TDS"));
  if (figures.roundOff) journal.push(side(figures.roundOff > 0 === income, await roleAccount(tx, "round_off"), Math.abs(figures.roundOff)));
  const posted = await postGenerated(w, { kind, date: d.date, memo: `${DOC_NAMES[kind]} · ${party.name}${d.partyRef ? ` · ${d.partyRef}` : ""}`, sourceId: id, lines: journal });
  await tx.update(bookDocuments).set({ status: "posted", number: posted.number, journalId: posted.id, postedAt: w.now, taxable: figures.taxable, cgst: figures.cgst, sgst: figures.sgst, igst: figures.igst, roundOff: figures.roundOff, total: figures.total }).where(eq(bookDocuments.id, id));
  await record(tx, w.ctx, { who: w.ctx.actor.email, event: "document.posted", details: { kind, number: posted.number, party: party.name, total: figures.total, date: d.date }, at: w.now });
  return { id, number: posted.number };
}

// Saves and posts in one go (the form's Post).
export async function postNewDocument(tx: Tx, ctx: KernelCtx, input: DocInput & { id?: string }) {
  return atomic(tx, async (tx) => {
    const { id } = await saveDocument(tx, ctx, input);
    return postDocument(tx, ctx, id);
  });
}

export type DocumentView = {
  id: string;
  kind: DocKind;
  number: string | null;
  partyId: string;
  partyName: string;
  partyRef: string;
  date: string;
  dueDate: string | null;
  placeOfSupply: string;
  againstId: string | null;
  againstNumber: string | null;
  memo: string;
  status: "draft" | "posted";
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
  tdsSection: string;
  tds: number;
  open: number | null;
  journalId: string | null;
};

function viewOf(d: typeof bookDocuments.$inferSelect, partyName: string, open: number | null, againstNumber: string | null): DocumentView {
  return {
    id: d.id,
    kind: d.kind as DocKind,
    number: d.number,
    partyId: d.partyId,
    partyName,
    partyRef: d.partyRef,
    date: d.date,
    dueDate: d.dueDate,
    placeOfSupply: d.placeOfSupply,
    againstId: d.againstId,
    againstNumber,
    memo: d.memo,
    status: d.status as "draft" | "posted",
    taxable: d.taxable,
    cgst: d.cgst,
    sgst: d.sgst,
    igst: d.igst,
    roundOff: d.roundOff,
    total: d.total,
    tdsSection: d.tdsSection,
    tds: d.tds,
    open,
    journalId: d.journalId,
  };
}

// Documents of some kinds, newest first, each with what's open on it (invoices and bills, once posted).
export async function listDocuments(tx: Tx, ctx: KernelCtx, kinds: DocKind[], opts: { partyId?: string } = {}) {
  await mustRead(tx, ctx);
  const docs = await tx
    .select({ d: bookDocuments, party: bookParties.name })
    .from(bookDocuments)
    .innerJoin(bookParties, eq(bookParties.id, bookDocuments.partyId))
    .where(and(inArray(bookDocuments.kind, kinds), opts.partyId ? eq(bookDocuments.partyId, opts.partyId) : undefined))
    .orderBy(desc(bookDocuments.date), desc(bookDocuments.createdAt));
  const owing = docs.filter((x) => x.d.status === "posted" && (x.d.kind === "invoice" || x.d.kind === "bill")).map((x) => x.d.id);
  const open = await openAmounts(tx, owing);
  const numbers = new Map(docs.map((x) => [x.d.id, x.d.number]));
  return docs.map((x) => viewOf(x.d, x.party, open.get(x.d.id) ?? null, x.d.againstId ? (numbers.get(x.d.againstId) ?? null) : null));
}

export async function getDocument(tx: Tx, ctx: KernelCtx, id: string) {
  await mustRead(tx, ctx);
  const [x] = await tx.select({ d: bookDocuments, party: bookParties }).from(bookDocuments).innerJoin(bookParties, eq(bookParties.id, bookDocuments.partyId)).where(eq(bookDocuments.id, id));
  if (!x) throw new AccessError("That document doesn't exist.");
  const lines = await tx
    .select({ l: bookDocumentLines, account: bookAccounts.name })
    .from(bookDocumentLines)
    .leftJoin(bookAccounts, eq(bookAccounts.id, bookDocumentLines.accountId))
    .where(eq(bookDocumentLines.documentId, id))
    .orderBy(asc(bookDocumentLines.seq));
  const owes = x.d.status === "posted" && (x.d.kind === "invoice" || x.d.kind === "bill");
  const open = owes ? ((await openAmounts(tx, [id])).get(id) ?? 0) : null;
  const [against] = x.d.againstId ? await tx.select({ number: bookDocuments.number }).from(bookDocuments).where(eq(bookDocuments.id, x.d.againstId)) : [];
  const notes = await tx.select({ id: bookDocuments.id, kind: bookDocuments.kind, number: bookDocuments.number, total: bookDocuments.total, date: bookDocuments.date }).from(bookDocuments).where(and(eq(bookDocuments.againstId, id), eq(bookDocuments.status, "posted")));
  const settled = await tx
    .select({ paymentId: bookPayments.id, number: bookPayments.number, date: bookPayments.date, amount: bookAllocations.amount, reversed: bookPayments.reversedBy })
    .from(bookAllocations)
    .innerJoin(bookPayments, eq(bookPayments.id, bookAllocations.paymentId))
    .where(eq(bookAllocations.documentId, id));
  return {
    document: viewOf(x.d, x.party.name, open, against?.number ?? null),
    party: { id: x.party.id, name: x.party.name, gstin: x.party.gstin, state: x.party.state, address: x.party.address, email: x.party.email },
    lines: lines.map(({ l, account }) => ({ description: l.description, hsn: l.hsn, quantity: l.quantity, unit: l.unit, rate: l.rate, gstRate: l.gstRate, accountId: l.accountId, accountName: account, taxable: l.taxable, cgst: l.cgst, sgst: l.sgst, igst: l.igst })),
    notes,
    settled: settled.filter((s) => !s.reversed).map(({ reversed: _r, ...s }) => s),
  };
}
