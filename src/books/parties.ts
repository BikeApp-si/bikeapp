// Customers and suppliers (Bike 1's server/kernel/books/parties.ts). The books keep their own list; a party is put
// away, never removed, so its old documents still read. Its tax number is checked as its country pack says, and gives
// its region and its own number where the pack says which characters they are.
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { isCountry } from "../lib/places.ts";
import { mustPost, mustRead, S, type Tx, type Who } from "./access.ts";
import { checkProblem } from "./checks.ts";
import { isKnownCurrency } from "./money.ts";
import { booksSetup, ownOf, regionName, regionOf } from "./setup.ts";

export type PartyKind = "customer" | "supplier";
export type PartyInput = {
  name: string;
  taxNumber?: string;
  region?: string;
  country?: string;
  currency?: string;
  address?: string;
  email?: string;
  ownNumber?: string;
  withholdingSection?: string;
  active?: boolean;
};
// owed: in the party's currency; owedIn: by currency, when some of its documents are in another.
export type Party = {
  id: string;
  kind: PartyKind;
  name: string;
  taxNumber: string;
  region: string;
  country: string | null;
  currency: string;
  ownNumber: string;
  address: string;
  email: string;
  withholdingSection: string;
  active: boolean;
  owed: number;
  owedIn: Record<string, number>;
};

export type PartyRow = {
  id: string;
  kind: PartyKind;
  name: string;
  tax_number: string;
  region: string;
  country: string | null;
  currency: string;
  own_number: string;
  address: string;
  email: string;
  withholding_section: string;
  active: boolean;
};

const COLUMNS = "id, kind, name, tax_number, region, country, currency, own_number, address, email, withholding_section, active";
const clean = (s: unknown) => (typeof s === "string" ? s.trim() : "");
const isId = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);
const NO_PARTY = "That customer or supplier doesn't exist.";

export async function partyRow(tx: Tx, w: Who, id: unknown, lock = false): Promise<PartyRow | null> {
  if (!isId(id)) return null;
  const [p] = await tx.unsafe<PartyRow[]>(`select ${COLUMNS} from ${S(w)}.book_parties where id = $1${lock ? " for update" : ""}`, [id]);
  return p ?? null;
}

// What each party owes us (a customer) or we owe them (a supplier), by currency: posted invoices or bills, less credit
// or debit notes, less what was received or paid and not reversed. What was withheld counts as settled.
async function owedBy(tx: Tx, w: Who, kind: PartyKind) {
  const [up, down, pay] = kind === "customer" ? ["invoice", "credit_note", "receipt"] : ["bill", "debit_note", "payment"];
  const docs = await tx.unsafe<{ party: string; currency: string; net: string }[]>(
    `select party, currency, sum(case when kind = $1 then total - withheld else -(total - withheld) end)::text as net
     from ${S(w)}.book_documents where status = 'posted' and kind in ($1, $2) group by party, currency`,
    [up, down],
  );
  const paid = await tx.unsafe<{ party: string; currency: string; sum: string }[]>(
    `select party, currency, sum(amount + withheld)::text as sum from ${S(w)}.book_payments where kind = $1 and reversed_by is null group by party, currency`,
    [pay],
  );
  const owed = new Map<string, Record<string, number>>();
  const add = (party: string, currency: string, n: number) => {
    const by = owed.get(party) ?? {};
    by[currency] = (by[currency] ?? 0) + n;
    owed.set(party, by);
  };
  for (const d of docs) add(d.party, d.currency, Number(d.net));
  for (const p of paid) add(p.party, p.currency, -Number(p.sum));
  return owed;
}

const viewOf = (p: PartyRow, by: Record<string, number> = {}): Party => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  taxNumber: p.tax_number,
  region: p.region,
  country: p.country,
  currency: p.currency,
  ownNumber: p.own_number,
  address: p.address,
  email: p.email,
  withholdingSection: p.withholding_section,
  active: p.active,
  owed: by[p.currency] ?? 0,
  owedIn: Object.fromEntries(Object.entries(by).filter(([, n]) => n !== 0)),
});

export async function listParties(tx: Tx, w: Who, kind: PartyKind): Promise<Party[]> {
  await mustRead(tx, w);
  const list = await tx.unsafe<PartyRow[]>(`select ${COLUMNS} from ${S(w)}.book_parties where kind = $1 order by name`, [kind]);
  const owed = await owedBy(tx, w, kind);
  return list.map((p) => viewOf(p, owed.get(p.id)));
}

export async function getParty(tx: Tx, w: Who, id: string): Promise<Party> {
  await mustRead(tx, w);
  const p = await partyRow(tx, w, id);
  if (!p) throw new KernelError(NO_PARTY);
  return viewOf(p, (await owedBy(tx, w, p.kind)).get(p.id));
}

// A new party, or changes to one. A tax number must be a real one; it sets the party's region.
export async function saveParty(tx: Tx, w: Who, kind: PartyKind, input: PartyInput & { id?: string }): Promise<{ id: string }> {
  await mustPost(tx, w);
  if (kind !== "customer" && kind !== "supplier") throw new KernelError("Pick customer or supplier.");
  const b = await booksSetup(tx, w);
  const pack = b.packed;
  const found = input.id ? await partyRow(tx, w, input.id, true) : null;
  const was = found && found.kind === kind ? found : null;
  if (input.id && !was) throw new KernelError(NO_PARTY);
  const keep = <K extends keyof PartyRow>(k: K, given: unknown, fresh: () => PartyRow[K]): PartyRow[K] => (given === undefined && was ? was[k] : fresh());
  const name = keep("name", input.name, () => clean(input.name));
  if (!name) throw new KernelError("Name is required.");
  const taxNumber = keep("tax_number", input.taxNumber, () => clean(input.taxNumber).toUpperCase());
  if (taxNumber) {
    const problem = checkProblem(pack.numbers.party?.check ?? "any", taxNumber);
    if (problem) throw new KernelError(problem);
  }
  const country = keep("country", input.country, () => clean(input.country).toUpperCase() || b.country);
  if (country && !isCountry(country)) throw new KernelError("Pick a country from the list.");
  let region = keep("region", input.region, () => clean(input.region));
  if (taxNumber && regionOf(pack, "party", taxNumber)) region = regionOf(pack, "party", taxNumber);
  if (region && !regionName(pack, region)) throw new KernelError(`Pick a ${pack.regionWord}.`);
  const ownNumber = keep("own_number", input.ownNumber, () => clean(input.ownNumber).toUpperCase() || (taxNumber ? ownOf(pack, taxNumber) : ""));
  const own = pack.numbers.partyOwn;
  if (ownNumber && own) {
    const problem = checkProblem(own.check, ownNumber);
    if (problem) throw new KernelError(problem);
  }
  const currency = keep("currency", input.currency, () => clean(input.currency).toUpperCase() || b.currency);
  if (!isKnownCurrency(currency)) throw new KernelError(`${currency} isn't a currency Bike knows.`);
  const next = {
    name,
    tax_number: taxNumber,
    region,
    country,
    currency,
    own_number: ownNumber,
    address: keep("address", input.address, () => clean(input.address)),
    email: keep("email", input.email, () => clean(input.email)),
    withholding_section: keep("withholding_section", input.withholdingSection, () => clean(input.withholdingSection)),
    active: input.active ?? was?.active ?? true,
  };
  const [same] = await tx.unsafe(`select 1 from ${S(w)}.book_parties where kind = $1 and lower(name) = lower($2) and id is distinct from $3`, [kind, name, was?.id ?? null]);
  if (same) throw new KernelError(`There's already a ${kind} called ${name}.`);
  const cols = Object.keys(next) as (keyof typeof next)[];
  const values = cols.map((k) => next[k]) as never[];
  if (!was) {
    const [made] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.book_parties (kind, ${cols.join(", ")}) values ($1, ${cols.map((_, i) => `$${i + 2}`).join(", ")}) returning id`, [kind, ...values]);
    await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, event: "party.added", details: { kind, name, taxNumber: taxNumber || null } });
    return { id: made!.id };
  }
  const changes = cols.filter((k) => next[k] !== was[k]).map((k) => ({ what: k.replace(/_/g, " "), from: was[k], to: next[k] }));
  if (!changes.length) return { id: was.id };
  await tx.unsafe(`update ${S(w)}.book_parties set ${cols.map((k, i) => `${k} = $${i + 2}`).join(", ")} where id = $1`, [was.id, ...values]);
  await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, event: "party.changed", details: { kind, name: was.name, changes } });
  return { id: was.id };
}
