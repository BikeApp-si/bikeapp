// Sign up on the root address, before the company exists (1b → 1c → 2a), then a one-use hand-off to the new address.
// Hosted only (src/hosted/ stays out of the open Bike): a company is made on bikeapp.si by sign-up; the open Bike
// makes its one company on first run (F20).
import type postgres from "postgres";
import { AddressError, createCompany, ensureDirectory } from "../kernel/directory.ts";
import { firstName } from "../lib/greeting.ts";
import { codeEmail } from "../mail/code-email.ts";
import { send } from "../mail/send.ts";
import { workspaceUrl } from "../web/host.ts";
import { CODE_LENGTH, CODE_TRIES, CODE_TTL_MS, codeMatches, hashCode, newCode, normalizeCode } from "../auth/code.ts";
import { describeDevice } from "../auth/device.ts";
import { maySignUp, NOT_INVITED, PILOT_EMAIL, TRIAL_ENDED, trialCode, trialLabel } from "./pilot.ts";
import { limitCodeRequest, limitTrialCompany } from "../auth/rate-limit.ts";
import { createHandoff } from "../auth/session.ts";
import type { CodeRequested, RequestMeta } from "../auth/signin.ts";
import { hashToken, newToken } from "../auth/tokens.ts";
import { inCompany, SYSTEM } from "../tenancy.ts";
import { isSource } from "./source.ts";

type Db = postgres.Sql | postgres.TransactionSql;

export type SignupInput = { name: string; email: string; company: string; timeZone: string; invite?: string | null; source?: string | null };
export type Signup = { id: string; name: string; email: string; company: string; invite: string | null; source: string | null; verifiedAt: Date | null; completedAt: Date | null };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function checkSignupInput(input: SignupInput): string | null {
  if (!input.name.trim()) return "Please enter your name.";
  if (!EMAIL.test(input.email.trim())) return "Please enter your work email.";
  if (!input.company.trim()) return "Please enter your company name.";
  return refusal(input.email, input.invite);
}

// A listed founder, or anyone with a trial link still on the list.
function refusal(email: string, invite: string | null | undefined): string | null {
  if (trialCode(invite) || maySignUp(email)) return null;
  return invite ? TRIAL_ENDED : NOT_INVITED;
}

async function issue(tx: Db, signup: Signup, meta: RequestMeta, now: Date) {
  const limited = await limitCodeRequest(tx, signup.email, meta.ip, now);
  if (!limited.ok) return { limited, code: null };
  await tx.unsafe(`update bike.signup_codes set tries_left = 0 where signup = $1 and used_at is null`, [signup.id]);
  const code = newCode();
  await tx.unsafe(`insert into bike.signup_codes (signup, email, code_hash, expires_at, tries_left, created_at, ip) values ($1, $2, $3, $4, $5, $6, $7)`, [
    signup.id, signup.email, hashCode(signup.email, code), new Date(now.getTime() + CODE_TTL_MS).toISOString(), CODE_TRIES, now.toISOString(), meta.ip,
  ]);
  return { limited, code };
}

const mail = (signup: Signup, code: string, meta: RequestMeta, now: Date, timeZone: string) =>
  send(codeEmail({ to: signup.email, firstName: firstName(signup.name), company: signup.company, code, ...describeDevice(meta.userAgent), city: meta.city, at: now, timeZone }));

const SIGNUP_COLUMNS = `id, name, email, company, invite, source, verified_at as "verifiedAt", completed_at as "completedAt"`;

// 1b Create company: keeps the sign-up and emails a code. Returns the token for the root address's cookie.
export async function startSignup(sql: postgres.Sql, input: SignupInput, meta: RequestMeta, now = new Date()): Promise<{ ok: true; token: string } | { ok: false; retryInMinutes: number }> {
  const refused = refusal(input.email, input.invite);
  if (refused) throw new AddressError(refused);
  await ensureDirectory(sql);
  const token = newToken();
  const result = await sql.begin(async (tx) => {
    const [signup] = await tx.unsafe<Signup[]>(
      `insert into bike.signups (token_hash, name, email, company, invite, source, created_at) values ($1, $2, $3, $4, $5, $6, $7) returning ${SIGNUP_COLUMNS}`,
      [hashToken(token), input.name.trim(), input.email.trim().toLowerCase(), input.company.trim(), trialCode(input.invite), isSource(input.source) ? input.source : null, now.toISOString()],
    );
    return { signup: signup!, ...(await issue(tx, signup!, meta, now)) };
  });
  if (!result.limited.ok) return result.limited;
  await mail(result.signup, result.code!, meta, now, input.timeZone);
  return { ok: true, token };
}

export async function signupForToken(sql: postgres.Sql, token: string | undefined): Promise<Signup | null> {
  if (!token) return null;
  await ensureDirectory(sql);
  const [row] = await sql.unsafe<Signup[]>(`select ${SIGNUP_COLUMNS} from bike.signups where token_hash = $1`, [hashToken(token)]);
  return row ?? null;
}

export async function resendSignupCode(sql: postgres.Sql, token: string, meta: RequestMeta, timeZone: string, now = new Date()): Promise<CodeRequested> {
  const signup = await signupForToken(sql, token);
  if (!signup || signup.completedAt) return { ok: true };
  const result = await sql.begin((tx) => issue(tx, signup, meta, now));
  if (!result.limited.ok) return result.limited;
  await mail(signup, result.code!, meta, now, timeZone);
  return { ok: true };
}

export type SignupCodeChecked = { ok: true } | { ok: false; triesLeft: number | null; newCodeSent: boolean };

export async function checkSignupCode(sql: postgres.Sql, token: string, input: string, meta: RequestMeta, timeZone: string, now = new Date()): Promise<SignupCodeChecked> {
  const signup = await signupForToken(sql, token);
  if (!signup) return { ok: false, triesLeft: null, newCodeSent: false };
  const typed = normalizeCode(input);
  const outcome = await sql.begin(async (tx) => {
    const [row] = await tx.unsafe<{ id: string; code_hash: string; tries_left: number }[]>(
      `select id, code_hash, tries_left from bike.signup_codes where signup = $1 and used_at is null and expires_at > $2 and tries_left > 0 order by created_at desc limit 1`,
      [signup.id, now.toISOString()],
    );
    if (!row) return { ok: false as const, triesLeft: null };
    if (typed.length === CODE_LENGTH && codeMatches(row.code_hash, signup.email, typed)) {
      await tx.unsafe(`update bike.signup_codes set used_at = $2 where id = $1`, [row.id, now.toISOString()]);
      await tx.unsafe(`update bike.signups set verified_at = $2 where id = $1`, [signup.id, now.toISOString()]);
      return { ok: true as const };
    }
    await tx.unsafe(`update bike.signup_codes set tries_left = $2 where id = $1`, [row.id, row.tries_left - 1]);
    return { ok: false as const, triesLeft: row.tries_left - 1 };
  });
  if (outcome.ok) return { ok: true };
  if (outcome.triesLeft === 0) {
    const again = await resendSignupCode(sql, token, meta, timeZone, now);
    return { ok: false, triesLeft: 0, newCodeSent: again.ok };
  }
  return { ok: false, triesLeft: outcome.triesLeft, newCodeSent: false };
}

// 2a Continue: the company with this person as its admin, and the hand-off link to its address.
export async function finishSignup(sql: postgres.Sql, token: string, choice: { address: string; timeZone: string }, meta: RequestMeta | null = null, now = new Date()): Promise<string> {
  const signup = await signupForToken(sql, token);
  if (!signup?.verifiedAt || signup.completedAt) throw new Error("This sign up isn't waiting for an address.");
  // Again before the company is made, in case the email or the link came off the list meanwhile.
  const refused = refusal(signup.email, signup.invite);
  if (refused) throw new AddressError(refused);
  const trial = trialCode(signup.invite);
  if (trial) {
    const limited = await limitTrialCompany(sql, meta?.ip ?? "unknown", now);
    if (!limited.ok) throw new AddressError(`Too many new companies from this network today. Try again in ${limited.retryInMinutes} minutes, or write to ${PILOT_EMAIL}.`);
  }
  // Claimed first, so the same sign-up can't make two companies at once; given back if the company can't be made.
  const claimed = await sql.unsafe(`update bike.signups set completed_at = $2 where id = $1 and completed_at is null returning id`, [signup.id, now.toISOString()]);
  if (!claimed.length) throw new Error("This sign up isn't waiting for an address.");
  let created: { address: string; personId: string };
  try {
    created = await createCompany(sql, { address: choice.address, name: signup.company, timeZone: choice.timeZone, admin: { name: signup.name, email: signup.email }, trial: trial ? trialLabel(trial) : null, source: signup.source, at: now });
  } catch (e) {
    await sql.unsafe(`update bike.signups set completed_at = null where id = $1`, [signup.id]);
    throw e;
  }
  // The hand-off is kept in the new company, so it is written for it (tenancy.ts).
  const handoff = await inCompany(created.address, SYSTEM, () => createHandoff(sql, created.address, created.personId, now));
  return workspaceUrl(choice.address, `/handoff?t=${encodeURIComponent(handoff)}`);
}
