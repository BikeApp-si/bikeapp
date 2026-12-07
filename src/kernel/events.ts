// What happened besides rows changing, for the Audit log (F12 shows them with the change sets): a report run, a
// report saved or scheduled, a view shared, an agent made. Only added.
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";

export type Event = { at: Date; who: string | null; agent?: string | null; app?: string | null; event: string; details?: Record<string, unknown>; chat?: string | null };
type Db = postgres.TransactionSql | postgres.Sql;

export async function logEvent(tx: Db, company: string, e: Event): Promise<void> {
  await tx.unsafe(`insert into ${q(schemaFor(company))}.events (at, who, agent, app, event, details, chat) values ($1, $2, $3, $4, $5, $6, $7)`, [
    e.at.toISOString(),
    e.who,
    e.agent ?? null,
    e.app ?? null,
    e.event,
    tx.json((e.details ?? {}) as never),
    e.chat ?? null,
  ]);
}

export type Logged = { at: Date; who: string | null; agent: string | null; app: string | null; event: string; details: Record<string, unknown>; chat: string | null };

export async function eventsOf(tx: Db, company: string, opts: { event?: string[]; chat?: string } = {}): Promise<Logged[]> {
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.event) where.push(`event = any($${params.push(opts.event)}::text[])`);
  if (opts.chat) where.push(`chat = $${params.push(opts.chat)}`);
  const list = await tx.unsafe<Logged[]>(`select at, who, agent, app, event, details, chat from ${q(schemaFor(company))}.events${where.length ? ` where ${where.join(" and ")}` : ""} order by seq`, params as never[]);
  return [...list];
}
