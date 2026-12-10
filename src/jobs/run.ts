// Running the jobs the app adds (queue.ts), from Bike 1's server/jobs/run.ts. Each company keeps its own jobs table.
// A job is claimed in its own transaction (skipping any another worker holds, so two workers never run one twice),
// run like a request, then marked done or failed. A failed job isn't tried again by itself: its reply reads as
// stopped, with Try again, which queues a new one. A job's own failures are written to its reply by the job itself;
// `error` keeps what it was for the log.
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { current, inCompany, SYSTEM } from "../tenancy.ts";

// What a runner is told besides its payload: the company, the job, the person it is for and the reply it answers.
export type Job = { id: string; company: string; kind: string; person: string | null; message: string | null };
type Runner = (payload: never, job: Job) => Promise<void>;
const runners = new Map<string, Runner>();

export function register<P>(kind: string, run: (payload: P, job: Job) => Promise<void>): void {
  runners.set(kind, run as Runner);
}

type Claimed = Job & { payload: unknown };

async function claim(sql: postgres.Sql, company: string): Promise<Claimed | null> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    const [next] = await tx.unsafe<{ id: string; kind: string; payload: unknown; person: string | null; message: string | null }[]>(
      `select id, kind, payload, person, message from ${s}.jobs where status = 'queued' order by created_at, seq limit 1 for update skip locked`,
    );
    if (!next) return null;
    await tx.unsafe(`update ${s}.jobs set status = 'running', started_at = now() where id = $1`, [next.id]);
    return { ...next, company };
  });
}

async function finish(sql: postgres.Sql, company: string, id: string, error: string | null) {
  await sql.unsafe(`update ${q(schemaFor(company))}.jobs set status = $2, error = $3, finished_at = now() where id = $1`, [id, error ? "failed" : "done", error]);
}

// Runs one claimed job to the end, with one line in the log (kind, job, how it ended, how long).
async function runOne(sql: postgres.Sql, job: Claimed) {
  const run = runners.get(job.kind);
  const started = Date.now();
  const { payload, ...about } = job;
  try {
    if (!run) throw new Error(`No runner for ${job.kind}`);
    await run(payload as never, about);
    await finish(sql, job.company, job.id, null);
    console.log(`Job ${job.kind} ${job.id} done in ${Date.now() - started} ms`);
  } catch (e) {
    console.error(`Job ${job.kind} ${job.id} failed in ${Date.now() - started} ms:`, e);
    await finish(sql, job.company, job.id, e instanceof Error ? e.message : String(e));
  }
}

// Every queued job in a company, oldest first, until none is left. Tests call this directly.
export async function runQueued(sql: postgres.Sql, company: string): Promise<number> {
  // A job is the system's work for its company (tenancy.ts).
  if (current()?.company !== company) return inCompany(company, SYSTEM, () => runQueued(sql, company));
  let n = 0;
  for (let job = await claim(sql, company); job; job = await claim(sql, company)) {
    await runOne(sql, job);
    n++;
  }
  return n;
}

// Jobs a stopped worker left running can't be picked up halfway: they are marked failed (the worker does this when it
// starts), and their replies read as stopped, with Try again. A build is the exception: it keeps People and each app as
// they are made, one change set each, so it is queued again and goes on from the first app not yet made.
export async function failInterrupted(sql: postgres.Sql, company: string): Promise<void> {
  if (current()?.company !== company) return inCompany(company, SYSTEM, () => failInterrupted(sql, company));
  await sql.unsafe(`update ${q(schemaFor(company))}.jobs set status = 'queued', started_at = null where status = 'running' and kind = 'build'`);
  await sql.unsafe(`update ${q(schemaFor(company))}.jobs set status = 'failed', error = 'The worker stopped while this ran.', finished_at = now() where status = 'running'`);
}
