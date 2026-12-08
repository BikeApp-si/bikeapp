// Every run starts from the seed: the flows' database is dropped, made again and seeded (e2e/seed.ts and
// e2e/seeds/*.ts), before the service starts on it. Runs as the first part of the web server's command, so the
// service never sees a half-made database.
import postgres from "postgres";
import { connect } from "../src/db.ts";
import { ensureDirectory } from "../src/kernel/directory.ts";
import { E2E_ADMIN_URL, E2E_DATABASE_URL, E2E_DB } from "./env.ts";
import { allSeeds } from "./seed.ts";

if (!/^freewheel_e2e(_\d+)?$/.test(E2E_DB)) throw new Error(`Not a flows database: ${E2E_DB}`);
const admin = postgres(E2E_ADMIN_URL, { max: 1, onnotice: () => {} });
await admin.unsafe(`select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`, [E2E_DB]);
await admin.unsafe(`drop database if exists ${E2E_DB}`);
await admin.unsafe(`create database ${E2E_DB}`);
await admin.end();

const sql = connect(E2E_DATABASE_URL);
await ensureDirectory(sql);
const seeds = Object.entries(await allSeeds());
const started = Date.now();
// A few at a time: each company is its own schema, so they don't wait on each other.
let next = 0;
const failed: string[] = [];
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (next < seeds.length) {
      const [address, seed] = seeds[next++]!;
      await seed(sql, address).catch((e: Error) => failed.push(`${address}: ${e.stack ?? e.message}`));
    }
  }),
);
await sql.end();
// A company that couldn't be seeded is reported, and the run goes on: the flows on it fail and say so.
if (failed.length) console.error(`Seeding failed:\n${failed.join("\n")}`);
console.log(`Seeded ${seeds.length} companies in ${Math.round((Date.now() - started) / 1000)} s.`);
