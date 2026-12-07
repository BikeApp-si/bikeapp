// Sign-in by email code at a company's address (1a → 1c → Home, or 1d). Only the company's People get a code;
// anyone else sees the same screen and gets nothing.
import type postgres from "postgres";
import { ensureDirectory, type Company } from "../kernel/directory.ts";
import { logEvent } from "../kernel/events.ts";
import { firstName } from "../lib/greeting.ts";
import { codeEmail } from "../mail/code-email.ts";
import { mailRelay, send } from "../mail/send.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { CODE_LENGTH, CODE_TRIES, CODE_TTL_MS, codeMatches, formatCode, hashCode, newCode, normalizeCode } from "./code.ts";
import { describeDevice } from "./device.ts";
import { limitCodeRequest } from "./rate-limit.ts";
import { createSession } from "./session.ts";

type Tx = postgres.TransactionSql;

export type RequestMeta = { ip: string; userAgent: string | null; city: string | null };
export type CodeRequested = { ok: true } | { ok: false; retryInMinutes: number };
export type CodeChecked = { ok: true; sessionToken: string; personId: string } | { ok: false; triesLeft: number | null; newCodeSent: boolean };

type Found = { id: string; name: string; email: string; admin: boolean };
const t = (company: string, table: string) => `${q(schemaFor(company))}.${table}`;

async function findPerson(tx: Tx, company: string, email: string): Promise<Found | null> {
  const [p] = await tx.unsafe<Found[]>(`select id, name, email, admin from ${t(company, "people")} where lower(email) = $1`, [email.trim().toLowerCase()]);
  return p ?? null;
}

async function issue(tx: Tx, company: string, person: Found, meta: RequestMeta, now: Date): Promise<string> {
  // A new code replaces any earlier one.
  await tx.unsafe(`update ${t(company, "auth_codes")} set tries_left = 0 where person = $1 and used_at is null`, [person.id]);
  const code = newCode();
  const email = person.email.toLowerCase();
  await tx.unsafe(`insert into ${t(company, "auth_codes")} (person, email, code_hash, expires_at, tries_left, created_at, ip) values ($1, $2, $3, $4, $5, $6, $7)`, [
    person.id, email, hashCode(email, code), new Date(now.getTime() + CODE_TTL_MS).toISOString(), CODE_TRIES, now.toISOString(), meta.ip,
  ]);
  await logEvent(tx, company, { at: now, who: person.id, event: "auth.code_sent", details: { email } });
  return code;
}

export async function requestSignInCode(sql: postgres.Sql, co: Company, email: string, meta: RequestMeta, now = new Date()): Promise<CodeRequested> {
  await ensureDirectory(sql);
  const normalized = email.trim().toLowerCase();
  const sent = await sql.begin(async (tx) => {
    const limited = await limitCodeRequest(tx, normalized, meta.ip, now);
    if (!limited.ok) return { limited, code: null, person: null };
    const person = await findPerson(tx, co.address, normalized);
    if (!person) return { limited, code: null, person: null };
    return { limited, code: await issue(tx, co.address, person, meta, now), person };
  });
  if (!sent.limited.ok) return sent.limited;
  if (sent.code && sent.person) await sendCode(co, sent.person, sent.code, meta, now);
  return { ok: true };
}

// Without a mail relay, an admin's code is written once to the log, for whoever runs the server; anyone else gets
// nothing, and 1c reads the same for everyone.
export const codeLogLine = (email: string, code: string) => `Sign-in code for ${email}: ${formatCode(code)} (expires in 10 minutes)`;

async function sendCode(co: Company, person: Found, code: string, meta: RequestMeta, now: Date) {
  if (!mailRelay()) return void (person.admin ? console.log(codeLogLine(person.email, code)) : null);
  await send(codeEmail({ to: person.email, firstName: firstName(person.name), company: co.name, code, ...describeDevice(meta.userAgent), city: meta.city, at: now, timeZone: co.timeZone }));
}

// Five wrong tries use the code up; a new one is sent if the limits allow.
export async function checkSignInCode(sql: postgres.Sql, co: Company, email: string, input: string, meta: RequestMeta, now = new Date()): Promise<CodeChecked> {
  const normalized = email.trim().toLowerCase();
  const typed = normalizeCode(input);
  const company = co.address;
  const result = await sql.begin(async (tx): Promise<CodeChecked & { resend?: boolean }> => {
    const [row] = await tx.unsafe<{ id: string; person: string; code_hash: string; tries_left: number }[]>(
      `select id, person, code_hash, tries_left from ${t(company, "auth_codes")} where email = $1 and used_at is null and expires_at > $2 and tries_left > 0 order by created_at desc limit 1`,
      [normalized, now.toISOString()],
    );
    if (!row) return { ok: false, triesLeft: null, newCodeSent: false };
    if (typed.length === CODE_LENGTH && codeMatches(row.code_hash, normalized, typed)) {
      await tx.unsafe(`update ${t(company, "auth_codes")} set used_at = $2 where id = $1`, [row.id, now.toISOString()]);
      const sessionToken = await createSession(tx, company, row.person, now);
      await logEvent(tx, company, { at: now, who: row.person, event: "auth.signin", details: { email: normalized } });
      return { ok: true, sessionToken, personId: row.person };
    }
    const triesLeft = row.tries_left - 1;
    await tx.unsafe(`update ${t(company, "auth_codes")} set tries_left = $2 where id = $1`, [row.id, triesLeft]);
    await logEvent(tx, company, { at: now, who: row.person, event: "auth.code_failed", details: { email: normalized, triesLeft } });
    if (triesLeft > 0) return { ok: false, triesLeft, newCodeSent: false };
    return { ok: false, triesLeft: 0, newCodeSent: false, resend: !!(await findPerson(tx, company, normalized)) };
  });
  if (!result.ok && result.resend) {
    const again = await requestSignInCode(sql, co, normalized, meta, now);
    return { ok: false, triesLeft: 0, newCodeSent: again.ok };
  }
  if (result.ok) return { ok: true, sessionToken: result.sessionToken, personId: result.personId };
  return { ok: false, triesLeft: result.triesLeft, newCodeSent: result.newCodeSent };
}
