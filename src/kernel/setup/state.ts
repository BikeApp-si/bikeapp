// Where setup is (2b–2f) and what was said on the current step, from Bike 1's server/kernel/setup/state.ts: kept on
// the company's row while setup runs. It isn't a chat: it is never listed in Chats, and once setup is done only the
// done summary stays. Admins only, checked here.
import type postgres from "postgres";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { KernelError } from "../company.ts";
import { mustBeAdmin } from "./admin.ts";
import type { OrgReading } from "./organization.ts";
import type { TeamDraft } from "./team.ts";

type Db = postgres.TransactionSql | postgres.Sql;

export type SetupFile = { name: string; detail: string };

export type SetupMessage =
  | { from: "admin"; text: string; files: SetupFile[] }
  | { from: "bike"; status: "working"; since: string }
  | { from: "bike"; status: "done"; text: string; organization?: OrgReading; team?: TeamDraft }
  | { from: "bike"; status: "failed"; text: string };

export type SetupState = {
  step: "organization" | "team" | "done";
  messages: SetupMessage[];
  done?: { leftOut: string[]; noManager: string[] };
};

export async function readSetup(tx: Db, company: string, by: string): Promise<{ state: SetupState; doneAt: Date | null }> {
  const s = q(schemaFor(company));
  await mustBeAdmin(tx, s, by);
  const [c] = await tx.unsafe<{ setup: SetupState | null; done_at: Date | null }[]>(`select setup, setup_done_at as done_at from ${s}.company`);
  if (!c) throw new KernelError("No workspace.");
  return { state: c.setup ?? { step: c.done_at ? "done" : "organization", messages: [] }, doneAt: c.done_at };
}

// Setup's own writes; finish: setup is done from now.
export async function writeSetup(tx: Db, company: string, by: string, state: SetupState, opts: { finish?: boolean; at?: Date } = {}): Promise<void> {
  const s = q(schemaFor(company));
  await mustBeAdmin(tx, s, by);
  if (opts.finish) await tx.unsafe(`update ${s}.company set setup = $1, setup_done_at = $2`, [tx.json(state as never), (opts.at ?? new Date()).toISOString()]);
  else await tx.unsafe(`update ${s}.company set setup = $1`, [tx.json(state as never)]);
}

// Setup can't be changed once it is done (2f has no reply box; People takes changes after it).
export async function openSetup(tx: Db, company: string, by: string, step: SetupState["step"], now = new Date()): Promise<SetupState> {
  const { state, doneAt } = await readSetup(tx, company, by);
  if (doneAt) throw new KernelError("Setup is done. Make changes in People.");
  if (state.step !== step) throw new KernelError("That step is over. Reload the page.");
  if (state.messages.some((m) => m.from === "bike" && m.status === "working" && !stale(m.since, now))) throw new KernelError("Bike is still reading the last message.");
  return state;
}

// A reading still working after 10 minutes has stopped (as a chat reply does).
export const stale = (since: string, now = new Date()) => now.getTime() - Date.parse(since) > 10 * 60_000;

export const lastReading = (s: SetupState) => {
  for (let i = s.messages.length - 1; i >= 0; i--) {
    const m = s.messages[i]!;
    if (m.from === "bike" && m.status === "done" && (m.organization || m.team)) return m;
  }
  return null;
};

// Whether setup is done (Home sends an admin to setup until it is).
export async function setupDone(tx: Db, company: string): Promise<boolean> {
  const [c] = await tx.unsafe<{ done: boolean }[]>(`select setup_done_at is not null as done from ${q(schemaFor(company))}.company`);
  return !!c?.done;
}
