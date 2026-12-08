// The tax engine (plan §9j, Accounts): the same code for every country. It reads a pack and knows three patterns —
// tax with credit (GST, VAT), tax without credit (US sales tax: what a company pays is part of the cost) and
// withholding (TDS) — and the common twists: place of supply, rates by date, exempt and zero-rated lines (rate 0), a
// rate set by the customer's region and collected only where the company must (US sales tax). Rates are in the pack's
// scale (pack.rateScale: 10000 is 100%, so 1800 is 18%; the USA counts in thousandths of a per cent).
// Pure: the same document and pack always give the same figures, so a form can show as you type what will post.
import type { Pack, Part, TaxIn } from "./packs/format.ts";

export class TaxError extends Error {}

// Quantity in thousandths, so 1.5 hours × 2,000.00 is exactly 3,000.00.
export function milli(q: number | string): number | null {
  const s = String(q).trim();
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
  return Math.round(Number(s) * 1000);
}

const roundTo = (n: number, step: number) => Math.round(n / step) * step;
// A rate in words. rateLabel is for hundredths of a per cent (1800 is 18%); rateLabelFor(pack) reads the pack's scale
// (in thousandths, 6625 is 6.625%).
export const rateLabel = (hundredths: number) => `${hundredths / 100}%`;
export const rateLabelFor = (pack: Pack) => (rate: number) => `${rate / (pack.rateScale / 100)}%`;

// Where a document is supplied, for packs whose rate is set by the customer's region (US sales tax).
export type Where = { side: TaxIn["side"]; place: TaxIn["place"]; region?: string; nexus?: string[] };

// A region's rate on a date: its newest rate that has begun, or null when the pack has none for it.
export function regionRate(pack: Pack, region: string, date: string): number | null {
  const r = pack.tax.regionRates.filter((x) => x.region === region && x.from <= date).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
  return r ? r.rate : null;
}

// Whether the company collects the tax on a sale there: always at home; elsewhere in the country only where it names
// the region, when the pack's tax.nexus is on; never abroad.
export function collects(pack: Pack, where: Where): boolean {
  if (where.place === "abroad") return false;
  if (where.place === "same_region" || !pack.tax.nexus) return true;
  return !!where.region && (where.nexus ?? []).includes(where.region);
}

// The rates allowed on a date: the newest period that has begun.
// own: the company's own rates, where the pack lets it set them.
// where: for a pack with rates by region, a sale into a known region allows that region's rate (none where the company
// doesn't collect); without it, or on a purchase (a supplier charges its own place's rate), any region's rate is allowed.
export function ratesOn(pack: Pack, date: string, own: number[] = [], where?: Where): number[] {
  const period = [...pack.tax.rates].filter((r) => r.from <= date).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
  const base = period?.rates ?? [0];
  const mine = pack.tax.companyRates ? own : [];
  let regional: number[] = [];
  if (pack.tax.regionRates.length) {
    if (where?.side === "sale" && !collects(pack, where)) return [0];
    if (where?.side === "sale" && where.region) {
      const known = regionRate(pack, where.region, date);
      regional = known === null ? [] : [known];
    } else regional = [...new Set(pack.tax.regionRates.map((r) => r.region))].map((r) => regionRate(pack, r, date)).filter((r) => r !== null);
  }
  return [...new Set([...base, ...regional, ...mine])].sort((a, b) => a - b);
}

const lowerName = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s);

export function partsFor(pack: Pack, place: TaxIn["place"]): Part[] {
  return pack.tax.split.find((s) => s.place === place)?.parts ?? [];
}

export function withholdingSection(pack: Pack, id: string) {
  return pack.withholding?.sections.find((s) => s.id === id) ?? null;
}

// Where a section sits in the law on a date: the newest reference that has begun.
export function sectionRef(pack: Pack, id: string, date: string): string | null {
  const s = withholdingSection(pack, id);
  return s ? ([...s.refs].filter((r) => r.from <= date).sort((a, b) => (a.from < b.from ? 1 : -1))[0]?.ref ?? null) : null;
}

export type TaxedLine = { taxable: number; parts: Record<string, number> };
export type Taxed = { lines: TaxedLine[]; taxable: number; parts: Record<string, number>; roundOff: number; total: number; withheld: number };

export function computeTax(pack: Pack, doc: TaxIn, own: number[] = []): Taxed {
  const where: Where = { side: doc.side, place: doc.place, region: doc.region, nexus: doc.nexus };
  const allowed = ratesOn(pack, doc.date, own, where);
  const label = rateLabelFor(pack);
  const regionText = doc.region ? pack.regions.find((r) => r.code === doc.region)?.name : undefined;
  if (doc.region && pack.regions.length && !regionText) throw new TaxError(`Pick a ${pack.regionWord}.`);
  const byRegion = pack.tax.regionRates.length > 0 && doc.side === "sale" && !!regionText;
  const wrongRate = (n: number) =>
    byRegion && !collects(pack, where)
      ? `Line ${n}: the company doesn't collect ${lowerName(pack.tax.name)} in ${regionText}, so the rate is 0%.`
      : `Line ${n}: ${pack.tax.name}${byRegion ? ` in ${regionText}` : ""} is one of ${allowed.map(label).join(", ")} on that date.`;
  const parts = pack.tax.pattern === "none" ? [] : partsFor(pack, doc.place);
  const lines: TaxedLine[] = doc.lines.map((l, i) => {
    const q = milli(l.quantity);
    if (q === null || q === 0) throw new TaxError(`Line ${i + 1}: a quantity is a number above zero, with up to 3 decimals.`);
    if (pack.tax.pattern !== "none" && !allowed.includes(l.rate)) throw new TaxError(wrongRate(i + 1));
    const taxable = Math.round((q * l.price) / 1000);
    const out: Record<string, number> = {};
    for (const p of parts) out[p.name] = roundTo((taxable * l.rate * p.share[0]) / (pack.rateScale * p.share[1]), pack.tax.lineRounding);
    return { taxable, parts: out };
  });
  const sumParts: Record<string, number> = {};
  for (const p of parts) sumParts[p.name] = lines.reduce((n, l) => n + (l.parts[p.name] ?? 0), 0);
  const taxable = lines.reduce((n, l) => n + l.taxable, 0);
  const exact = taxable + Object.values(sumParts).reduce((a, b) => a + b, 0);
  const total = doc.foreign ? exact : roundTo(exact, pack.tax.totalRounding);

  let withheld = 0;
  if (doc.withholding) {
    if (!pack.withholding) throw new TaxError("Nothing is withheld in this country.");
    const s = withholdingSection(pack, doc.withholding.section);
    if (!s) throw new TaxError(`Pick a ${pack.withholding.name} section.`);
    withheld = doc.withholding.amount ?? roundTo((taxable * s.rate) / pack.rateScale, pack.withholding.rounding);
    if (!Number.isSafeInteger(withheld) || withheld < 0) throw new TaxError(`${pack.withholding.name} is a whole amount, not below zero.`);
    if (withheld > taxable) throw new TaxError(`${pack.withholding.name} can't be more than the taxable value.`);
  }
  return { lines, taxable, parts: sumParts, roundOff: total - exact, total, withheld };
}

// The journal lines a document's tax posts to, by account role: each part to its sale or purchase account, tagged for
// the returns. A purchase part with no account (tax without credit) is left to the caller to add to the cost.
export function taxPostings(pack: Pack, side: TaxIn["side"], place: TaxIn["place"], t: Taxed): { role: string | null; amount: number; tag: string; part: string }[] {
  return partsFor(pack, place)
    .filter((p) => t.parts[p.name])
    .map((p) => ({ role: side === "sale" ? p.sale : p.purchase, amount: t.parts[p.name]!, tag: `${side}:${p.tag}`, part: p.name }));
}

// Every example case of a pack, run: the names of those that fail, with what came out.
export function runExamples(pack: Pack): string[] {
  const failed: string[] = [];
  for (const ex of pack.examples) {
    let got: Taxed | null = null;
    let refused: string | null = null;
    try {
      got = computeTax(pack, ex.input, ex.own);
    } catch (e) {
      if (!(e instanceof TaxError)) throw e;
      refused = e.message;
    }
    const want = ex.expect;
    const bad: string[] = [];
    if (want.refused !== undefined) {
      if (refused !== want.refused) bad.push(`refused: ${refused ?? "nothing"}`);
    } else if (!got) bad.push(`refused: ${refused}`);
    else {
      if (want.taxable !== undefined && got.taxable !== want.taxable) bad.push(`taxable ${got.taxable}`);
      if (want.total !== undefined && got.total !== want.total) bad.push(`total ${got.total}`);
      if (want.roundOff !== undefined && got.roundOff !== want.roundOff) bad.push(`round off ${got.roundOff}`);
      if (want.withheld !== undefined && got.withheld !== want.withheld) bad.push(`withheld ${got.withheld}`);
      for (const [k, v] of Object.entries(want.parts ?? {})) if ((got.parts[k] ?? 0) !== v) bad.push(`${k} ${got.parts[k] ?? 0}`);
      want.lines?.forEach((l, i) => {
        for (const [k, v] of Object.entries(l)) {
          const g = k === "taxable" ? got!.lines[i]?.taxable : got!.lines[i]?.parts[k];
          if ((g ?? 0) !== v) bad.push(`line ${i + 1} ${k} ${g ?? 0}`);
        }
      });
    }
    if (bad.length) failed.push(`${ex.name}: ${bad.join(", ")}`);
  }
  return failed;
}
