// First run on a company's own server (BIKE_MODE=single, web/host.ts): its one company and first admin, made once by
// whoever installed Bike (scripts/first-run.ts). After that the admin signs in at INSTANCE_URL and sets the company
// up from Home, as on bikeapp.si.
import type postgres from "postgres";
import { checkAddress, RESERVED, suggestAddress } from "../lib/address.ts";
import { isTimeZone } from "../lib/timezones.ts";
import { companyAt, createCompany, onlyCompany } from "../kernel/directory.ts";

export type FirstRun = { company: string; name: string; email: string; timeZone: string };

export class FirstRunError extends Error {}

// The company's address is only its schema's name here (nobody types it): from its name, else "company".
export function addressFor(company: string): string {
  let a = suggestAddress(company);
  if ((RESERVED as readonly string[]).includes(a)) a = `${a}-co`;
  return checkAddress(a).ok ? a : "company";
}

export async function firstRun(owner: postgres.Sql, input: FirstRun): Promise<{ address: string; personId: string }> {
  const company = input.company.trim();
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!company) throw new FirstRunError("Give the company's name (--company).");
  if (!name) throw new FirstRunError("Give the first admin's name (--name).");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new FirstRunError("Give the first admin's email address (--email).");
  if (!isTimeZone(input.timeZone)) throw new FirstRunError(`${input.timeZone} isn't a time zone. Use one such as Asia/Kolkata or Europe/London (--time-zone).`);
  const existing = await onlyCompany(owner);
  if (existing) {
    const co = await companyAt(owner, existing);
    throw new FirstRunError(`Bike already holds ${co?.name ?? existing}. It holds one company, so first run is done.`);
  }
  return createCompany(owner, { address: addressFor(company), name: company, timeZone: input.timeZone, admin: { name, email } });
}
