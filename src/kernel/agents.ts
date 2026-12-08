import { createHash, randomBytes } from "node:crypto";
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { KernelError } from "./company.ts";
import { appOf, loadSetup, sheetOf } from "./setup.ts";
import { importIn, writeIn, type Ctx, type ImportRow, type Op, type Written } from "./write.ts";

// Agents as members (F6, plan §9j). An agent has its own key and works for one person: never with more than that
// person may do (an app file's roles name people, so an agent's access is its person's), held to some apps or to
// reading only if its admin says so. Every change set it makes names it, and the way in. A bigger call (any delete,
// or more rows than its limit) isn't made: it waits on its person, who approves or declines it. A request id makes a
// retry give the first answer again and write nothing. Admins make and revoke agents; the key is shown once and only
// its hash is kept.

export const DEFAULT_NAME = "Claude Code";
const MAX_NAME = 40;

export type Agent = { id: string; name: string; person: string; apps: string[] | null; readOnly: boolean; rowLimit: number; callsPerHour: number };
type AgentRow = { id: string; name: string; person: string; apps: string[] | null; read_only: boolean; row_limit: number; calls_per_hour: number };
const fromRow = (r: AgentRow): Agent => ({ id: r.id, name: r.name, person: r.person, apps: r.apps, readOnly: r.read_only, rowLimit: r.row_limit, callsPerHour: r.calls_per_hour });

// What an agent's call to write gets back: what was written, or the change that now waits on its person.
export type Held = { id: string; on: string; what: string };
export type Answer = (Written & { held?: undefined }) | { held: Held };
type HeldCall = { kind: "write"; ops: Op[] } | { kind: "import"; app: string; sheet: string; input: ImportRow[]; match?: string };

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

async function mustBeAdmin(tx: postgres.TransactionSql, s: string, person: string) {
  const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${s}.people where id = $1`, [person]);
  if (!p?.admin) throw new KernelError("Only admins can do that.");
}

export type NewAgent = { name?: string; person?: string; apps?: string[]; readOnly?: boolean; rowLimit?: number; callsPerHour?: number };

// An admin makes an agent, for themselves unless they name its person. The key is returned once.
export async function makeAgent(sql: postgres.Sql, company: string, by: string, opts: NewAgent = {}, at = new Date()): Promise<{ id: string; key: string; hint: string }> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    const name = opts.name?.trim().replace(/\s+/g, " ") || DEFAULT_NAME;
    if (name.length > MAX_NAME) throw new KernelError(`An agent's name is at most ${MAX_NAME} characters.`);
    const person = opts.person ?? by;
    const [p] = await tx.unsafe(`select 1 from ${s}.people where id = $1`, [person]);
    if (!p) throw new KernelError("An agent works for someone in People.");
    if (opts.apps) {
      const known = new Set((await tx.unsafe<{ id: string }[]>(`select id from ${s}.apps where removed_at is null`)).map((a) => a.id));
      if (opts.apps.some((a) => !known.has(a))) throw new KernelError("That app doesn't exist.");
    }
    const key = `bike_${randomBytes(32).toString("base64url")}`;
    const hint = key.slice(-4);
    const [made] = await tx.unsafe<{ id: string }[]>(
      `insert into ${s}.agents (name, person, key_hash, hint, apps, read_only, row_limit, calls_per_hour, created_at, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
      [name, person, hash(key), hint, (opts.apps ?? null) as never, opts.readOnly ?? false, opts.rowLimit ?? 10, opts.callsPerHour ?? 300, at.toISOString(), by],
    );
    return { id: made!.id, key, hint };
  });
}

export async function listAgents(sql: postgres.Sql, company: string, by: string) {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    return [...(await tx.unsafe<{ id: string; name: string; hint: string; person: string; apps: string[] | null; read_only: boolean }[]>(
      `select a.id, a.name, a.hint, p.name as person, a.apps, a.read_only from ${s}.agents a join ${s}.people p on p.id = a.person where a.revoked_at is null order by a.created_at, a.name`,
    ))];
  });
}

export async function revokeAgent(sql: postgres.Sql, company: string, by: string, id: string, at = new Date()): Promise<void> {
  const s = q(schemaFor(company));
  await sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    const gone = await tx.unsafe(`update ${s}.agents set revoked_at = $2 where id = $1 and revoked_at is null returning 1`, [id, at.toISOString()]);
    if (!gone.length) throw new KernelError("That agent is already revoked.");
  });
}

// The agent behind a key, in this company only, or null: no key, a wrong or revoked one.
export async function agentForKey(sql: postgres.Sql, company: string, key: string | null | undefined): Promise<Agent | null> {
  if (!key?.startsWith("bike_")) return null;
  const [r] = await sql.unsafe<AgentRow[]>(`select id, name, person, apps, read_only, row_limit, calls_per_hour from ${q(schemaFor(company))}.agents where key_hash = $1 and revoked_at is null`, [hash(key)]);
  return r ? fromRow(r) : null;
}

// One more call this hour, or how many minutes until the agent may call again.
export async function countCall(sql: postgres.Sql, company: string, agent: string, at = new Date()): Promise<{ ok: true } | { ok: false; retryInMinutes: number }> {
  const s = q(schemaFor(company));
  const [r] = await sql.unsafe<{ hour_start: Date; calls_this_hour: number; calls_per_hour: number }[]>(
    `update ${s}.agents set hour_start = case when hour_start is null or hour_start <= $2::timestamptz - interval '1 hour' then $2::timestamptz else hour_start end,
       calls_this_hour = case when hour_start is null or hour_start <= $2::timestamptz - interval '1 hour' then 1 else calls_this_hour + 1 end
     where id = $1 returning hour_start, calls_this_hour, calls_per_hour`,
    [agent, at.toISOString()],
  );
  if (!r || r.calls_this_hour <= r.calls_per_hour) return { ok: true };
  return { ok: false, retryInMinutes: Math.max(1, Math.ceil((r.hour_start.getTime() + 3_600_000 - at.getTime()) / 60_000)) };
}

type Call = { company: string; agent: string; requestId?: string; today: string; now?: Date };

async function loadAgent(tx: postgres.TransactionSql, s: string, id: string): Promise<Agent> {
  const [r] = await tx.unsafe<AgentRow[]>(`select id, name, person, apps, read_only, row_limit, calls_per_hour from ${s}.agents where id = $1 and revoked_at is null`, [id]);
  if (!r) throw new KernelError("This agent's key no longer works. Ask an admin for a new one.");
  return fromRow(r);
}

// The answer a request already has, or null when this is its first time (claimed now, in this transaction).
async function claim(tx: postgres.TransactionSql, s: string, agent: string, requestId: string | undefined): Promise<Answer | null> {
  if (!requestId) return null;
  const fresh = await tx.unsafe(`insert into ${s}.agent_requests (agent, request_id) values ($1, $2) on conflict do nothing returning 1`, [agent, requestId]);
  if (fresh.length) return null;
  const [r] = await tx.unsafe<{ answer: Answer | null }[]>(`select answer from ${s}.agent_requests where agent = $1 and request_id = $2`, [agent, requestId]);
  if (!r?.answer) throw new KernelError("That request is still being made. Try again in a moment.");
  return r.answer;
}

async function keep(tx: postgres.TransactionSql, s: string, agent: string, requestId: string | undefined, answer: Answer) {
  if (requestId) await tx.unsafe(`update ${s}.agent_requests set answer = $3 where agent = $1 and request_id = $2`, [agent, requestId, tx.json(answer as never)]);
}

// The rows a call touches, in words, by what it does and where: "delete 3 expenses and add 12 candidates".
function whatIs(setup: Awaited<ReturnType<typeof loadSetup>>, c: HeldCall): string {
  const counts = new Map<string, { n: number; words: (n: number) => string }>();
  const note = (verb: string, app: string, sheet: string, n = 1) => {
    const a = appOf(setup, app);
    const sh = sheetOf(a, sheet);
    const k = `${verb}|${a.id}|${sh.id}`;
    const was = counts.get(k)?.n ?? 0;
    counts.set(k, { n: was + n, words: (m) => `${verb} ${m} ${m === 1 ? (sh.row?.one ?? "row") : (sh.row?.many ?? "rows")} in ${sh.name}` });
  };
  if (c.kind === "import") note("bring in", c.app, c.sheet, c.input.length);
  else for (const o of c.ops) note({ add: "add", change: "change", move: "move", delete: "delete", reverse: "reverse", decide: "decide on" }[o.kind], o.app, o.sheet);
  const parts = [...counts.values()].map((v) => v.words(v.n));
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]!;
}

// Whether the call may go ahead as the agent, and whether it is big enough to wait: refused in plain words when it
// reaches outside the agent's apps or the agent only reads.
function mustFit(agent: Agent, setup: Awaited<ReturnType<typeof loadSetup>>, c: HeldCall): { holds: boolean } {
  if (agent.readOnly) throw new KernelError("This agent only reads, so it can't change anything.");
  const apps = c.kind === "import" ? [c.app] : c.ops.map((o) => o.app);
  for (const ref of apps) {
    const app = appOf(setup, ref);
    if (agent.apps && !agent.apps.includes(app.id)) throw new KernelError(`This agent can't work in ${app.file.name}.`);
  }
  const rows = c.kind === "import" ? c.input.length : c.ops.filter((o) => o.kind !== "decide").length;
  return { holds: (c.kind === "write" && c.ops.some((o) => o.kind === "delete")) || rows > agent.rowLimit };
}

async function run(tx: postgres.TransactionSql, ctx: Ctx, c: HeldCall): Promise<Written> {
  return c.kind === "write" ? writeIn(tx, ctx, c.ops) : importIn(tx, ctx, c.app, c.sheet, c.input, { match: c.match });
}

async function through(sql: postgres.Sql, a: Call, c: HeldCall): Promise<Answer> {
  const s = q(schemaFor(a.company));
  return sql.begin(async (tx) => {
    const agent = await loadAgent(tx, s, a.agent);
    const again = await claim(tx, s, agent.id, a.requestId);
    if (again) return again;
    const setup = await loadSetup(tx, a.company, a.today);
    const { holds } = mustFit(agent, setup, c);
    let answer: Answer;
    if (holds) {
      const what = whatIs(setup, c);
      const [h] = await tx.unsafe<{ id: string }[]>(`insert into ${s}.held_changes (agent, person, call, what, created_at) values ($1, $2, $3, $4, $5) returning id`, [
        agent.id,
        agent.person,
        tx.json(c as never),
        what,
        (a.now ?? new Date()).toISOString(),
      ]);
      answer = { held: { id: h!.id, on: setup.people.get(agent.person)?.name ?? "its person", what } };
    } else {
      answer = await run(tx, { company: a.company, person: agent.person, way: "mcp", agent: agent.name, today: a.today, ...(a.now ? { now: a.now } : {}) }, c);
    }
    await keep(tx, s, agent.id, a.requestId, answer);
    return answer;
  });
}

// An agent's writes, through the one door as its person, or waiting on them.
export const agentWrite = (sql: postgres.Sql, a: Call, ops: Op[]) => through(sql, a, { kind: "write", ops });
export const agentImport = (sql: postgres.Sql, a: Call, app: string, sheet: string, input: ImportRow[], opts: { match?: string } = {}) =>
  through(sql, a, { kind: "import", app, sheet, input, ...(opts.match ? { match: opts.match } : {}) });

class Checked extends Error {
  constructor(readonly found: { added: number; updated: number; waitsOn: string | null }) {
    super("checked");
  }
}

// An import checked as the agent would make it, every row through the kernel, and rolled back: what it would add and
// change, and on whom it would wait. Nothing is kept, the request id isn't used.
export async function agentCheckImport(sql: postgres.Sql, a: Omit<Call, "requestId">, app: string, sheet: string, input: ImportRow[], opts: { match?: string } = {}) {
  const s = q(schemaFor(a.company));
  const c: HeldCall = { kind: "import", app, sheet, input, ...(opts.match ? { match: opts.match } : {}) };
  try {
    await sql.begin(async (tx) => {
      const agent = await loadAgent(tx, s, a.agent);
      const setup = await loadSetup(tx, a.company, a.today);
      const { holds } = mustFit(agent, setup, c);
      const done = await importIn(tx, { company: a.company, person: agent.person, way: "mcp", agent: agent.name, today: a.today, ...(a.now ? { now: a.now } : {}) }, app, sheet, input, { match: opts.match });
      throw new Checked({ added: done.added, updated: done.updated, waitsOn: holds ? (setup.people.get(agent.person)?.name ?? "its person") : null });
    });
  } catch (e) {
    if (e instanceof Checked) return e.found;
    throw e;
  }
  throw new Error("unreachable");
}

export type HeldItem = { id: string; agent: string; what: string; at: Date };

// What agents' bigger changes wait on this person, oldest first (part of their Waiting on me).
export async function heldFor(sql: postgres.Sql, company: string, person: string): Promise<HeldItem[]> {
  const s = q(schemaFor(company));
  return [...(await sql.unsafe<HeldItem[]>(
    `select h.id, a.name as agent, h.what, h.created_at as at from ${s}.held_changes h join ${s}.agents a on a.id = h.agent where h.person = $1 and h.decided is null order by h.created_at, h.seq`,
    [person],
  ))];
}

// The person approves an agent's change, and it is made as it would have been, checked again now as the agent (its
// key still working, its apps, its person's access); or declines it, and nothing is made.
export async function decideHeld(sql: postgres.Sql, ctx: Ctx, id: string, choice: "approve" | "decline"): Promise<Written | null> {
  const s = q(schemaFor(ctx.company));
  return sql.begin(async (tx) => {
    const [h] = await tx.unsafe<{ agent: string; person: string; call: HeldCall; decided: string | null }[]>(`select agent, person, call, decided from ${s}.held_changes where id = $1 for update`, [id]);
    if (!h || h.person !== ctx.person) throw new KernelError("That isn't waiting on you.");
    if (h.decided) throw new KernelError("That change has already been approved or declined.");
    const at = (ctx.now ?? new Date()).toISOString();
    if (choice === "decline") {
      await tx.unsafe(`update ${s}.held_changes set decided = 'declined', decided_by = $2, decided_at = $3 where id = $1`, [id, ctx.person, at]);
      return null;
    }
    const agent = await loadAgent(tx, s, h.agent);
    mustFit(agent, await loadSetup(tx, ctx.company, ctx.today), h.call);
    const done = await run(tx, { company: ctx.company, person: agent.person, way: "mcp", agent: agent.name, today: ctx.today, ...(ctx.now ? { now: ctx.now } : {}) }, h.call);
    await tx.unsafe(`update ${s}.held_changes set decided = 'approved', decided_by = $2, decided_at = $3, change_set = $4 where id = $1`, [id, ctx.person, at, done.changeSet]);
    return done;
  });
}
