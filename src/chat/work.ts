// What every chat job shares (Bike 1's job payloads and withWorkspace): the company, the person it is for, the chat and
// Bike's reply it writes as it works, and the clock. Each job reads and writes with its person's own access.
import type postgres from "postgres";
import type { Who as AiWho } from "../ai/log.ts";
import type { Call } from "../kernel/call.ts";
import { updateMessage, type Part, type Who } from "../kernel/chats.ts";
import { asPerson } from "../kernel/reads.ts";
import { building } from "../tenancy.ts";

// now: the clock as an ISO string (tests and replays); left out, the job runs now.
export type ChatJob = { company: string; person: string; chatId: string; replyId: string; now?: string };

export type Work = {
  sql: postgres.Sql;
  job: ChatJob;
  now: () => Date;
  w: Who; // for chats
  ai: AiWho; // for the gateway
  // A read or write in one transaction, with the person's access.
  call: <T>(fn: (call: Call) => Promise<T>) => Promise<T>;
  tx: <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) => Promise<T>;
  // The same, as the owner: a transaction that installs apps (Create, a build) builds tables (tenancy.ts).
  build: <T>(fn: (tx: postgres.TransactionSql) => Promise<T>) => Promise<T>;
  say: (m: { text?: string; parts?: Part[]; status?: "working" | "done" | "failed" }) => Promise<void>;
};

export function workFor(sql: postgres.Sql, job: ChatJob): Work {
  const now = () => (job.now ? new Date(job.now) : new Date());
  const w: Who = { company: job.company, person: job.person, now: now() };
  return {
    sql,
    job,
    now,
    w,
    ai: { sql, company: job.company, person: job.person, chat: job.chatId, now },
    call: (fn) => asPerson(sql, job.company, job.person, now(), (call) => fn({ ...call, ctx: { ...call.ctx, now: now() } })),
    tx: (fn) => sql.begin((tx) => fn(tx)) as never,
    build: (fn) => building(sql).begin((tx) => fn(tx)) as never,
    say: (m) => sql.begin((tx) => updateMessage(tx, w, job.replyId, m)).then(() => undefined),
  };
}

// The worker's handle on the database for chat jobs: set once by registerChatJobs (jobs.ts).
let db: postgres.Sql | null = null;
export const setChatSql = (sql: postgres.Sql) => void (db = sql);
export function chatSql(): postgres.Sql {
  if (!db) throw new Error("Chat jobs aren't registered.");
  return db;
}
