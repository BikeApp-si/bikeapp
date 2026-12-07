// Apps post to the books (Bike 1's server/kernel/books/drafts.ts, 0.7 A6). A rule's draft_in_books action raises a
// draft invoice or bill from an app's row, once per row; it waits on everyone who may post (admins and accountants),
// and a person posts it. The kernel checks the action against the chart of accounts and today's tax rates when the
// rule is saved, and again when it runs: an account that's gone or a rate that no longer applies skips the draft and
// the rule's run says why. A rule never posts.
//
// Which rule raised which draft is kept in book_rule_drafts (kernel/company.ts); a draft a person deletes lets the
// rule raise it again, as in Bike 1, where the source was kept on the document itself.
import type { Action, CapabilityFile, Column, Sheet } from "../appfile/file.ts";
import type { Expr } from "../appfile/expr.ts";
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { booksRoleOf, type Tx, type Who } from "./access.ts";
import { DOC_NAMES, saveRuleDraft, type DocLineInput } from "./documents.ts";
import { moneyText } from "./money.ts";
import { booksSetup } from "./setup.ts";
import { ratesOn } from "./tax.ts";

type Kind = "invoice" | "bill";
const PARTY: Record<Kind, "customer" | "supplier"> = { invoice: "customer", bill: "supplier" };
// The kinds of account each document's lines may post to: sales to income; a bill to an expense, or to an asset
// (a laptop bought).
const ACCOUNT_KINDS: Record<Kind, string[]> = { invoice: ["income"], bill: ["expense", "asset"] };
const KIND_WORDS: Record<Kind, string> = { invoice: "income", bill: "an expense or asset" };
const WORD: Record<Kind, string> = { invoice: "an invoice", bill: "a bill" };
// A tax rate in the action is in the pack's scale (pack.rateScale is 100%: 10000 counts hundredths of a per cent, so
// 1800 is 18%), as on a document's line.
const perCent = (rateScale: number | undefined) => (rateScale ?? 10000) / 100;
const labelIn = (rateScale: number | undefined) => (rate: number) => `${rate / perCent(rateScale)}%`;

const S = (company: string) => q(schemaFor(company));
type AccountRow = { id: string; code: string; name: string; kind: string; active: boolean };
const accountsOf = (tx: Tx, company: string) => tx.unsafe<AccountRow[]>(`select id, code, name, kind, active from ${S(company)}.book_accounts order by code`);

// A rule's draft, its expressions already read from the row.
export type RuleDraft = {
  app: string; // the app's id
  appName: string; // for the draft's memo
  rowId: string;
  row: string; // the row's title
  rule: string; // the rule's run key, so a rule raises one draft per row
  document: Kind;
  party: string;
  date: string;
  reference: string; // a bill: the supplier's own number
  lines: { description: string; amount: unknown; account: string; hsn?: string; taxRate: number }[];
};

// What the rule's run says it did, and the draft's id when it raised one.
export async function draftFromRule(tx: Tx, company: string, d: RuleDraft, now: Date = new Date()): Promise<{ did: string; id?: string }> {
  const s = S(company);
  const word = WORD[d.document];
  const accounts = await accountsOf(tx, company);
  if (!accounts.length) return { did: `skipped ${word}: the books aren't started` };
  const [already] = await tx.unsafe(`select 1 from ${s}.book_rule_drafts where app = $1 and row_id = $2 and rule = $3`, [d.app, d.rowId, d.rule]);
  if (already) return { did: `${word} for it is already in Accounts` };
  const party = d.party.trim();
  if (!party) return { did: `skipped ${word}: no ${PARTY[d.document]} on the row` };
  const b = await booksSetup(tx, { company, person: "" });
  const pack = b.packed;
  const rates = ratesOn(pack, d.date, b.rates);
  const lines: DocLineInput[] = [];
  for (const l of d.lines) {
    const a = accounts.find((x) => x.code === l.account);
    if (!a || !a.active) return { did: `skipped ${word}: the chart of accounts has no account ${l.account} in use` };
    if (!ACCOUNT_KINDS[d.document].includes(a.kind)) return { did: `skipped ${word}: ${a.code} ${a.name} isn't ${KIND_WORDS[d.document]} account` };
    if (pack.tax.pattern !== "none" && !rates.includes(l.taxRate)) return { did: `skipped ${word}: ${pack.tax.name} of ${labelIn(pack.rateScale)(l.taxRate)} doesn't apply on ${d.date}` };
    if (typeof l.amount !== "number" || !Number.isSafeInteger(l.amount) || l.amount <= 0) return { did: `skipped ${word}: its amount is empty or not above zero` };
    lines.push({ description: l.description.trim() || d.row, itemCode: l.hsn ?? "", quantity: 1, price: l.amount, taxRate: l.taxRate, accountId: a.id });
  }
  // The rule acts with the authority the admin gave it by saving it; the draft is made by no one.
  const [admin] = await tx.unsafe<{ id: string }[]>(`select id from ${s}.people where admin order by seq limit 1`);
  if (!admin) return { did: `skipped ${word}: no one keeps the books` };
  const kind = PARTY[d.document];
  try {
    const made = await tx.savepoint(async (sp) => {
      const [found] = await sp.unsafe<{ id: string }[]>(`select id from ${s}.book_parties where kind = $1 and lower(name) = lower($2)`, [kind, party]);
      const partyId =
        found?.id ??
        (await sp.unsafe<{ id: string }[]>(`insert into ${s}.book_parties (kind, name, country, currency) values ($1, $2, $3, $4) returning id`, [kind, party, b.country, b.currency]))[0]!.id;
      const w: Who = { company, person: admin.id, now };
      const { id } = await saveRuleDraft(sp, w, { kind: d.document, partyId, date: d.date, memo: `${d.appName} · ${d.row}`, partyRef: d.document === "bill" ? d.reference.trim() : "", lines });
      await sp.unsafe(`insert into ${s}.book_rule_drafts (document, app, row_id, rule) values ($1, $2, $3, $4)`, [id, d.app, d.rowId, d.rule]);
      return { id, added: !found };
    });
    await logEvent(tx, company, { at: now, who: null, app: d.app, event: "document.drafted", details: { kind: d.document, party, new: made.added, from: `${d.appName}/${d.row}`, rule: d.rule } });
    return { did: `drafted ${word} to ${party} in Accounts`, id: made.id };
  } catch (e) {
    if (e instanceof KernelError) return { did: `skipped ${word}: ${e.message}` };
    throw e;
  }
}

// The kernel's check of every draft_in_books action in the files a change leaves, against the books as they are.
export async function booksProblems(tx: Tx, company: string, files: Iterable<CapabilityFile>, today: string): Promise<string[]> {
  const actions = [...files].flatMap((f) => f.rules.flatMap((r) => r.actions.flatMap((a) => (a.kind === "draft_in_books" ? [{ rule: r, a }] : []))));
  if (!actions.length) return [];
  const accounts = await accountsOf(tx, company);
  if (!accounts.length) return [`“${actions[0]!.rule.text}” drafts in Accounts, but the books aren't started. Start them in Accounts first.`];
  const b = await booksSetup(tx, { company, person: "" });
  const pack = b.packed;
  const rates = ratesOn(pack, today, b.rates);
  const problems: string[] = [];
  for (const { rule, a } of actions) {
    for (const l of a.lines) {
      const acc = accounts.find((x) => x.code === l.account);
      if (!acc) problems.push(`“${rule.text}”: the chart of accounts has no account ${l.account}.`);
      else if (!acc.active) problems.push(`“${rule.text}”: ${acc.code} ${acc.name} is no longer in use.`);
      else if (!ACCOUNT_KINDS[a.document].includes(acc.kind)) problems.push(`“${rule.text}”: ${acc.code} ${acc.name} isn't ${KIND_WORDS[a.document]} account, so ${WORD[a.document]} can't post to it.`);
      if (pack.tax.pattern !== "none" && !rates.includes(l.gstRate)) problems.push(`“${rule.text}”: ${pack.tax.name} is one of ${rates.map(labelIn(pack.rateScale)).join(", ")} today.`);
    }
  }
  return [...new Set(problems)];
}

// Only the rules a change adds or changes: one already saved is left alone, whatever the books say now.
export function changedRules(edits: Iterable<{ before: CapabilityFile; after: CapabilityFile }>): CapabilityFile[] {
  return [...edits].map((e) => ({ ...e.after, rules: e.after.rules.filter((r) => JSON.stringify(r) !== JSON.stringify(e.before.rules.find((x) => x.id === r.id))) }));
}

export type DraftToPost = { id: string; kind: Kind; party: string; total: number; totalText: string; date: string; app: string; appName: string; memo: string };

// Drafts rules raised that wait on this person: everyone who may post sees them all; a viewer and everyone else, none.
export async function draftsToPost(tx: Tx, w: Who): Promise<DraftToPost[]> {
  const role = await booksRoleOf(tx, w);
  if (role !== "admin" && role !== "accountant") return [];
  const s = S(w.company);
  const list = await tx.unsafe<{ id: string; kind: Kind; party: string; total: number; currency: string; date: string; app: string; app_name: string | null; memo: string }[]>(
    `select d.id, d.kind, p.name as party, d.total::float8 as total, d.currency, to_char(d.date, 'YYYY-MM-DD') as date, r.app, v.file ->> 'name' as app_name, d.memo
     from ${s}.book_rule_drafts r join ${s}.book_documents d on d.id = r.document join ${s}.book_parties p on p.id = d.party
     left join ${s}.apps a on a.id = r.app left join ${s}.app_versions v on v.app = a.id and v.version = a.version
     where d.status = 'draft' order by d.created_at, d.seq`,
  );
  if (!list.length) return [];
  const { grouping } = await booksSetup(tx, w);
  return list.map((d) => ({ id: d.id, kind: d.kind, party: d.party, total: d.total, totalText: moneyText(d.total, d.currency, grouping), date: d.date, app: d.app, appName: d.app_name ?? "", memo: d.memo }));
}

export const draftName = (kind: Kind) => DOC_NAMES[kind];

// What the logic writer may post to: the income, expense and asset accounts in use, by code, and today's tax rates
// as per cents. Null when the books aren't started, so the logic writer leaves the books out.
export async function booksForAi(tx: Tx, company: string, today: string): Promise<{ accounts: { code: string; name: string; kind: string }[]; taxName: string; taxRates: number[] } | null> {
  const accounts = await accountsOf(tx, company);
  if (!accounts.length) return null;
  const b = await booksSetup(tx, { company, person: "" });
  return {
    accounts: accounts.filter((a) => a.active && ["income", "expense", "asset"].includes(a.kind)).map(({ code, name, kind }) => ({ code, name, kind })),
    taxName: b.packed.tax.name,
    taxRates: ratesOn(b.packed, today, b.rates).map((r) => r / perCent(b.packed.rateScale)),
  };
}

// The logic writer's draft of the action, by name (Bike 1's plans/compile.ts, draft_in_books): expressions are JSON
// written with column names ({"col":"Customer"}) or plain words; money in the currency's units; tax as a per cent,
// made the pack's units by rateScale (the pack's 100%; hundredths of a per cent when left out).
export type BooksDraft = {
  document: Kind;
  party: string;
  date: string | null;
  reference: string | null;
  lines: { description: string; amount: string; account: string; hsn: string | null; gst: number }[];
};

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const byName = <T extends { name: string }>(list: readonly T[] | undefined, n: string) => list?.find((x) => norm(x.name) === norm(n));
const isObj = (e: unknown): e is Record<string, unknown> => typeof e === "object" && e !== null;

// An expression by name, as the kernel's, with column ids. A plain number for money is in the currency's units, so in
// minor units here. (F16 brings Bike 1's whole name resolver, which reads totals and look-ups too.)
function byIds(text: string, files: ReadonlyMap<string, CapabilityFile>, capId: string, sheet: Sheet, where: string, p: string[], money = false): Expr {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text; // a bare word is a literal
  }
  const go = (e: unknown): Expr => {
    if (!isObj(e)) return e as Expr;
    if (typeof e.col === "string") {
      let cols: readonly Column[] = sheet.columns;
      let on = sheet.name;
      let via: Column | undefined;
      if (typeof e.via === "string") {
        via = byName(sheet.columns, e.via);
        const target = via?.type === "link" && via.link ? files.get(via.link.capability ?? capId)?.sheets.find((x) => x.id === via!.link!.sheet) : undefined;
        if (!via || !target) {
          p.push(`${where}: “${e.via}” isn't a link column on ${sheet.name}.`);
          return e as Expr;
        }
        cols = target.columns;
        on = target.name;
      }
      const col = byName(cols, e.col);
      if (!col) p.push(`${where}: ${on} has no column “${e.col}”.`);
      return { col: col?.id ?? e.col, ...(via ? { via: via.id } : {}), ...(e.part === "from" || e.part === "to" ? { part: e.part } : {}) };
    }
    if (typeof e.op === "string" && Array.isArray(e.args)) return { op: e.op, args: e.args.map(go) } as Expr;
    return e as Expr;
  };
  const out = go(parsed);
  return money && typeof out === "number" ? Math.round(out * 100) : out;
}

export function booksAction(b: BooksDraft | null | undefined, files: ReadonlyMap<string, CapabilityFile>, capId: string, sheet: Sheet, where: string, p: string[], rateScale = 10000): Action | null {
  if (!b || !b.lines.length) {
    p.push(`${where}: says what goes on the draft: the customer or supplier and at least one line.`);
    return null;
  }
  const e = (text: string, money = false) => byIds(text, files, capId, sheet, where, p, money);
  return {
    kind: "draft_in_books",
    document: b.document,
    party: e(b.party),
    ...(b.date ? { date: e(b.date) } : {}),
    ...(b.reference ? { reference: e(b.reference) } : {}),
    lines: b.lines.map((l) => ({
      description: e(l.description),
      amount: e(l.amount, true),
      account: l.account.trim(),
      ...(l.hsn?.trim() ? { hsn: l.hsn.trim() } : {}),
      gstRate: Math.round(l.gst * perCent(rateScale)),
    })),
  };
}
