import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import { bookDocuments, bookParties, bookPayments } from "@/db/schema";
import { gstinProblem, stateName } from "@/lib/india";
import { record } from "../audit";
import { AccessError, KernelError, type KernelCtx } from "../context";
import { atomic, type Tx } from "../tx";
import { mustPost, mustRead } from "./access";

// Customers and suppliers (0.7, A3 and A4). The books keep their own list (decided Dec 5): an app's row may link to
// one later (A6). A party is put away, never removed, so its old documents still read.

export type PartyKind = "customer" | "supplier";
export type PartyInput = { name: string; gstin?: string; state?: string; address?: string; email?: string; pan?: string; tdsSection?: string; active?: boolean };
export type Party = { id: string; kind: PartyKind; name: string; gstin: string; state: string; address: string; email: string; pan: string; tdsSection: string; active: boolean; owed: number };

const clean = (s: unknown) => (typeof s === "string" ? s.trim() : "");

// What each party owes us (a customer) or we owe them (a supplier): posted invoices or bills, less credit or debit
// notes, less what was received or paid and not reversed. TDS deducted counts as settled.
async function owedBy(tx: Tx, kind: PartyKind) {
  const [up, down, pay] = kind === "customer" ? ["invoice", "credit_note", "receipt"] : ["bill", "debit_note", "payment"];
  const docs = await tx
    .select({ partyId: bookDocuments.partyId, net: sql<string>`sum(case when ${bookDocuments.kind} = ${up} then ${bookDocuments.total} - ${bookDocuments.tds} else -(${bookDocuments.total} - ${bookDocuments.tds}) end)` })
    .from(bookDocuments)
    .where(and(eq(bookDocuments.status, "posted"), sql`${bookDocuments.kind} in (${up}, ${down})`))
    .groupBy(bookDocuments.partyId);
  const paid = await tx
    .select({ partyId: bookPayments.partyId, sum: sql<string>`sum(${bookPayments.amount} + ${bookPayments.tds})` })
    .from(bookPayments)
    .where(and(eq(bookPayments.kind, pay), isNull(bookPayments.reversedBy)))
    .groupBy(bookPayments.partyId);
  const owed = new Map<string, number>();
  for (const d of docs) owed.set(d.partyId, Number(d.net));
  for (const p of paid) owed.set(p.partyId, (owed.get(p.partyId) ?? 0) - Number(p.sum));
  return owed;
}

export async function listParties(tx: Tx, ctx: KernelCtx, kind: PartyKind): Promise<Party[]> {
  await mustRead(tx, ctx);
  const list = await tx.select().from(bookParties).where(eq(bookParties.kind, kind)).orderBy(asc(bookParties.name));
  const owed = await owedBy(tx, kind);
  return list.map((p) => ({ id: p.id, kind: p.kind as PartyKind, name: p.name, gstin: p.gstin, state: p.state, address: p.address, email: p.email, pan: p.pan, tdsSection: p.tdsSection, active: p.active, owed: owed.get(p.id) ?? 0 }));
}

export async function getParty(tx: Tx, ctx: KernelCtx, id: string) {
  await mustRead(tx, ctx);
  const [p] = await tx.select().from(bookParties).where(eq(bookParties.id, id));
  if (!p) throw new AccessError("That customer or supplier doesn't exist.");
  return p;
}

// A new party, or changes to one. A GSTIN must be a real one; it sets the party's state.
export async function saveParty(tx: Tx, ctx: KernelCtx, kind: PartyKind, input: PartyInput & { id?: string }) {
  return atomic(tx, async (tx) => {
    await mustPost(tx, ctx);
    if (kind !== "customer" && kind !== "supplier") throw new KernelError("Pick customer or supplier.");
    const was = input.id ? (await tx.select().from(bookParties).where(and(eq(bookParties.id, input.id), eq(bookParties.kind, kind))).for("update"))[0] : null;
    if (input.id && !was) throw new AccessError("That customer or supplier doesn't exist.");
    const name = input.name === undefined && was ? was.name : clean(input.name);
    if (!name) throw new KernelError("Name is required.");
    const gstin = input.gstin === undefined && was ? was.gstin : clean(input.gstin).toUpperCase();
    if (gstin) {
      const problem = gstinProblem(gstin);
      if (problem) throw new KernelError(problem);
    }
    let state = input.state === undefined && was ? was.state : clean(input.state);
    if (gstin) state = gstin.slice(0, 2);
    if (state && !stateName(state)) throw new KernelError("Pick a state.");
    const pan = input.pan === undefined && was ? was.pan : clean(input.pan).toUpperCase() || (gstin ? gstin.slice(2, 12) : "");
    if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) throw new KernelError("A PAN is five letters, four digits and a letter, such as ABCDE1234F.");
    const next = {
      name,
      gstin,
      state,
      pan,
      address: input.address === undefined && was ? was.address : clean(input.address),
      email: input.email === undefined && was ? was.email : clean(input.email),
      tdsSection: input.tdsSection === undefined && was ? was.tdsSection : clean(input.tdsSection),
      active: input.active ?? was?.active ?? true,
    };
    const [same] = await tx
      .select({ id: bookParties.id })
      .from(bookParties)
      .where(and(eq(bookParties.kind, kind), sql`lower(${bookParties.name}) = lower(${name})`, was ? ne(bookParties.id, was.id) : undefined));
    if (same) throw new KernelError(`There's already a ${kind} called ${name}.`);
    if (!was) {
      const [made] = await tx.insert(bookParties).values({ workspaceId: ctx.workspaceId, kind, ...next }).returning({ id: bookParties.id });
      await record(tx, ctx, { who: ctx.actor.email, event: "party.added", details: { kind, name, gstin: gstin || null } });
      return { id: made!.id };
    }
    const changes = (Object.keys(next) as (keyof typeof next)[]).filter((k) => next[k] !== was[k]).map((k) => ({ what: k, from: was[k], to: next[k] }));
    if (!changes.length) return { id: was.id };
    await tx.update(bookParties).set(next).where(eq(bookParties.id, was.id));
    await record(tx, ctx, { who: ctx.actor.email, event: "party.changed", details: { kind, name: was.name, changes } });
    return { id: was.id };
  });
}
