// What Freewheel keeps outside any company (F8): the list of companies by their address, sign-ups on the root
// address before a company exists, and the limits that count across companies (codes a network asks for, trial
// companies a day). Everything a company holds lives in its own schema.
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { checkAddress, shortName } from "../lib/address.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { setupCompany } from "./company.ts";
import { logEvent } from "./events.ts";
import { building } from "../tenancy.ts";
import { directorySecuritySql } from "../tables/security.ts";

type Db = postgres.Sql | postgres.TransactionSql;

export const directorySql = [
  `create schema if not exists bike`,
  `create table if not exists bike.companies (address text primary key, created_at timestamptz not null default now())`,
  // G6 · a practice copy names the company it was copied from (kernel/practice.ts), so that company's Settings lists it.
  `alter table bike.companies add column if not exists practice_of text`,
  `create table if not exists bike.rate_limit_events (key text not null, at timestamptz not null)`,
  `create index if not exists rate_limit_events_key on bike.rate_limit_events (key, at)`,
  `create table if not exists bike.signups (id uuid primary key default gen_random_uuid(), token_hash text not null unique, name text not null, email text not null, company text not null, invite text, created_at timestamptz not null, verified_at timestamptz, completed_at timestamptz)`,
  // Where a hosted sign-up first heard of Bike (a ?ref= word or the linking site's host), kept with the company it made.
  `alter table bike.signups add column if not exists source text`,
  `alter table bike.companies add column if not exists source text`,
  `create table if not exists bike.signup_codes (id uuid primary key default gen_random_uuid(), signup uuid not null references bike.signups (id), email text not null, code_hash text not null, expires_at timestamptz not null, tries_left integer not null, used_at timestamptz, created_at timestamptz not null, ip text)`,
];

const ready = new WeakSet<object>();

// Made once per connection, by the owner, safely again (every statement only adds).
export async function ensureDirectory(sql: postgres.Sql): Promise<void> {
  if (ready.has(sql)) return;
  await building(sql).begin(async (tx) => {
    await tx.unsafe(`select pg_advisory_xact_lock(hashtext('bike.directory'))`);
    for (const s of [...directorySql, ...directorySecuritySql()]) await tx.unsafe(s);
  });
  ready.add(sql);
}

export class AddressError extends Error {}

export type Company = { address: string; name: string; shortName: string; timeZone: string; trial: string | null };

// The company an address names, or null: its own schema must exist. The only read across companies.
// Through bike.company_at, which reads past the company's row security and gives only the lookup fields.
export async function companyAt(sql: Db, address: string): Promise<Company | null> {
  if (!/^[a-z0-9-]{1,40}$/.test(address)) return null;
  if ("begin" in sql) await ensureDirectory(sql as postgres.Sql);
  const [c] = await sql.unsafe<{ name: string | null; short_name: string | null; time_zone: string | null; trial: string | null }[]>(`select * from bike.company_at($1)`, [address]);
  if (!c) return null;
  const name = c.name ?? address;
  return { address, name, shortName: c.short_name ?? shortName(name), timeZone: c.time_zone ?? "UTC", trial: c.trial ?? null };
}

// The Bike on a company's own server holds one company (web/host.ts, singleMode): the first one made, or none yet.
export async function onlyCompany(sql: postgres.Sql): Promise<string | null> {
  await ensureDirectory(sql);
  const [c] = await sql.unsafe<{ address: string }[]>(`select address from bike.companies order by created_at, address limit 1`);
  return c?.address ?? null;
}

export async function addressAvailable(sql: postgres.Sql, address: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const check = checkAddress(address);
  if (!check.ok) return check;
  await ensureDirectory(sql);
  const [taken] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from bike.companies where address = $1`, [address]);
  if (taken?.n || (await companyAt(sql, address))) return { ok: false, reason: "That address is taken." };
  return { ok: true };
}

export type NewCompany = { address: string; name: string; timeZone: string; admin: { name: string; email: string }; trial?: string | null; source?: string | null; at?: Date };

// 2a Continue: the address checked again, then the company with its first admin; the address is claimed first, so
// two people picking it at once can't both have it.
export async function createCompany(app: postgres.Sql, input: NewCompany): Promise<{ address: string; personId: string }> {
  // Making a company builds its schema: the owner does it all.
  const sql = building(app);
  const available = await addressAvailable(sql, input.address);
  if (!available.ok) throw new AddressError(available.reason);
  const at = input.at ?? new Date();
  const claimed = await sql.unsafe(`insert into bike.companies (address, created_at, source) values ($1, $2, $3) on conflict do nothing returning address`, [input.address, at.toISOString(), input.source ?? null]);
  if (!claimed.length) throw new AddressError("That address is taken.");
  const personId = randomUUID();
  const email = input.admin.email.trim().toLowerCase();
  try {
    await setupCompany(sql, input.address, [{ id: personId, name: input.admin.name.trim(), email, admin: true }], { timeZone: input.timeZone });
  } catch (e) {
    await sql.unsafe(`delete from bike.companies where address = $1`, [input.address]);
    throw e;
  }
  const schema = q(schemaFor(input.address));
  await sql.begin(async (tx) => {
    await tx.unsafe(`update ${schema}.company set name = $1, short_name = $2, trial = $3`, [input.name.trim(), shortName(input.name), input.trial ?? null]);
    await logEvent(tx, input.address, {
      at,
      who: personId,
      event: "workspace.created",
      details: { name: input.name.trim(), address: input.address, timeZone: input.timeZone, ...(input.trial ? { trialLink: input.trial } : {}) },
    });
  });
  return { address: input.address, personId };
}
