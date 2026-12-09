// How many rows match, exact while counting them is quick, and "about" when it would read millions of rows (G4).
// On a big table a fixed sample of its pages (the same every time, so a count doesn't flicker) is read first: when it
// says the rows are clearly many, the count is about from the sample. Otherwise counting stops one past the limit;
// under it the count and the money sums are exact; past it the count is about, from the sample, or Postgres's own
// estimate when the sample is too thin. An about count gives no sums: an estimated sum of money would read as if it
// were one. Every count runs inside the person's access, as the rows do.
import type { Call } from "./call.ts";
import { asThePerson } from "./asking.ts";
import type { Params } from "./query.ts";

export type Count = { n: number; about: boolean };

// Up to this many matching rows are counted exactly. Tests lower it to see the estimates on a few rows.
export const EXACT = { upTo: 10_000 };
// About how many rows the sample reads, whatever the table's size, and the size from which a table is sampled first.
const SAMPLE_ROWS = 20_000;
const BIG = 100_000;
const SAMPLE_SEED = 7;
// The fewest rows a sample must find for its estimate to stand.
const ENOUGH = 30;

// The rows of table (as alias r) that match where, with the money columns given (SQL over r) added up while the count
// is exact.
export async function countRows(call: Call, table: string, where: string, p: Params, sums: Record<string, string> = {}): Promise<{ count: Count; sums: Record<string, number> | null }> {
  const limit = EXACT.upTo + 1;
  const [t] = await call.tx.unsafe<{ n: number }[]>(`select reltuples::float8 as n from pg_class where oid = $1::regclass`, [table]);
  const size = Number(t?.n ?? -1);
  const sampled = size > BIG ? await sample(call, table, where, p, size) : null;
  if (sampled !== null && sampled > 2 * limit) return { count: { n: sampled, about: true }, sums: null };
  const keys = Object.keys(sums);
  const inner = keys.length ? keys.map((k, i) => `${sums[k]} as s${i}`).join(", ") : "1";
  const outer = keys.map((_, i) => `, coalesce(sum(s${i}), 0)::numeric as s${i}`).join("");
  const [r] = await asThePerson(call, () => call.tx.unsafe(`select count(*)::bigint as n${outer} from (select ${inner} from ${table} r where ${where} limit ${limit}) x`, p.list as never[]));
  const n = Number(r!.n);
  if (n < limit) return { count: { n, about: false }, sums: Object.fromEntries(keys.map((k, i) => [k, Number(r![`s${i}`])])) };
  const about = sampled ?? (size > 0 ? await sample(call, table, where, p, size) : null) ?? (await planned(call, table, where, p));
  return { count: { n: Math.max(limit, about), about: true }, sums: null };
}

// A part of a big table, by inside (SQL over r, before anyone's access), counted "about" with the same estimate as
// above when that part alone holds more rows than are counted exactly: row security would have to read every one
// of them to say whose each is, which no index can answer (decided Dec 9, for a month's group). Null when the part
// is small enough to count as usual.
export async function aboutIfLarge(call: Call, table: string, inside: { sql: string; p: Params }, where: string, p: Params): Promise<Count | null> {
  const limit = EXACT.upTo + 1;
  const [r] = await call.tx.unsafe<{ n: string }[]>(`select count(*)::bigint as n from (select 1 from ${table} r where ${inside.sql} limit ${limit}) x`, inside.p.list as never[]);
  if (Number(r!.n) < limit) return null;
  const [t] = await call.tx.unsafe<{ n: number }[]>(`select reltuples::float8 as n from pg_class where oid = $1::regclass`, [table]);
  const size = Number(t?.n ?? -1);
  const n = (size > 0 ? await sample(call, table, where, p, size) : null) ?? (await planned(call, table, where, p));
  return { n, about: true };
}

// The matching rows in a sample of the table's pages, scaled to the table; null when the sample finds too few.
async function sample(call: Call, table: string, where: string, p: Params, size: number): Promise<number | null> {
  const pct = Math.min(100, Math.max(0.001, (100 * SAMPLE_ROWS) / size));
  const from = `${table} r tablesample system (${pct.toFixed(4)}) repeatable (${SAMPLE_SEED})`;
  const [s] = await asThePerson(call, () => call.tx.unsafe(`select count(*)::bigint as n from ${from} where ${where}`, p.list as never[]));
  const hits = Number(s!.n);
  if (hits < ENOUGH) return null;
  // The share of the sampled rows that match, of the rows Postgres last counted: the sample's pages vary in number.
  const [seen] = await call.tx.unsafe<{ n: string }[]>(`select count(*)::bigint as n from ${from}`);
  const all = Number(seen!.n);
  return Math.round(all ? (hits / all) * size : (hits * 100) / pct);
}

// Postgres's own estimate of the matching rows.
async function planned(call: Call, table: string, where: string, p: Params): Promise<number> {
  const plan = await asThePerson(call, () => call.tx.unsafe(`explain (format json) select 1 from ${table} r where ${where}`, p.list as never[]));
  const json = Object.values(plan[0] ?? {})[0] as unknown;
  const parsed = (typeof json === "string" ? JSON.parse(json) : json) as { Plan: { "Plan Rows": number } }[];
  return Math.round(parsed[0]?.Plan["Plan Rows"] ?? 0);
}
