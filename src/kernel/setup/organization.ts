// Setup's organization (2b → 2c), from Bike 1's server/kernel/setup/organization.ts: what prompt 8 read from the
// admin's words, checked here, and what the kernel sets from the address. Nothing is saved until Continue to your
// team; then the company's row changes, with one settings.updated event in the Audit log.
import type postgres from "postgres";
import { shortName } from "../../lib/address.ts";
import { MONTHS } from "../../lib/format.ts";
import { currencyOf, isCountry } from "../../lib/places.ts";
import { TIME_ZONES } from "../../lib/timezones.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { KernelError } from "../company.ts";
import { logEvent } from "../events.ts";
import { mustBeAdmin } from "./admin.ts";

export type OrgReading = {
  name: string;
  address: { street?: string | null; city: string; region?: string | null; country: string } | null;
  what_it_does: string | null;
  business_model: string | null;
  products: string[];
  website?: string | null;
  missing: string[];
};

export const DOMAIN = /^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i;

export const bareWebsite = (w: string) => w.trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");

// What the model got wrong, in words it can fix on a retry. `said` is everything the admin wrote: a
// website must appear in it (prompt 8 never invents one).
export function checkOrganization(r: OrgReading, said: string): string[] {
  const problems: string[] = [];
  if (!r.name.trim()) problems.push("name is empty: use the company name you were given.");
  const country = r.address?.country;
  if (country && !isCountry(country)) problems.push(`address.country "${country}" isn't an ISO 3166 two-letter country code.`);
  if (r.website) {
    const site = bareWebsite(r.website);
    if (!DOMAIN.test(site)) problems.push(`website "${r.website}" isn't a web address.`);
    else if (!said.toLowerCase().includes(site.toLowerCase())) problems.push(`website "${r.website}" isn't in what the admin wrote; leave it empty.`);
  }
  return problems;
}

// "Central Time (US) · Austin" → "Central time".
export function timeZoneName(id: string): string {
  const label = TIME_ZONES.find((z) => z.id === id)?.label;
  if (!label || label === "UTC") return id;
  return label.split(" · ")[0]!.replace(/\s*\(.*\)/, "").replace(/( Standard)? Time$/, " time");
}

export type FromAddress = {
  currency: string | null;
  holidayCountry: string | null;
  fiscalYearStart: number;
  numberGrouping: "standard" | "indian";
  dateStyle: "mdy" | "dmy";
  timeZone: string;
};

// Where a company's year, numbers and dates aren't the default: India; the UK and Australia, whose companies mostly
// keep their books from April and July and write the day first. Everyone else gets January to December, 1,234,567
// and "Nov 14, 2026", and changes them in Settings.
const BY_COUNTRY: Record<string, Pick<FromAddress, "fiscalYearStart" | "numberGrouping" | "dateStyle">> = {
  IN: { fiscalYearStart: 4, numberGrouping: "indian", dateStyle: "dmy" },
  GB: { fiscalYearStart: 4, numberGrouping: "standard", dateStyle: "dmy" },
  AU: { fiscalYearStart: 7, numberGrouping: "standard", dateStyle: "dmy" },
};

// "Set from your address": never from the model.
export function fromAddress(country: string | null | undefined, timeZone: string): FromAddress {
  const known = country && isCountry(country) ? country : null;
  return {
    currency: known ? currencyOf(known) : null,
    holidayCountry: known,
    fiscalYearStart: 1,
    numberGrouping: "standard",
    dateStyle: "mdy",
    ...(known ? BY_COUNTRY[known] : undefined),
    timeZone,
  };
}

// 2c's line: "USD · Central time · Jan to Dec". No holiday count: holidays come from policy documents.
export function fromAddressLine(f: FromAddress): string {
  const end = MONTHS[(f.fiscalYearStart + 10) % 12]!;
  const parts = [f.currency, timeZoneName(f.timeZone), `${MONTHS[f.fiscalYearStart - 1]} to ${end}`];
  return parts.filter(Boolean).join(" · ");
}

// "210 Congress Ave, Austin, TX".
export function addressLine(a: OrgReading["address"]): string {
  return a ? [a.street, a.city, a.region].filter((x) => x && x.trim()).join(", ") : "";
}

// Continue to your team: the organization and what comes from the address, in one Audit entry.
// by: the admin; at: when (a test sets it).
export async function saveOrganization(tx: postgres.TransactionSql, company: string, by: string, r: OrgReading, at = new Date()): Promise<void> {
  const s = q(schemaFor(company));
  await mustBeAdmin(tx, s, by);
  const [c] = await tx.unsafe<{ name: string | null; time_zone: string }[]>(`select name, time_zone from ${s}.company for update`);
  if (!c) throw new KernelError("No workspace.");
  const problems = checkOrganization(r, r.website ?? "");
  if (problems.length) throw new KernelError("Those details can't be saved. Reply to correct them.");
  const name = r.name.trim().slice(0, 80);
  const f = fromAddress(r.address?.country, c.time_zone);
  const website = r.website ? bareWebsite(r.website) : null;
  await tx.unsafe(
    `update ${s}.company set name = $1, short_name = $2, street = $3, city = $4, address_region = $5, country = $6, website = $7, what_it_does = $8, business_model = $9, products = $10, currency = $11, holiday_country = $12, fiscal_year_start = $13, number_grouping = $14, date_style = $15`,
    [
      name,
      shortName(name),
      r.address?.street ?? null,
      r.address?.city ?? null,
      r.address?.region ?? null,
      f.holidayCountry,
      website,
      r.what_it_does,
      r.business_model,
      tx.json(r.products),
      f.currency,
      f.holidayCountry,
      f.fiscalYearStart,
      f.numberGrouping,
      f.dateStyle,
    ],
  );
  const details: Record<string, unknown> = { from: "setup", address: addressLine(r.address), website, currency: f.currency };
  if (name !== c.name) details.name = { from: c.name, to: name };
  await logEvent(tx, company, { at, who: by, event: "settings.updated", details });
}
