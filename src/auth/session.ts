// Sessions: a cookie per company address, never shared between addresses; only the token's hash is kept, in the
// company's own schema, so a token from one company means nothing at another.
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { logEvent } from "../kernel/events.ts";
import { hashToken, newToken } from "./tokens.ts";

type Db = postgres.Sql | postgres.TransactionSql;

export const SESSION_COOKIE = "bike_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;
export const HANDOFF_TTL_MS = 60_000;

const t = (company: string, table: string) => `${q(schemaFor(company))}.${table}`;

export async function createSession(tx: Db, company: string, personId: string, now = new Date()): Promise<string> {
  const token = newToken();
  await tx.unsafe(`insert into ${t(company, "sessions")} (id, person, expires_at, created_at) values ($1, $2, $3, $4)`, [
    hashToken(token), personId, new Date(now.getTime() + SESSION_TTL_MS).toISOString(), now.toISOString(),
  ]);
  return token;
}

export type SignedIn = { id: string; name: string; email: string; admin: boolean };

// The person behind a session cookie at this company's address, or null.
export async function personForSession(sql: Db, company: string, token: string | undefined, now = new Date()): Promise<SignedIn | null> {
  if (!token) return null;
  const [row] = await sql.unsafe<SignedIn[]>(
    `select p.id, p.name, p.email, p.admin from ${t(company, "sessions")} s join ${t(company, "people")} p on p.id = s.person where s.id = $1 and s.expires_at > $2`,
    [hashToken(token), now.toISOString()],
  );
  return row ? { id: row.id, name: row.name, email: row.email, admin: row.admin } : null;
}

// Sign-up → the new address: 60 seconds, one use, only at the company it was made for.
export async function createHandoff(tx: Db, company: string, personId: string, now = new Date()): Promise<string> {
  const token = newToken();
  await tx.unsafe(`insert into ${t(company, "handoffs")} (token_hash, person, expires_at) values ($1, $2, $3)`, [
    hashToken(token), personId, new Date(now.getTime() + HANDOFF_TTL_MS).toISOString(),
  ]);
  return token;
}

export async function redeemHandoff(sql: postgres.Sql, company: string, token: string, now = new Date()): Promise<string | null> {
  return sql.begin(async (tx) => {
    const [row] = await tx.unsafe<{ person: string }[]>(
      `update ${t(company, "handoffs")} set used_at = $2 where token_hash = $1 and used_at is null and expires_at > $2 returning person`,
      [hashToken(token), now.toISOString()],
    );
    return row ? createSession(tx, company, row.person, now) : null;
  });
}

// Log out: ends this address's session only, and records auth.signout.
export async function endSession(sql: postgres.Sql, company: string, token: string | undefined, now = new Date()): Promise<void> {
  if (!token) return;
  await sql.begin(async (tx) => {
    const [ended] = await tx.unsafe<{ person: string }[]>(`delete from ${t(company, "sessions")} where id = $1 returning person`, [hashToken(token)]);
    if (ended) await logEvent(tx, company, { at: now, who: ended.person, event: "auth.signout" });
  });
}
