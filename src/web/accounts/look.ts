// What the Sales, Purchases, Parties and Setup pages need from the company's country pack: what things are called
// (a tax number, a region, the tax, an item code, what's withheld) and which choices there are. The pages name
// nothing of a country themselves; India's "GSTIN", "state", "GST", "HSN or SAC" and "TDS" all come from here.
import { moneyText } from "../../books/money.ts";
import type { BooksSetup } from "../../books/setup.ts";
import { rateLabelFor, ratesOn, type Where } from "../../books/tax.ts";
import type { Place } from "../../books/packs/format.ts";
import type { Formats } from "../../lib/format.ts";

export type Look = {
  f: Formats;
  currency: string;
  regions: { code: string; name: string }[];
  regionWord: string;
  taxName: string;
  taxed: boolean;
  itemCode: string | null;
  withholding: { name: string; sections: { id: string; label: string }[] } | null;
  companyTaxNumber: string | null;
  partyTaxNumber: string;
  partyOwn: string | null;
  withholdingNumber: string | null;
  nexus: boolean;
  ownRates: boolean;
  rateScale: number;
  rates: (date: string, where?: Where) => number[];
  rateLabel: (rate: number) => string;
};

export function lookOf(b: BooksSetup, f: Formats): Look {
  const p = b.packed;
  return {
    f,
    currency: b.currency,
    regions: p.regions,
    regionWord: p.regionWord,
    taxName: p.tax.name,
    taxed: p.tax.pattern !== "none",
    itemCode: p.tax.itemCode?.name ?? null,
    withholding: p.withholding ? { name: p.withholding.name, sections: p.withholding.sections.map((s) => ({ id: s.id, label: s.label })) } : null,
    companyTaxNumber: p.numbers.company?.name ?? null,
    partyTaxNumber: p.numbers.party?.name ?? "Tax number",
    partyOwn: p.numbers.partyOwn?.name ?? null,
    withholdingNumber: p.numbers.withholding?.name ?? null,
    nexus: p.tax.nexus,
    ownRates: p.tax.companyRates,
    rateScale: p.rateScale,
    rates: (date: string, where?: Where) => ratesOn(p, date, b.rates, where),
    rateLabel: rateLabelFor(p),
  };
}

// An amount in its own currency, grouped as the company writes numbers.
export const cash = (minor: number, currency: string, f: Formats) => moneyText(minor, currency, f.grouping);

export const regionLabel = (look: Look, code: string) => {
  const r = look.regions.find((x) => x.code === code);
  return r ? `${r.name} (${r.code})` : code;
};

// Where a document is supplied, as the kernel works it out: abroad for a party in another country; else the place
// typed, the party's region, or the company's; in the company's region or another.
export function supplyOf(b: BooksSetup, party: { country: string | null; region: string } | null, typed: string, side: "sale" | "purchase"): { place: string; kind: Place; where: Where } {
  const abroad = !!party?.country && !!b.country && party.country !== b.country;
  const place = abroad ? "" : typed.trim() || party?.region || b.region;
  const kind: Place = abroad ? "abroad" : !place || place === b.region ? "same_region" : "other_region";
  return { place, kind, where: { side, place: kind, region: place || undefined, nexus: b.nexus } };
}
