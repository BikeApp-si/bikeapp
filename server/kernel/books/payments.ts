import { and, desc, eq, inArray } from "drizzle-orm";
import { bookAccounts, bookAllocations, bookDocuments, bookParties, bookPayments } from "@/db/schema";
import { formatMoney } from "@/lib/format";
import { record } from "../audit";
import { AccessError, KernelError, startWork, type KernelCtx } from "../context";
import { atomic, type Tx } from "../tx";
import { mustPost, mustRead } from "./access";
import { isDay } from "./dates";
import { openAmounts } from "./documents";
import { postGenerated, reverseJournal } from "./journals";

// Receipts from customers (0.7, A3) and payments to suppliers (A4). Posted as soon as recorded, with the next number of
// their series. Each settles open invoices or bills, never more than is open on one (the documents are locked while
// it's worked out) and never more than it brings; what's left stays on the party's account. A wrong one is reversed,
// which posts an equal and opposite journal and frees what it settled.
//   receipt  Dr bank or cash · Dr TDS receivable (what the customer deducted) · Cr what customers owe
//   payment  Dr what we owe · Cr bank or cash

export type PaymentKind = "receipt" | "payment";
export type PaymentInput = { kind: PaymentKind; partyId: string; date: string; accountId: string; amount: number; tds?: number; memo?: string; allocations: { documentId: string; amount: number }[] };

const PARTY: Record<PaymentKind, { party: string; doc: string }> = { receipt: { party: "customer", doc: "invoice" }, payment: { party: "supplier", doc: "bill" } };
const whole = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

export async function recordPayment(tx: Tx, ctx: KernelCtx, input: PaymentInput) {
  return atomic(tx, async (tx) => {
    const w = await startWork(tx, ctx);
    await mustPost(tx, ctx);
    const fmt = w.loaded.formats;
    const p = PARTY[input.kind];
    if (!p) throw new KernelError("Pick receipt or payment.");
    if (!isDay(input.date)) throw new KernelError("Date is required.");
    const [party] = await tx.select().from(bookParties).where(eq(bookParties.id, input.partyId ?? ""));
    if (!party || party.kind !== p.party) throw new KernelError(`Pick a ${p.party}.`);
    const tds = input.kind === "receipt" ? (input.tds ?? 0) : 0;
    if (!whole(input.amount) || input.amount <= 0) throw new KernelError("An amount is above zero.");
    if (!whole(tds)) throw new KernelError("TDS is a whole number of paise, not below zero.");
    const [account] = await tx.select().from(bookAccounts).where(eq(bookAccounts.id, input.accountId ?? ""));
    if (!account || account.kind !== "asset" || !account.active) throw new KernelError(`Pick the bank or cash account it ${input.kind === "receipt" ? "came into" : "went out of"}.`);
    const allocations = (input.allocations ?? []).filter((a) => a.amount);
    for (const a of allocations) if (!whole(a.amount)) throw new KernelError("What's settled on each is a whole number of paise, not below zero.");
    const settled = allocations.reduce((n, a) => n + a.amount, 0);
    if (settled > input.amount + tds) throw new KernelError(`That settles ${formatMoney(settled, fmt)}, more than the ${formatMoney(input.amount + tds, fmt)} it brings.`);
    const ids = allocations.map((a) => a.documentId);
    if (new Set(ids).size !== ids.length) throw new KernelError(`Each ${p.doc} is settled once in a ${input.kind}.`);
    const docs = ids.length ? await tx.select().from(bookDocuments).where(inArray(bookDocuments.id, ids)).orderBy(bookDocuments.id).for("update") : [];
    const open = await openAmounts(tx, ids);
    for (const a of allocations) {
      const d = docs.find((x) => x.id === a.documentId);
      if (!d || d.kind !== p.doc || d.status !== "posted" || d.partyId !== party.id) throw new KernelError(`A ${input.kind} settles posted ${p.doc}s of the same ${p.party}.`);
      const left = open.get(d.id) ?? 0;
      if (a.amount > left) throw new KernelError(`${d.number} has ${formatMoney(left, fmt)} open, less than ${formatMoney(a.amount, fmt)}.`);
    }
    const owed = await tx.select({ id: bookAccounts.id, role: bookAccounts.taxRole }).from(bookAccounts).where(inArray(bookAccounts.taxRole, ["receivable", "payable", "tds_receivable"]));
    const role = (r: string) => owed.find((a) => a.role === r)?.id ?? "";
    const lines =
      input.kind === "receipt"
        ? [{ accountId: account.id, debit: input.amount }, ...(tds ? [{ accountId: role("tds_receivable"), debit: tds, memo: "TDS deducted by the customer" }] : []), { accountId: role("receivable"), credit: input.amount + tds, memo: party.name }]
        : [{ accountId: role("payable"), debit: input.amount, memo: party.name }, { accountId: account.id, credit: input.amount }];
    // The payment row needs the journal's number, and the journal the payment's id: the id is chosen first.
    const id = crypto.randomUUID();
    const memo = (input.memo ?? "").trim();
    const posted = await postGenerated(w, { kind: input.kind, date: input.date, memo: `${input.kind === "receipt" ? "Receipt from" : "Payment to"} ${party.name}${memo ? ` · ${memo}` : ""}`, sourceId: id, lines });
    await tx.insert(bookPayments).values({ id, workspaceId: ctx.workspaceId, kind: input.kind, partyId: party.id, number: posted.number, date: input.date, accountId: account.id, amount: input.amount, tds, memo, journalId: posted.id, createdBy: ctx.actor.id });
    if (allocations.length) await tx.insert(bookAllocations).values(allocations.map((a) => ({ workspaceId: ctx.workspaceId, paymentId: id, documentId: a.documentId, amount: a.amount })));
    await record(tx, ctx, {
      who: ctx.actor.email,
      event: "payment.recorded",
      details: { kind: input.kind, number: posted.number, party: party.name, amount: input.amount, tds, settles: allocations.map((a) => ({ number: docs.find((d) => d.id === a.documentId)!.number, amount: a.amount })) },
      at: w.now,
    });
    return { id, number: posted.number };
  });
}

// Reverses a receipt or payment: its journal is reversed (once), and what it settled is open again.
export async function reversePayment(tx: Tx, ctx: KernelCtx, id: string, on?: string) {
  return atomic(tx, async (tx) => {
    await mustPost(tx, ctx);
    const [p] = await tx.select().from(bookPayments).where(eq(bookPayments.id, id)).for("update");
    if (!p) throw new AccessError("That receipt or payment doesn't exist.");
    if (p.reversedBy) throw new KernelError(`${p.number} is already reversed.`);
    const reversal = await reverseJournal(tx, ctx, p.journalId, on);
    await tx.update(bookPayments).set({ reversedBy: reversal.id }).where(eq(bookPayments.id, id));
    return reversal;
  });
}

export type PaymentView = { id: string; kind: PaymentKind; number: string; partyId: string; partyName: string; date: string; accountName: string; amount: number; tds: number; memo: string; reversed: boolean; settled: { documentId: string; number: string | null; amount: number }[] };

export async function listPayments(tx: Tx, ctx: KernelCtx, kind: PaymentKind, opts: { partyId?: string } = {}): Promise<PaymentView[]> {
  await mustRead(tx, ctx);
  const list = await tx
    .select({ p: bookPayments, party: bookParties.name, account: bookAccounts.name })
    .from(bookPayments)
    .innerJoin(bookParties, eq(bookParties.id, bookPayments.partyId))
    .innerJoin(bookAccounts, eq(bookAccounts.id, bookPayments.accountId))
    .where(and(eq(bookPayments.kind, kind), opts.partyId ? eq(bookPayments.partyId, opts.partyId) : undefined))
    .orderBy(desc(bookPayments.date), desc(bookPayments.createdAt));
  const ids = list.map((x) => x.p.id);
  const allocs = ids.length
    ? await tx.select({ paymentId: bookAllocations.paymentId, documentId: bookAllocations.documentId, number: bookDocuments.number, amount: bookAllocations.amount }).from(bookAllocations).innerJoin(bookDocuments, eq(bookDocuments.id, bookAllocations.documentId)).where(inArray(bookAllocations.paymentId, ids))
    : [];
  return list.map(({ p, party, account }) => ({
    id: p.id,
    kind: p.kind as PaymentKind,
    number: p.number,
    partyId: p.partyId,
    partyName: party,
    date: p.date,
    accountName: account,
    amount: p.amount,
    tds: p.tds,
    memo: p.memo,
    reversed: !!p.reversedBy,
    settled: allocs.filter((a) => a.paymentId === p.id).map((a) => ({ documentId: a.documentId, number: a.number, amount: a.amount })),
  }));
}
