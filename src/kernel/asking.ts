// Who is asking, told to Postgres for its row security (tables/security.ts): every kernel transaction names its
// company and works as the system (rules, recounts, links emptied, the worker); the statements that are a person's own
// (their reads of a sheet, the row they add, change, move or delete) run as that person, so the database checks
// them too. Settings are local to the transaction, and a savepoint that fails puts them back.
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { SYSTEM } from "../tenancy.ts";
import { SYSTEM_ID, type Call } from "./call.ts";

export async function asking(tx: postgres.TransactionSql, company: string, who: string = SYSTEM): Promise<void> {
  await tx.unsafe(`select set_config('fw.company', $1, true), set_config('fw.person', $2, true)`, [schemaFor(company), who]);
}

// Whether the call is a person's own act, checked by the kernel against their roles as they are (not a rule, an undo,
// a tidy as admin, or what goes with a deleted row).
export const personal = (call: Call) => !call.asRule && !call.restoring && !call.wide && call.ctx.person !== SYSTEM_ID;

// Runs one statement as the call's person, then goes back to the system. A statement that fails leaves the
// transaction (or its savepoint) to roll back, which puts the setting back too.
export async function asThePerson<T>(call: Call, fn: () => Promise<T>): Promise<T> {
  if (!personal(call)) return fn();
  await call.tx.unsafe(`select set_config('fw.person', $1, true)`, [call.ctx.person]);
  const out = await fn();
  await call.tx.unsafe(`select set_config('fw.person', $1, true)`, [SYSTEM]);
  return out;
}
