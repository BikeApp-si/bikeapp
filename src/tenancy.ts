// Which company a piece of work is for, and who is asking, told to Postgres on every query (row security,
// tables/security.ts). An entry point (a page's request by its address, an agent's call, an email reply, a job) runs
// its work inside inCompany; the connection the service holds is guarded, so every transaction it opens names that
// company and person first, and a query made outside a transaction runs in one that does. Work done outside any
// company (the root address, sign-up) names none, and sees no company's rows.
// The service holds two connections: the app's own role for everything, and the owner, which alone may build and
// change tables (installing an app, a company's setup); building(sql) is the owner for the work that does.
import { AsyncLocalStorage } from "node:async_hooks";
import type postgres from "postgres";
import { schemaFor } from "./tables/apply.ts";

export const SYSTEM = "system";
type Who = { company: string | null; person: string };
const who = new AsyncLocalStorage<Who>();

// Runs fn for this company, as this person (a person's id) or the system (the kernel's own work, the worker).
export function inCompany<T>(company: string | null, person: string, fn: () => Promise<T>): Promise<T> {
  return who.run({ company, person }, fn);
}

// Once a request knows its person (after sign-in), what it does next is theirs.
export function askingAs(person: string): void {
  const w = who.getStore();
  if (w) w.person = person;
}

export const current = (): Readonly<Who> | undefined => who.getStore();

async function name(tx: postgres.TransactionSql, w: Who): Promise<void> {
  if (!w.company) return;
  await tx.unsafe(`select set_config('fw.company', $1, true), set_config('fw.person', $2, true)`, [schemaFor(w.company), w.person]);
}

const GUARDED = Symbol("guarded");
const owners = new WeakMap<object, postgres.Sql>();

// The connection, naming the company and person of the work in hand on every transaction.
export function guard(sql: postgres.Sql): postgres.Sql {
  if ((sql as unknown as Record<symbol, boolean>)[GUARDED]) return sql;
  const begin = (...args: unknown[]) => {
    const fn = args.pop() as (tx: postgres.TransactionSql) => unknown;
    const w = who.getStore();
    return (sql.begin as (...a: unknown[]) => Promise<unknown>)(...args, async (tx: postgres.TransactionSql) => {
      if (w) await name(tx, w);
      return fn(tx);
    });
  };
  const unsafe = (query: string, params?: unknown[], opts?: unknown) => {
    const w = who.getStore();
    if (!w?.company) return sql.unsafe(query, params as never, opts as never);
    return sql.begin(async (tx) => {
      await name(tx, w);
      return tx.unsafe(query, params as never, opts as never);
    });
  };
  return new Proxy(sql, {
    get(target, prop) {
      if (prop === GUARDED) return true;
      if (prop === "begin") return begin;
      if (prop === "unsafe") return unsafe;
      const v = Reflect.get(target, prop, target) as unknown;
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

// The service's connection and the owner's beside it; without one, the connection builds tables itself (tests, a
// database where the app's role is the owner).
let lastOwner: postgres.Sql | null = null;
export function withOwner(sql: postgres.Sql, owner: postgres.Sql): postgres.Sql {
  owners.set(sql, owner);
  lastOwner = owner;
  return sql;
}

export const building = (sql: postgres.Sql): postgres.Sql => owners.get(sql) ?? sql;

// The owner, for a table made the first time it is needed from inside other work (it holds nothing that work holds);
// db itself when the service has no separate owner.
export const ownerFor = <T>(db: T): postgres.Sql | T => lastOwner ?? db;
