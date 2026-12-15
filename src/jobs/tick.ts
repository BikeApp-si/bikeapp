import type postgres from "postgres";
import { EmailError } from "../mail/send.ts";
import { ensureKernel } from "../kernel/company.ts";
import { runDateRules } from "../kernel/dates.ts";
import { queueMorningEmails } from "../kernel/morning.ts";
import { runRepeats } from "../kernel/repeats.ts";
import { sendScheduledReports } from "../kernel/report/scheduled.ts";
import { queueWeeklyEmails } from "../kernel/weekly.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { failInterrupted, runQueued } from "./run.ts";
import { isPractice, removeExpiredPractice } from "../kernel/practice.ts";
import { building, inCompany, SYSTEM } from "../tenancy.ts";

// The morning jobs and the outbox, from Bike 1's server/jobs/tick.ts. Every hour each company is checked in its own
// time zone: from 06:00 its repeating rules add their rows, then its date rules run (both catching up on anything
// missed); from 07:00 its morning emails, a Monday's weekly emails to admins and scheduled reports are queued. All are safe to run again: a rule runs once per row and date, a
// repeating rule once per date, a person gets one morning email a day. The outbox is sent every minute, only what
// committed transactions wrote to it. How each email reads is mail/render.ts; the sender is passed in.

const hourIn = (timeZone: string, at: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(at));

// only: one company (tests); every company when left out.
type Only = { company?: string };

// Every company: each schema that keeps a company row, with its address and time zone.
// Read across companies, so by the owner (tenancy.ts).
async function companies(app: postgres.Sql, only: Only): Promise<{ address: string; timeZone: string }[]> {
  const sql = building(app);
  if (only.company) {
    const [c] = await sql.unsafe<{ time_zone: string }[]>(`select time_zone from ${q(schemaFor(only.company))}.company`);
    return c ? [{ address: only.company, timeZone: c.time_zone }] : [];
  }
  const schemas = await sql.unsafe<{ schema: string }[]>(
    `select table_schema as schema from information_schema.tables where table_name = 'company' and table_schema like 'co\\_%' order by table_schema`,
  );
  const out: { address: string; timeZone: string }[] = [];
  for (const { schema } of schemas) {
    // A company set up before it kept its address (a test's or a replay's) has none, and isn't run.
    const [c] = await sql.unsafe<{ address: string | null; time_zone: string }[]>(`select to_jsonb(c) ->> 'address' as address, time_zone from ${q(schema)}.company c`);
    if (c?.address) out.push({ address: c.address, timeZone: c.time_zone });
  }
  return out;
}

// One company's trouble never holds up the others; the run fails afterwards, so it is tried again.
async function eachCompany(sql: postgres.Sql, only: Only, fn: (c: { address: string; timeZone: string }) => Promise<void>) {
  const failed: unknown[] = [];
  for (const c of await companies(sql, only)) {
    try {
      await ensureKernel(sql, c.address);
      // Each company's work is the system's, for that company alone.
      await inCompany(c.address, SYSTEM, () => fn(c));
    } catch (e) {
      console.error(`Company ${c.address}:`, e);
      failed.push(e);
    }
  }
  if (failed.length) throw new AggregateError(failed, `${failed.length} compan${failed.length === 1 ? "y" : "ies"} failed`);
}

export async function tick(sql: postgres.Sql, at = new Date(), only: Only = {}): Promise<void> {
  await eachCompany(sql, only, async (c) => {
    // A practice copy 30 days old goes first; nothing runs in it after (kernel/practice.ts).
    if (await removeExpiredPractice(sql, c.address, at)) return;
    const hour = hourIn(c.timeZone, at);
    if (hour >= 6) await runRepeats(sql, c.address, at);
    if (hour >= 6) await runDateRules(sql, c.address, at);
    if (hour >= 7) await queueMorningEmails(sql, c.address, at);
    if (hour >= 7) await queueWeeklyEmails(sql, c.address, at);
    if (hour >= 7) await sendScheduledReports(sql, c.address, at);
  });
}

// The generic jobs (run.ts): every company's queued ones, each company's in turn. The worker runs this every minute, as
// well as when a job is queued; it is safe to run twice at once (a job is claimed once).
export async function runJobs(sql: postgres.Sql, only: Only = {}): Promise<void> {
  await eachCompany(sql, only, async (c) => void (await runQueued(sql, c.address)));
}

// When the worker starts: jobs a stopped worker left running are marked failed.
export async function failInterruptedJobs(sql: postgres.Sql, only: Only = {}): Promise<void> {
  await eachCompany(sql, only, (c) => failInterrupted(sql, c.address));
}

// seq: the email's number in the outbox, for its signed reply address.
export type Mail = { company: string; to: string; name: string; kind: string; payload: unknown; seq: string };
export type Send = (mail: Mail) => Promise<void>;

// Sends what the outbox holds, oldest first, one email at a time, marking each as sent once it has gone. Each is
// claimed so two workers never send it twice; a refused email stays unsent and is tried again next minute, and the
// ones after it still go out. One app's notify messages waiting for one person at once go as one email (a date rule's
// reminders for 17 deals in the morning were 17 emails).
export async function sendOutbox(sql: postgres.Sql, send: Send, only: Only = {}): Promise<void> {
  await eachCompany(sql, only, async (c) => {
    const s = q(schemaFor(c.address));
    // A practice copy emails no one: what it queues is kept as sent and never goes out.
    if (await isPractice(sql, c.address)) return void (await sql.unsafe(`update ${s}.outbox set sent_at = now() where sent_at is null`));
    const waiting = await sql.unsafe<{ id: string; person: string; kind: string; app: string | null }[]>(
      `select id, person, kind, payload ->> 'app' as app from ${s}.outbox where sent_at is null order by created_at, seq`,
    );
    for (const ids of together(waiting))
      await sql.begin(async (tx) => {
        const ms = await tx.unsafe<{ id: string; kind: string; payload: unknown; email: string; name: string; seq: string }[]>(
          `select o.id, o.seq::text as seq, o.kind, o.payload, p.email, p.name from ${s}.outbox o join ${s}.people p on p.id = o.person
           where o.id = any($1::uuid[]) and o.sent_at is null order by o.created_at, o.seq for update of o skip locked`,
          [ids],
        );
        const m = ms[0];
        if (!m) return;
        const many = ms.length > 1;
        const payload = many ? { ...(m.payload as { app: string; appName: string }), items: ms.map((x) => x.payload) } : m.payload;
        // A permanent refusal (an example address, one Postmark marked inactive) is let go, not tried every minute.
        const done = await send({ company: c.address, to: m.email, name: m.name, kind: many ? "notify_many" : m.kind, payload, seq: m.seq }).then(
          () => true,
          (e: Error) => {
            const permanent = e instanceof EmailError && e.permanent;
            console.error(`Email ${m.id} to ${m.email} not sent${permanent ? " and won't be tried again" : ""}: ${e.message}`);
            return permanent;
          },
        );
        if (done) await tx.unsafe(`update ${s}.outbox set sent_at = now() where id = any($1::uuid[])`, [ms.map((x) => x.id)]);
      });
  });
}

// The outbox's emails in the order they go: each alone, but one person's notify messages from one app together,
// where the first of them stood.
export function together(waiting: { id: string; person: string; kind: string; app: string | null }[]): string[][] {
  const out: string[][] = [];
  const groups = new Map<string, string[]>();
  for (const w of waiting) {
    if (w.kind !== "notify" || !w.app) {
      out.push([w.id]);
      continue;
    }
    const key = `${w.person} ${w.app}`;
    const g = groups.get(key);
    if (g) g.push(w.id);
    else {
      const fresh = [w.id];
      groups.set(key, fresh);
      out.push(fresh);
    }
  }
  return out;
}
