// The companies the flows use, made fresh for every run (global-setup.ts). Each is a function of the database and
// its address. The core ones are here; a spec that needs a company of its own adds it in e2e/seeds/<spec>.ts as its
// default export (a map of address → seed), so specs never share a company another flow changes.
import { readdirSync } from "node:fs";
import path from "node:path";
import type postgres from "postgres";
import { setupCompany } from "../src/kernel/company.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";
import { seedFernwood as replayFernwood } from "../test/fernwood-seeded.ts";

export type Seed = (sql: postgres.Sql, address: string) => Promise<unknown>;

// Setup is done, as Bike 1's seed leaves its companies (setupDone: true), so Home opens for the admins.
export async function setupFinished(sql: postgres.Sql, address: string, at = "2026-08-12T09:05:00Z") {
  await sql.unsafe(`update ${q(schemaFor(address))}.company set setup_done_at = $1`, [at]);
}

// Fernwood Labs as Bike 1's seed leaves it: 14 people (Wade and Lena admins), six apps with their rows.
export const fernwood: Seed = async (sql, address) => {
  const done = await replayFernwood(sql, address);
  await setupFinished(sql, address);
  return done;
};

// Acme Supply: a second, small company, only for the tenancy flows.
export const acme: Seed = async (sql, address) => {
  const S = q(schemaFor(address));
  const [sam, tina, luka] = ["sam", "tina", "luka"].map(() => crypto.randomUUID());
  await setupCompany(
    sql,
    address,
    [
      { id: sam!, name: "Sam Reed", email: "sam@acme.test", admin: true },
      { id: tina!, name: "Tina Novak", email: "tina@acme.test", manager: sam! },
      { id: luka!, name: "Luka Horvat", email: "luka@acme.test", manager: sam! },
    ],
    { timeZone: "Europe/Ljubljana" },
  );
  await sql.unsafe(`update ${S}.company set name = 'Acme Supply', short_name = 'Acme'`);
  await setupFinished(sql, address);
};

// Fernwood with only its founder, before anything is built (Bike 1's fernwood-pack), setup not done.
export const founderOnly: Seed = async (sql, address) => {
  const S = q(schemaFor(address));
  await setupCompany(sql, address, [{ id: crypto.randomUUID(), name: "Wade Wilson", email: "wade@fernwood.dev", admin: true }], { timeZone: "America/Chicago" });
  await sql.unsafe(`update ${S}.company set name = 'Fernwood Labs', short_name = 'Fernwood'`);
};

export const CORE: Record<string, Seed> = {
  fernwood,
  acme,
};

// The core companies and every spec's own.
export async function allSeeds(): Promise<Record<string, Seed>> {
  const all: Record<string, Seed> = { ...CORE };
  const dir = path.join(import.meta.dirname, "seeds");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts")).sort()) {
    // A seed file that doesn't load is reported and left out, so one being written doesn't stop every other run.
    const mine = await import(path.join(dir, f)).then(
      (m: { default: Record<string, Seed> }) => m.default,
      (e: Error) => (console.error(`e2e/seeds/${f} didn't load: ${e.message}`), {}),
    );
    for (const [address, seed] of Object.entries(mine)) {
      if (all[address]) throw new Error(`${address} is seeded twice (e2e/seeds/${f}).`);
      all[address] = seed;
    }
  }
  return all;
}
