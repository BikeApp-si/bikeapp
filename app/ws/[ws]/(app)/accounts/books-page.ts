import { notFound } from "next/navigation";
import { asPage } from "@/server/auth/kernel-call";
import type { KernelCtx } from "@/server/kernel/context";
import type { Tx } from "@/server/kernel/tx";
import { booksRoleOf, type BooksRole } from "@/server/kernel/books/access";
import { listAccounts } from "@/server/kernel/books/accounts";
import { workspaceFormats } from "@/server/kernel/context";
import { dayIn } from "@/lib/format";
import { workspaces } from "@/db/schema";

// A page of the Accounts area: only for admins and the books' people (anyone else gets "not found", as if there were
// no such page). The kernel checks again in every read.
export async function booksPage<T>(wsParam: string, fn: (tx: Tx, ctx: KernelCtx, b: { role: BooksRole; started: boolean; today: string; yearStart: number }) => Promise<T>) {
  const out = await asPage(wsParam, async (tx, ctx) => {
    const role = await booksRoleOf(tx, ctx);
    if (!role) return null;
    const started = (await listAccounts(tx, ctx)).length > 0;
    const [ws] = await tx.select({ timeZone: workspaces.timeZone }).from(workspaces);
    const formats = await workspaceFormats(tx);
    return { value: await fn(tx, ctx, { role, started, today: dayIn(new Date(), ws?.timeZone ?? "UTC"), yearStart: formats.yearStart }), role, started };
  });
  if (!out) notFound();
  return out;
}
