import { eq } from "drizzle-orm";
import { people } from "@/db/schema";
import { record } from "../audit";
import { AccessError, KernelError, type KernelCtx } from "../context";
import { atomic, type Tx } from "../tx";

// Who may use the books (0.7, A1): admins do everything; an accountant posts, reverses and closes a month; a viewer
// reads. Everyone else sees nothing of them, and is told the same thing whether or not there are any books.

export type BooksRole = "admin" | "accountant" | "viewer";
export const NO_BOOKS = "You can't see the books.";

export async function booksRoleOf(tx: Tx, ctx: KernelCtx): Promise<BooksRole | null> {
  const [me] = await tx.select({ isAdmin: people.isAdmin, role: people.booksRole }).from(people).where(eq(people.id, ctx.actor.id));
  if (!me) return null;
  if (me.isAdmin) return "admin";
  return me.role === "accountant" || me.role === "viewer" ? me.role : null;
}

export async function mustRead(tx: Tx, ctx: KernelCtx): Promise<BooksRole> {
  const role = await booksRoleOf(tx, ctx);
  if (!role) throw new AccessError(NO_BOOKS);
  return role;
}

export async function mustPost(tx: Tx, ctx: KernelCtx): Promise<BooksRole> {
  const role = await mustRead(tx, ctx);
  if (role === "viewer") throw new AccessError("You can read the books, but not post to them.");
  return role;
}

export async function mustAdmin(tx: Tx, ctx: KernelCtx) {
  if ((await mustRead(tx, ctx)) !== "admin") throw new AccessError("Only admins can do that.");
}

// An admin gives someone the books: as an accountant, a viewer, or nothing.
export async function setBooksRole(tx: Tx, ctx: KernelCtx, personId: string, role: "accountant" | "viewer" | null) {
  return atomic(tx, async (tx) => {
    await mustAdmin(tx, ctx);
    const [p] = await tx.select({ name: people.name, role: people.booksRole, isAdmin: people.isAdmin }).from(people).where(eq(people.id, personId));
    if (!p) throw new AccessError("That person doesn't exist.");
    if (p.isAdmin) throw new KernelError(`${p.name} is an admin, so they already have the books.`);
    if (role !== null && role !== "accountant" && role !== "viewer") throw new KernelError("Pick accountant, viewer or none.");
    if ((p.role ?? null) === role) return { personId };
    await tx.update(people).set({ booksRole: role }).where(eq(people.id, personId));
    await record(tx, ctx, { who: ctx.actor.email, event: "person.books_role", details: { person: p.name, from: p.role ?? "none", to: role ?? "none" } });
    return { personId };
  });
}
