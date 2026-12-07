// Who may use the books (Bike 1's server/kernel/books/access.ts): admins do everything; an accountant posts, reverses
// and closes a month; a viewer reads. Everyone else sees nothing of them, and is told the same thing whether or not
// there are any books.
import type postgres from "postgres";
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";

export type Tx = postgres.TransactionSql;
export type Who = { company: string; person: string; now?: Date };
export type BooksRole = "admin" | "accountant" | "viewer";
export const NO_BOOKS = "You can't see the books.";

// The company's schema, quoted.
export const S = (w: Who) => q(schemaFor(w.company));

// The books' work in one transaction.
export function inBooks<T>(sql: postgres.Sql, w: Who, fn: (tx: Tx, w: Who) => Promise<T>): Promise<T> {
  return sql.begin((tx) => fn(tx, w)) as Promise<T>;
}

export async function booksRoleOf(tx: Tx, w: Who): Promise<BooksRole | null> {
  const [me] = await tx.unsafe<{ admin: boolean; books_role: string | null }[]>(`select admin, books_role from ${S(w)}.people where id = $1`, [w.person]);
  if (!me) return null;
  if (me.admin) return "admin";
  return me.books_role === "accountant" || me.books_role === "viewer" ? me.books_role : null;
}

export async function mustRead(tx: Tx, w: Who): Promise<BooksRole> {
  const role = await booksRoleOf(tx, w);
  if (!role) throw new KernelError(NO_BOOKS);
  return role;
}

export async function mustPost(tx: Tx, w: Who): Promise<BooksRole> {
  const role = await mustRead(tx, w);
  if (role === "viewer") throw new KernelError("You can read the books, but not post to them.");
  return role;
}

export async function mustAdmin(tx: Tx, w: Who): Promise<void> {
  if ((await mustRead(tx, w)) !== "admin") throw new KernelError("Only admins can do that.");
}

// An admin gives someone the books: as an accountant, a viewer, or nothing.
export async function setBooksRole(tx: Tx, w: Who, personId: string, role: "accountant" | "viewer" | null): Promise<{ personId: string }> {
  await mustAdmin(tx, w);
  const [p] = await tx.unsafe<{ name: string; books_role: string | null; admin: boolean }[]>(`select name, books_role, admin from ${S(w)}.people where id = $1 for update`, [personId]);
  if (!p) throw new KernelError("That person doesn't exist.");
  if (p.admin) throw new KernelError(`${p.name} is an admin, so they already have the books.`);
  if (role !== null && role !== "accountant" && role !== "viewer") throw new KernelError("Pick accountant, viewer or none.");
  if ((p.books_role ?? null) === role) return { personId };
  await tx.unsafe(`update ${S(w)}.people set books_role = $2 where id = $1`, [personId, role]);
  await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, event: "person.books_role", details: { person: p.name, from: p.books_role ?? "none", to: role ?? "none" } });
  return { personId };
}
