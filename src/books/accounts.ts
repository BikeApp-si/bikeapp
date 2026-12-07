// The chart of accounts (Bike 1's server/kernel/books/accounts.ts). An account keeps its code and kind once made (the
// database refuses a change); its name and heading may change, and one no longer used is put away, never removed, so
// old entries still read.
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { mustAdmin, mustPost, mustRead, S, type Tx, type Who } from "./access.ts";
import { packForCountry, packOf } from "./packs/index.ts";

export const KINDS = ["asset", "liability", "equity", "income", "expense"] as const;
export type AccountKind = (typeof KINDS)[number];
export type Account = { id: string; code: string; name: string; kind: AccountKind; grp: string; role: string | null; active: boolean };

const at = (w: Who) => w.now ?? new Date();

export async function listAccounts(tx: Tx, w: Who): Promise<Account[]> {
  await mustRead(tx, w);
  return [...(await tx.unsafe<Account[]>(`select id, code, name, kind, grp, role, active from ${S(w)}.book_accounts order by code`))];
}

// The company's books start with its country pack's chart (the pack named, else its country's, else Everywhere), and
// keep that pack and its version. Once: a second start changes nothing.
export async function startBooks(tx: Tx, w: Who, packId?: string): Promise<{ added: number }> {
  await mustAdmin(tx, w);
  const pack = packId ? packOf(packId) : await startingPack(tx, w);
  const chart = pack.chart;
  await tx.unsafe(`lock table ${S(w)}.book_accounts in share row exclusive mode`);
  const [any] = await tx.unsafe(`select 1 from ${S(w)}.book_accounts limit 1`);
  if (any) return { added: 0 };
  for (const a of chart)
    await tx.unsafe(`insert into ${S(w)}.book_accounts (code, name, kind, grp, role) values ($1, $2, $3, $4, $5)`, [a.code, a.name, a.kind, a.grp, a.role ?? null]);
  await tx.unsafe(`insert into ${S(w)}.book_settings (one, pack, pack_version) values (true, $1, $2) on conflict (one) do update set pack = excluded.pack, pack_version = excluded.pack_version`, [pack.id, pack.version]);
  const [c] = await tx.unsafe<{ country: string | null }[]>(`select country from ${S(w)}.company`);
  await logEvent(tx, w.company, { at: at(w), who: w.person, event: "books.started", details: { accounts: chart.length, country: c?.country ?? null, pack: pack.id } });
  return { added: chart.length };
}

// The pack a company's books would start on, from its country.
export async function startingPack(tx: Tx, w: Who) {
  const [c] = await tx.unsafe<{ country: string | null }[]>(`select country from ${S(w)}.company`);
  return packForCountry(c?.country);
}

const clean = (s: unknown) => (typeof s === "string" ? s.trim() : "");

export async function addAccount(tx: Tx, w: Who, input: { code: string; name: string; kind: string; grp: string }): Promise<{ id: string }> {
  await mustPost(tx, w);
  const code = clean(input.code);
  const name = clean(input.name);
  const grp = clean(input.grp);
  if (!/^[A-Za-z0-9.-]{1,12}$/.test(code)) throw new KernelError("A code is up to 12 letters, digits, dots or dashes.");
  if (!name) throw new KernelError("Name is required.");
  if (!grp) throw new KernelError("Heading is required.");
  if (!KINDS.includes(input.kind as AccountKind)) throw new KernelError("Kind is one of asset, liability, equity, income or expense.");
  const [taken] = await tx.unsafe(`select 1 from ${S(w)}.book_accounts where code = $1`, [code]);
  if (taken) throw new KernelError(`There's already an account ${code}.`);
  const [made] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.book_accounts (code, name, kind, grp) values ($1, $2, $3, $4) returning id`, [code, name, input.kind, grp]);
  await logEvent(tx, w.company, { at: at(w), who: w.person, event: "account.added", details: { code, name, kind: input.kind, heading: grp } });
  return { id: made!.id };
}

export async function changeAccount(tx: Tx, w: Who, id: string, change: { name?: string; grp?: string; active?: boolean }): Promise<{ id: string }> {
  await mustPost(tx, w);
  const [a] = await tx.unsafe<Account[]>(`select id, code, name, kind, grp, role, active from ${S(w)}.book_accounts where id = $1 for update`, [id]);
  if (!a) throw new KernelError("That account doesn't exist.");
  const next = { name: change.name === undefined ? a.name : clean(change.name), grp: change.grp === undefined ? a.grp : clean(change.grp), active: change.active ?? a.active };
  if (!next.name) throw new KernelError("Name is required.");
  if (!next.grp) throw new KernelError("Heading is required.");
  // An account the kernel posts to on its own (what customers owe, GST, TDS) stays in use.
  if (!next.active && a.role) throw new KernelError(`${a.name} is where Bike posts ${a.role.replace(/_/g, " ")}, so it stays in use.`);
  const changes = (["name", "grp", "active"] as const).filter((k) => next[k] !== a[k]).map((k) => ({ what: k === "grp" ? "heading" : k, from: a[k], to: next[k] }));
  if (!changes.length) return { id };
  if (next.name !== a.name) {
    const [same] = await tx.unsafe(`select 1 from ${S(w)}.book_accounts where name = $1 and id <> $2`, [next.name, id]);
    if (same) throw new KernelError(`There's already an account called ${next.name}.`);
  }
  await tx.unsafe(`update ${S(w)}.book_accounts set name = $2, grp = $3, active = $4 where id = $1`, [id, next.name, next.grp, next.active]);
  await logEvent(tx, w.company, { at: at(w), who: w.person, event: "account.changed", details: { code: a.code, changes } });
  return { id };
}
