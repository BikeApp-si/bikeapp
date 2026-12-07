// The company's details for its books (Bike 1's server/kernel/books/setup.ts): its tax number and region, its number
// for what it withholds, and the prefix each kind of document numbers from. Everyone who may see the books reads them;
// only an admin changes them. What a tax number is called, how it's checked and which characters name the region all
// come from the company's country pack.
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { companyFormats } from "../kernel/settings.ts";
import { mustAdmin, mustRead, S, type Tx, type Who } from "./access.ts";
import { checkProblem } from "./checks.ts";
import { PREFIXES } from "./journals.ts";
import type { Pack } from "./packs/format.ts";
import { packOf } from "./packs/index.ts";
import { rateLabelFor } from "./tax.ts";

// nexus: the other regions where the company collects tax, for a pack that taxes by where the customer is (the USA).
export type BookSettings = { pack: string; taxNumber: string; region: string; withholdingNumber: string; nexus: string[]; ownRates: number[]; prefixes: Record<string, string> };
export type SettingsChange = Partial<Pick<BookSettings, "taxNumber" | "region" | "withholdingNumber" | "nexus" | "ownRates">> & { prefix?: { kind: string; value: string } };

type Row = { prefixes: Record<string, string> | null; pack: string | null; details: Record<string, unknown> | null };

const text = (v: unknown) => (typeof v === "string" ? v : "");

// A region's name in the pack (a state's, from its code), or null when there's no such region.
export const regionName = (pack: Pack, code: string) => pack.regions.find((r) => r.code === code)?.name ?? null;

const slice = (s: string, at: [number, number] | undefined) => (at ? s.slice(at[0], at[1]) : "");
export const regionOf = (pack: Pack, which: "company" | "party", taxNumber: string) => slice(taxNumber, pack.numbers[which]?.regionFrom);
export const ownOf = (pack: Pack, taxNumber: string) => slice(taxNumber, pack.numbers.party?.ownFrom);

async function readRow(tx: Tx, w: Who, lock = false): Promise<Row | undefined> {
  const [s] = await tx.unsafe<Row[]>(`select prefixes, pack, details from ${S(w)}.book_settings${lock ? " for update" : ""}`);
  return s;
}

function settingsOf(s: Row | undefined): BookSettings {
  const d = s?.details ?? {};
  return { pack: s?.pack ?? "india", taxNumber: text(d.taxNumber), region: text(d.region), withholdingNumber: text(d.withholdingNumber), nexus: Array.isArray(d.nexus) ? (d.nexus as string[]) : [], ownRates: Array.isArray(d.rates) ? (d.rates as number[]) : [], prefixes: { ...PREFIXES, ...s?.prefixes } };
}

export async function getBookSettings(tx: Tx, w: Who): Promise<BookSettings> {
  await mustRead(tx, w);
  return settingsOf(await readRow(tx, w));
}

// What the documents and payments need to know about the company's books: its pack, money and where it is.
export type BooksSetup = BookSettings & { packed: Pack; currency: string; grouping: "standard" | "indian"; country: string | null; rates: number[] };

export async function booksSetup(tx: Tx, w: Who): Promise<BooksSetup> {
  const row = await readRow(tx, w);
  const s = settingsOf(row);
  const packed = packOf(s.pack);
  const f = await companyFormats(tx, w.company);
  const [c] = await tx.unsafe<{ country: string | null }[]>(`select country from ${S(w)}.company`);
  const rates = Array.isArray(row?.details?.rates) ? (row.details.rates as number[]) : [];
  return { ...s, packed, currency: f.currency, grouping: f.grouping, country: c?.country ?? packed.country ?? null, rates };
}

// One field at a time, as it's left or picked. A tax number must be a real one and name the company's region.
export async function changeBookSettings(tx: Tx, w: Who, change: SettingsChange): Promise<{ changed: boolean }> {
  await mustAdmin(tx, w);
  const row = await readRow(tx, w, true);
  const now = settingsOf(row);
  const pack = packOf(now.pack);
  const word = pack.regionWord;
  const n = pack.numbers.company;
  const name = (code: string) => regionName(pack, code) ?? code;
  const next = { ...now, nexus: [...now.nexus], ownRates: [...now.ownRates], prefixes: { ...now.prefixes } };
  if (change.taxNumber !== undefined) {
    const g = change.taxNumber.trim().toUpperCase();
    if (g) {
      if (!n) throw new KernelError("There's no tax number to set in this country.");
      const problem = checkProblem(n.check, g);
      if (problem) throw new KernelError(problem);
      const r = regionOf(pack, "company", g);
      if (r) {
        if (now.region && r !== now.region) throw new KernelError(`That ${n.name} is for ${name(r)}, but the company's ${word} is ${name(now.region)}.`);
        next.region = r;
      }
    }
    next.taxNumber = g;
  }
  if (change.region !== undefined) {
    if (change.region && !regionName(pack, change.region)) throw new KernelError(`Pick a ${word}.`);
    const r = n && next.taxNumber ? regionOf(pack, "company", next.taxNumber) : "";
    if (r && change.region !== r) throw new KernelError(`The ${n!.name} is for ${name(r)}; change the ${n!.name} to change the ${word}.`);
    next.region = change.region;
  }
  if (change.withholdingNumber !== undefined) {
    const t = change.withholdingNumber.trim().toUpperCase();
    const wn = pack.numbers.withholding;
    if (t && !wn) throw new KernelError("Nothing is withheld in this country.");
    const problem = t && wn ? checkProblem(wn.check, t) : null;
    if (problem) throw new KernelError(problem);
    next.withholdingNumber = t;
  }
  if (change.nexus !== undefined) {
    if (!pack.tax.nexus) throw new KernelError(`${pack.tax.name} doesn't depend on where the company collects in this country.`);
    const list = [...new Set(change.nexus.map((c) => c.trim().toUpperCase()).filter(Boolean))].sort();
    const unknown = list.find((c) => !regionName(pack, c));
    if (unknown) throw new KernelError(`Pick a ${word}.`);
    next.nexus = list.filter((c) => c !== next.region);
  }
  if (change.ownRates !== undefined) {
    if (!pack.tax.companyRates) throw new KernelError(`${pack.tax.name} rates are set by law in this country.`);
    const max = pack.rateScale;
    if (change.ownRates.some((r) => !Number.isSafeInteger(r) || r < 0 || r > max)) throw new KernelError(`A ${pack.tax.name} rate is a per cent from 0 to 100.`);
    next.ownRates = [...new Set(change.ownRates)].sort((a, b) => a - b);
  }
  if (change.prefix) {
    const { kind, value } = change.prefix;
    if (!(kind in PREFIXES)) throw new KernelError("There's no such kind of document.");
    const v = value.trim().toUpperCase();
    // With "/26-27/0001" after it, a number stays within 16 characters.
    if (!/^[A-Z0-9-]{1,6}$/.test(v)) throw new KernelError("A prefix is up to 6 letters, digits or dashes.");
    const taken = Object.entries(next.prefixes).find(([k, p]) => k !== kind && p === v);
    if (taken) throw new KernelError(`${v} is already the prefix for ${taken[0].replace(/_/g, " ")}s; each kind needs its own.`);
    next.prefixes[kind] = v;
  }
  const label = { taxNumber: n?.name ?? "tax number", region: word, withholdingNumber: pack.numbers.withholding?.name ?? "withholding number" };
  const changes = (["taxNumber", "region", "withholdingNumber"] as const).filter((k) => next[k] !== now[k]).map((k) => ({ what: label[k], from: now[k], to: next[k] }));
  const prefixChanges = Object.keys(PREFIXES)
    .filter((k) => next.prefixes[k] !== now.prefixes[k])
    .map((k) => ({ what: `${k.replace(/_/g, " ")} prefix`, from: now.prefixes[k]!, to: next.prefixes[k]! }));
  const names = (l: string[]) => l.map(name).join(", ");
  if (next.nexus.join() !== now.nexus.join()) changes.push({ what: `where ${pack.tax.name.toLowerCase()} is collected`, from: names(now.nexus), to: names(next.nexus) });
  const label_ = rateLabelFor(pack);
  if (next.ownRates.join() !== now.ownRates.join()) changes.push({ what: `${pack.tax.name} rates`, from: now.ownRates.map(label_).join(", "), to: next.ownRates.map(label_).join(", ") });
  if (!changes.length && !prefixChanges.length) return { changed: false };
  const details = { ...(row?.details ?? {}), taxNumber: next.taxNumber, region: next.region, withholdingNumber: next.withholdingNumber, nexus: next.nexus, rates: next.ownRates };
  await tx.unsafe(`insert into ${S(w)}.book_settings (one, prefixes, details) values (true, $1, $2) on conflict (one) do update set prefixes = excluded.prefixes, details = excluded.details`, [
    tx.json(next.prefixes as never),
    tx.json(details as never),
  ] as never[]);
  await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, event: "books.settings_changed", details: { changes: [...changes, ...prefixChanges] } });
  return { changed: true };
}

// Everyone in the company, with what they may do in the books, for an admin to change.
export async function booksPeople(tx: Tx, w: Who): Promise<{ id: string; name: string; title: string | null; role: "admin" | "accountant" | "viewer" | null }[]> {
  await mustAdmin(tx, w);
  const list = await tx.unsafe<{ id: string; name: string; title: string | null; admin: boolean; books_role: string | null }[]>(`select id, name, title, admin, books_role from ${S(w)}.people order by name`);
  return list.map((p) => ({ id: p.id, name: p.name, title: p.title, role: p.admin ? "admin" : p.books_role === "accountant" || p.books_role === "viewer" ? p.books_role : null }));
}
