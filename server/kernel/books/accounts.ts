import { and, asc, eq, ne } from "drizzle-orm";
import { bookAccounts, workspaces } from "@/db/schema";
import { record } from "../audit";
import { KernelError, type KernelCtx } from "../context";
import { atomic, type Tx } from "../tx";
import { mustAdmin, mustPost, mustRead } from "./access";
import { INDIA_CHART } from "./chart-india";

// The chart of accounts (0.7, A1). An account keeps its code and kind once made (the database refuses a change);
// its name and heading may change, and one no longer used is put away, never removed, so old entries still read.

export const KINDS = ["asset", "liability", "equity", "income", "expense"] as const;
export type AccountKind = (typeof KINDS)[number];
export type Account = { id: string; code: string; name: string; kind: AccountKind; grp: string; taxRole: string | null; active: boolean };

export async function listAccounts(tx: Tx, ctx: KernelCtx): Promise<Account[]> {
  await mustRead(tx, ctx);
  const list = await tx.select().from(bookAccounts).orderBy(asc(bookAccounts.code));
  return list.map((a) => ({ id: a.id, code: a.code, name: a.name, kind: a.kind as AccountKind, grp: a.grp, taxRole: a.taxRole, active: a.active }));
}

// The company's books start with a chart for its country (India; others start with the same headings until their own
// is written). Once: a second start changes nothing.
export async function startBooks(tx: Tx, ctx: KernelCtx) {
  return atomic(tx, async (tx) => {
    await mustAdmin(tx, ctx);
    const [any] = await tx.select({ id: bookAccounts.id }).from(bookAccounts).limit(1);
    if (any) return { added: 0 };
    const [ws] = await tx.select({ country: workspaces.country }).from(workspaces).where(eq(workspaces.id, ctx.workspaceId));
    await tx.insert(bookAccounts).values(INDIA_CHART.map((a) => ({ workspaceId: ctx.workspaceId, code: a.code, name: a.name, kind: a.kind, grp: a.grp, taxRole: a.role ?? null })));
    await record(tx, ctx, { who: ctx.actor.email, event: "books.started", details: { accounts: INDIA_CHART.length, chart: "India (Schedule III)", country: ws?.country ?? null } });
    return { added: INDIA_CHART.length };
  });
}

const clean = (s: unknown) => (typeof s === "string" ? s.trim() : "");

export async function addAccount(tx: Tx, ctx: KernelCtx, input: { code: string; name: string; kind: string; grp: string }) {
  return atomic(tx, async (tx) => {
    await mustPost(tx, ctx);
    const code = clean(input.code);
    const name = clean(input.name);
    const grp = clean(input.grp);
    if (!/^[A-Za-z0-9.-]{1,12}$/.test(code)) throw new KernelError("A code is up to 12 letters, digits, dots or dashes.");
    if (!name) throw new KernelError("Name is required.");
    if (!grp) throw new KernelError("Heading is required.");
    if (!KINDS.includes(input.kind as AccountKind)) throw new KernelError("Kind is one of asset, liability, equity, income or expense.");
    const [taken] = await tx.select({ id: bookAccounts.id }).from(bookAccounts).where(eq(bookAccounts.code, code));
    if (taken) throw new KernelError(`There's already an account ${code}.`);
    const [made] = await tx.insert(bookAccounts).values({ workspaceId: ctx.workspaceId, code, name, kind: input.kind, grp }).returning({ id: bookAccounts.id });
    await record(tx, ctx, { who: ctx.actor.email, event: "account.added", details: { code, name, kind: input.kind, heading: grp } });
    return { id: made!.id };
  });
}

export async function changeAccount(tx: Tx, ctx: KernelCtx, id: string, change: { name?: string; grp?: string; active?: boolean }) {
  return atomic(tx, async (tx) => {
    await mustPost(tx, ctx);
    const [a] = await tx.select().from(bookAccounts).where(eq(bookAccounts.id, id)).for("update");
    if (!a) throw new KernelError("That account doesn't exist.");
    const next = { name: change.name === undefined ? a.name : clean(change.name), grp: change.grp === undefined ? a.grp : clean(change.grp), active: change.active ?? a.active };
    if (!next.name) throw new KernelError("Name is required.");
    if (!next.grp) throw new KernelError("Heading is required.");
    // An account the kernel posts to on its own (what customers owe, GST, TDS) stays in use.
    if (!next.active && a.taxRole) throw new KernelError(`${a.name} is where Bike posts ${a.taxRole.replace(/_/g, " ")}, so it stays in use.`);
    const changes = (["name", "grp", "active"] as const).filter((k) => next[k] !== a[k]).map((k) => ({ what: k === "grp" ? "heading" : k, from: a[k], to: next[k] }));
    if (!changes.length) return { id };
    if (next.name !== a.name) {
      const [same] = await tx.select({ id: bookAccounts.id }).from(bookAccounts).where(and(eq(bookAccounts.name, next.name), ne(bookAccounts.id, id)));
      if (same) throw new KernelError(`There's already an account called ${next.name}.`);
    }
    await tx.update(bookAccounts).set(next).where(eq(bookAccounts.id, id));
    await record(tx, ctx, { who: ctx.actor.email, event: "account.changed", details: { code: a.code, changes } });
    return { id };
  });
}
