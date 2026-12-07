// Limits that count across companies, in the directory (bike.rate_limit_events). Keys are hashed.
import type postgres from "postgres";
import { hashToken } from "./tokens.ts";

type Db = postgres.Sql | postgres.TransactionSql;

export const WINDOW_MS = 15 * 60_000;
export const LIMITS = { email: 5, ip: 20 } as const;
export const TRIALS_A_DAY = 3;
const DAY_MS = 24 * 3600_000;

export type Limited = { ok: true } | { ok: false; retryInMinutes: number };

// Sliding window: the events for a key in the last 15 minutes (or windowMs).
async function hit(tx: Db, key: string, max: number, now: Date, windowMs = WINDOW_MS): Promise<Limited> {
  const since = new Date(now.getTime() - windowMs);
  const k = hashToken(key);
  const [row] = await tx.unsafe<{ n: number; first: Date | null }[]>(
    `select count(*)::int as n, min(at) as first from bike.rate_limit_events where key = $1 and at > $2`,
    [k, since.toISOString()],
  );
  if ((row?.n ?? 0) >= max) {
    const first = row?.first ? new Date(row.first) : now;
    const waitMs = first.getTime() + windowMs - now.getTime();
    return { ok: false, retryInMinutes: Math.max(1, Math.ceil(waitMs / 60_000)) };
  }
  await tx.unsafe(`insert into bike.rate_limit_events (key, at) values ($1, $2)`, [k, now.toISOString()]);
  return { ok: true };
}

// Asking for a code counts against both the email and the network address.
export async function limitCodeRequest(tx: Db, email: string, ip: string, now: Date): Promise<Limited> {
  const byIp = await hit(tx, `ip:${ip}`, LIMITS.ip, now);
  if (!byIp.ok) return byIp;
  const byEmail = await hit(tx, `email:${email.toLowerCase()}`, LIMITS.email, now);
  if (!byEmail.ok) return byEmail;
  // Kept two days, for the trial companies' daily count.
  await tx.unsafe(`delete from bike.rate_limit_events where at < $1`, [new Date(now.getTime() - 2 * DAY_MS).toISOString()]);
  return { ok: true };
}

// The contact form (the pilot form until Nov 22): at most 5 messages an hour from one network address.
export function limitApplication(tx: Db, ip: string, now: Date): Promise<Limited> {
  return hit(tx, `apply-ip:${ip}`, 5, now, 3600_000);
}

// A company from a trial link counts against its network address, at most TRIALS_A_DAY in 24 hours.
export function limitTrialCompany(tx: Db, ip: string, now: Date): Promise<Limited> {
  return hit(tx, `trial-ip:${ip}`, TRIALS_A_DAY, now, DAY_MS);
}
