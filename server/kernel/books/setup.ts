import { asc } from "drizzle-orm";
import { bookSettings, people } from "@/db/schema";
import { gstinProblem, stateName, tanProblem } from "@/lib/india";
import { record } from "../audit";
import { KernelError, type KernelCtx } from "../context";
import { atomic, type Tx } from "../tx";
import { mustAdmin, mustRead } from "./access";
import { PREFIXES } from "./journals";

// The company's details for its books (0.7, A2): its GSTIN and state, its TAN, and the prefix each kind of document
// numbers from. Everyone who may see the books reads them; only an admin changes them.

export type BookSettings = { gstin: string; state: string; tan: string; prefixes: Record<string, string> };
export type SettingsChange = Partial<Pick<BookSettings, "gstin" | "state" | "tan">> & { prefix?: { kind: string; value: string } };

export async function getBookSettings(tx: Tx, ctx: KernelCtx): Promise<BookSettings> {
  await mustRead(tx, ctx);
  return readSettings(tx);
}

async function readSettings(tx: Tx): Promise<BookSettings> {
  const [s] = await tx.select().from(bookSettings);
  return { gstin: s?.gstin ?? "", state: s?.state ?? "", tan: s?.tan ?? "", prefixes: { ...PREFIXES, ...s?.prefixes } };
}

// One field at a time, as it's left or picked. A GSTIN must be a real one and start with the company's state.
export async function changeBookSettings(tx: Tx, ctx: KernelCtx, change: SettingsChange) {
  return atomic(tx, async (tx) => {
    await mustAdmin(tx, ctx);
    const now = await readSettings(tx);
    const next = { ...now, prefixes: { ...now.prefixes } };
    if (change.gstin !== undefined) {
      const g = change.gstin.trim().toUpperCase();
      if (g) {
        const problem = gstinProblem(g);
        if (problem) throw new KernelError(problem);
        if (now.state && g.slice(0, 2) !== now.state) throw new KernelError(`That GSTIN is for ${stateName(g.slice(0, 2))}, but the company's state is ${stateName(now.state)}.`);
        next.state = g.slice(0, 2);
      }
      next.gstin = g;
    }
    if (change.state !== undefined) {
      if (change.state && !stateName(change.state)) throw new KernelError("Pick a state.");
      if (next.gstin && change.state !== next.gstin.slice(0, 2)) throw new KernelError(`The GSTIN is for ${stateName(next.gstin.slice(0, 2))}; change the GSTIN to change the state.`);
      next.state = change.state;
    }
    if (change.tan !== undefined) {
      const t = change.tan.trim().toUpperCase();
      if (t && tanProblem(t)) throw new KernelError(tanProblem(t)!);
      next.tan = t;
    }
    if (change.prefix) {
      const { kind, value } = change.prefix;
      if (!(kind in PREFIXES)) throw new KernelError("There's no such kind of document.");
      const v = value.trim().toUpperCase();
      // With "/26-27/0001" after it, a number stays within GST's 16 characters.
      if (!/^[A-Z0-9-]{1,6}$/.test(v)) throw new KernelError("A prefix is up to 6 letters, digits or dashes.");
      const taken = Object.entries(next.prefixes).find(([k, p]) => k !== kind && p === v);
      if (taken) throw new KernelError(`${v} is already the prefix for ${taken[0].replace(/_/g, " ")}s; each kind needs its own.`);
      next.prefixes[kind] = v;
    }
    const changes = (["gstin", "state", "tan"] as const).filter((k) => next[k] !== now[k]).map((k) => ({ what: k, from: now[k], to: next[k] }));
    const prefixChanges = Object.keys(PREFIXES)
      .filter((k) => next.prefixes[k] !== now.prefixes[k])
      .map((k) => ({ what: `${k.replace(/_/g, " ")} prefix`, from: now.prefixes[k]!, to: next.prefixes[k]! }));
    if (!changes.length && !prefixChanges.length) return { changed: false };
    const row = { gstin: next.gstin, state: next.state, tan: next.tan, prefixes: next.prefixes, updatedAt: new Date() };
    await tx.insert(bookSettings).values({ workspaceId: ctx.workspaceId, ...row }).onConflictDoUpdate({ target: bookSettings.workspaceId, set: row });
    await record(tx, ctx, { who: ctx.actor.email, event: "books.settings_changed", details: { changes: [...changes, ...prefixChanges] } });
    return { changed: true };
  });
}

// Everyone in the company, with what they may do in the books, for an admin to change.
export async function booksPeople(tx: Tx, ctx: KernelCtx) {
  await mustAdmin(tx, ctx);
  const list = await tx.select({ id: people.id, name: people.name, title: people.title, isAdmin: people.isAdmin, role: people.booksRole }).from(people).orderBy(asc(people.name));
  return list.map((p) => ({ id: p.id, name: p.name, title: p.title, role: p.isAdmin ? ("admin" as const) : ((p.role as "accountant" | "viewer" | null) ?? null) }));
}
