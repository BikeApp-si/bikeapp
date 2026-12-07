// Adding work for the worker (run.ts), from Bike 1's server/jobs/queue.ts. The job is written in the caller's
// transaction, so it exists only if what it will answer does; the worker is woken when that transaction commits
// (Postgres sends a notification only then), and looks again every minute in case it missed one.
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { SYSTEM_ID } from "../kernel/call.ts";

// The channel the worker listens on; the payload is the company's address.
export const JOBS_CHANNEL = "bike_jobs";

// by: the person it is for (null, or the daily job's own id, for none); message: the chat reply it answers.
export async function enqueue(tx: postgres.TransactionSql, company: string, by: string | null, kind: string, payload: object, opts: { message?: string | null; at?: Date } = {}): Promise<string> {
  const [job] = await tx.unsafe<{ id: string }[]>(
    `insert into ${q(schemaFor(company))}.jobs (person, kind, payload, message, created_at) values ($1, $2, $3, $4, $5) returning id`,
    [by === SYSTEM_ID ? null : by, kind, tx.json(payload as never), opts.message ?? null, (opts.at ?? new Date()).toISOString()],
  );
  await tx.unsafe(`select pg_notify($1, $2)`, [JOBS_CHANNEL, company]);
  return job!.id;
}
