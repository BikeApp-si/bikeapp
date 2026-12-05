import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { bookAccounts, bookDocuments, bookParties, capabilities } from "@/db/schema";
import { gstRatesOn, rateLabel } from "@/lib/india";
import type { AuditInput } from "../audit";
import type { KernelCtx, Work } from "../context";
import type { CapabilityFile } from "../schema/file";
import type { Tx } from "../tx";
import { booksRoleOf } from "./access";
import { DOC_NAMES, writeDraft, type DocKind } from "./documents";

// Apps post to the books (0.7, A6). A rule's draft_in_books action raises a draft invoice or bill from an app's row,
// once per row; it waits in the Inbox of everyone who may post (admins and accountants), and a person posts it. The
// kernel checks the action against the chart of accounts when the rule is saved, and again when it runs: an account
// that's gone or a rate that no longer applies skips the draft and the rule's entry says why. A rule never posts.

type Kind = "invoice" | "bill";
const PARTY: Record<Kind, "customer" | "supplier"> = { invoice: "customer", bill: "supplier" };
// The kinds of account each document's lines may post to: sales to income; a bill to an expense, or to an asset
// (a laptop bought).
const ACCOUNT_KINDS: Record<Kind, string[]> = { invoice: ["income"], bill: ["expense", "asset"] };
const KIND_WORDS: Record<Kind, string> = { invoice: "income", bill: "an expense or asset" };

export type RuleDraft = {
  capabilityId: string;
  capability: string; // the app's name, for the draft's memo
  rowId: string;
  row: string; // the row's title
  rule: string; // sourceKey:ruleId, so a rule raises one draft per row
  ruleId: string;
  document: Kind;
  party: string;
  date: string;
  reference: string;
  lines: { description: string; amount: unknown; account: string; hsn?: string; gstRate: number }[];
};

// What the rule's entry says it did, and the draft's id when it raised one.
export async function draftFromRule(w: Work, d: RuleDraft): Promise<{ did: string; id?: string; entry?: AuditInput }> {
  const tx = w.tx;
  const word = d.document === "invoice" ? "an invoice" : "a bill";
  const accounts = await tx.select().from(bookAccounts);
  if (!accounts.length) return { did: `skipped ${word}: the books aren't started` };
  const [already] = await tx
    .select({ id: bookDocuments.id })
    .from(bookDocuments)
    .where(and(eq(bookDocuments.sourceRowId, d.rowId), eq(bookDocuments.sourceRule, d.rule)));
  if (already) return { did: `${word} for it is already in Accounts` };
  const party = d.party.trim();
  if (!party) return { did: `skipped ${word}: no ${PARTY[d.document]} on the row` };
  const rates = gstRatesOn(d.date);
  const lines = [];
  for (const l of d.lines) {
    const a = accounts.find((x) => x.code === l.account);
    if (!a || !a.active) return { did: `skipped ${word}: the chart of accounts has no account ${l.account} in use` };
    if (!ACCOUNT_KINDS[d.document].includes(a.kind)) return { did: `skipped ${word}: ${a.code} ${a.name} isn't ${KIND_WORDS[d.document]} account` };
    if (!rates.includes(l.gstRate)) return { did: `skipped ${word}: GST of ${rateLabel(l.gstRate)} doesn't apply on ${d.date}` };
    if (typeof l.amount !== "number" || !Number.isSafeInteger(l.amount) || l.amount <= 0) return { did: `skipped ${word}: its amount is empty or not above zero` };
    lines.push({ description: l.description.trim() || d.row, hsn: l.hsn ?? "", quantity: 1, rate: l.amount, gstRate: l.gstRate, accountId: a.id });
  }
  const kind = PARTY[d.document];
  const [found] = await tx.select({ id: bookParties.id }).from(bookParties).where(and(eq(bookParties.kind, kind), sql`lower(${bookParties.name}) = lower(${party})`));
  const partyId = found?.id ?? (await tx.insert(bookParties).values({ workspaceId: w.ctx.workspaceId, kind, name: party }).returning({ id: bookParties.id }))[0]!.id;
  const made = await writeDraft(
    tx,
    w.ctx.workspaceId,
    null,
    { kind: d.document as DocKind, partyId, date: d.date, memo: `${d.capability} · ${d.row}`, partyRef: d.document === "bill" ? d.reference : "", lines },
    { capabilityId: d.capabilityId, rowId: d.rowId, rule: d.rule },
  );
  const entry: AuditInput = {
    who: `rule:${d.ruleId}`,
    event: "document.drafted",
    details: { kind: d.document, party, new: !found, from: `${d.capability}/${d.row}` },
    at: w.now,
  };
  return { did: `drafted ${word} to ${party} in Accounts`, id: made.id, entry };
}

// The kernel's check of every draft_in_books action in the files a change leaves, against the books as they are.
export async function booksProblems(tx: Tx, files: Iterable<CapabilityFile>, today: string): Promise<string[]> {
  const actions = [...files].flatMap((f) => f.rules.flatMap((r) => r.actions.flatMap((a) => (a.kind === "draft_in_books" ? [{ rule: r, a }] : []))));
  if (!actions.length) return [];
  const accounts = await tx.select().from(bookAccounts);
  if (!accounts.length) return [`“${actions[0]!.rule.text}” drafts in Accounts, but the books aren't started. Start them in Accounts first.`];
  const rates = gstRatesOn(today);
  const problems: string[] = [];
  for (const { rule, a } of actions) {
    for (const l of a.lines) {
      const acc = accounts.find((x) => x.code === l.account);
      if (!acc) problems.push(`“${rule.text}”: the chart of accounts has no account ${l.account}.`);
      else if (!acc.active) problems.push(`“${rule.text}”: ${acc.code} ${acc.name} is no longer in use.`);
      else if (!ACCOUNT_KINDS[a.document].includes(acc.kind)) problems.push(`“${rule.text}”: ${acc.code} ${acc.name} isn't ${KIND_WORDS[a.document]} account, so ${a.document === "invoice" ? "an invoice" : "a bill"} can't post to it.`);
      if (!rates.includes(l.gstRate)) problems.push(`“${rule.text}”: GST is one of ${rates.map(rateLabel).join(", ")} today.`);
    }
  }
  return [...new Set(problems)];
}

export type DraftToPost = { id: string; kind: Kind; party: string; total: number; date: string; capabilityId: string | null; capability: string; memo: string };

// Drafts rules raised that wait on this person: everyone who may post sees them all; a viewer and everyone else, none.
export async function draftsToPost(tx: Tx, ctx: KernelCtx): Promise<DraftToPost[]> {
  const role = await booksRoleOf(tx, ctx);
  if (role !== "admin" && role !== "accountant") return [];
  const list = await tx
    .select({ d: bookDocuments, party: bookParties.name, capability: capabilities.name })
    .from(bookDocuments)
    .innerJoin(bookParties, eq(bookParties.id, bookDocuments.partyId))
    .leftJoin(capabilities, eq(capabilities.id, bookDocuments.sourceCapabilityId))
    .where(and(eq(bookDocuments.status, "draft"), isNotNull(bookDocuments.sourceRowId)))
    .orderBy(asc(bookDocuments.createdAt), asc(bookDocuments.id));
  return list.map(({ d, party, capability }) => ({
    id: d.id,
    kind: d.kind as Kind,
    party,
    total: d.total,
    date: d.date,
    capabilityId: d.sourceCapabilityId,
    capability: capability ?? "",
    memo: d.memo,
  }));
}

export const draftName = (kind: Kind) => DOC_NAMES[kind];

// What the logic writer may post to (logic-writer@8): the income, expense and asset accounts in use, by code, and
// today's GST rates as per cents. Null when the books aren't started, so the logic writer stays at version 7.
export async function booksForAi(tx: Tx, today: string): Promise<{ accounts: { code: string; name: string; kind: string }[]; gstRates: number[] } | null> {
  const accounts = await tx.select({ code: bookAccounts.code, name: bookAccounts.name, kind: bookAccounts.kind, active: bookAccounts.active }).from(bookAccounts).orderBy(asc(bookAccounts.code));
  if (!accounts.length) return null;
  return {
    accounts: accounts.filter((a) => a.active && ["income", "expense", "asset"].includes(a.kind)).map(({ code, name, kind }) => ({ code, name, kind })),
    gstRates: gstRatesOn(today).map((r) => r / 100),
  };
}
