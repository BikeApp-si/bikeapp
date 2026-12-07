// For the sign-in tests: a fresh company per test, so tests don't share codes; limits cleared once per file.
import type postgres from "postgres";
import { createCompany, ensureDirectory, companyAt } from "../kernel/directory.ts";
import { outbox } from "../mail/send.ts";
import { schemaFor } from "../tables/apply.ts";

export const meta = (ip = "10.0.0.1") => ({ ip, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Chrome/130.0 Safari/537.36", city: null });

// Clears the limits and sign-ups, and the companies a file made the last time it ran.
export async function resetAuth(sql: postgres.Sql, prefix: string): Promise<void> {
  await ensureDirectory(sql);
  await sql.unsafe(`delete from bike.rate_limit_events`);
  await sql.unsafe(`delete from bike.signup_codes`);
  await sql.unsafe(`delete from bike.signups`);
  const old = await sql.unsafe<{ address: string }[]>(`select address from bike.companies where address like $1`, [`${prefix}%`]);
  const schemas = await sql.unsafe<{ s: string }[]>(`select schema_name as s from information_schema.schemata where schema_name like $1`, [`${schemaFor(prefix)}%`]);
  for (const { s } of schemas) await sql.unsafe(`drop schema if exists "${s}" cascade`);
  if (old.length) await sql.unsafe(`delete from bike.companies where address like $1`, [`${prefix}%`]);
  outbox().splice(0);
}

let n = 0;
// Setup is done, as Bike 1's seed leaves its companies (Home sends an admin to setup until it is); `setup: false` keeps
// it to do.
export async function freshCompany(sql: postgres.Sql, prefix: string, adminEmail?: string, opts: { setup?: boolean } = {}) {
  const address = `${prefix}${n++}`;
  const email = adminEmail ?? `admin@${address}.dev`;
  const created = await createCompany(sql, { address, name: `${address} Labs`, timeZone: "America/Chicago", admin: { name: "Ada Admin", email } });
  if (opts.setup !== false) await sql.unsafe(`update "${schemaFor(address)}".company set setup_done_at = now()`);
  return { ...created, co: (await companyAt(sql, address))!, email };
}

// The code from the last email sent to this address.
export function lastCode(to: string): string {
  const mail = [...outbox()].reverse().find((m) => m.to === to);
  const code = mail?.subject.match(/Your Bike code: (\w{3}-\w{3})/)?.[1];
  if (!code) throw new Error(`No code email for ${to}`);
  return code;
}
