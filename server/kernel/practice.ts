import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { workspaces } from "@/db/schema";
import { edition } from "@/edition";
import { checkAddress } from "@/lib/address";
import { formatDate, formatsOf } from "@/lib/format";
import { createHandoff } from "@/server/auth/session";
import { getFile, putFile } from "@/server/files/storage";
import { record } from "./audit";
import { mustBeAdmin } from "./admin";
import { currentTime } from "./clock";
import { KernelError, todayIn, type KernelCtx } from "./context";
import { forgetSetup } from "./setup-cache";
import type { Tx } from "./tx";

// A practice copy (0.7, S5; hosted only, as the open Bike holds one company). An admin copies the company to a
// new address, "fernwood-practice", named "Fernwood Labs (practice)": its people, apps and every version, rows,
// notes, views, waits, the Ontology, uploads and the books, so anyone can try a change there first. Every id is
// new, and each one inside app files, rows and rules points at its copy. Chats, the Audit log, AI calls and
// emails waiting to go stay behind. Nothing reaches the real company: the copy's emails are never sent
// (server/jobs/tick.ts), and its rows link to nothing outside it. One transaction: read as the company, then
// write as the copy.

type Row = Record<string, unknown>;

// In the order they're written, so every row's references exist before it does. omit: numbered by the
// database again, in the same order. hold: written as these values first, put back at the end (a row pointing at
// another of its table, or a posted journal or document, which takes no lines once posted).
type Table = { name: string; order?: string; omit?: string[]; hold?: Row[] };
const TABLES: Table[] = [
  { name: "people", order: "seq", omit: ["seq"], hold: [{ manager_id: null }] },
  { name: "workspace_holidays" },
  { name: "uploads" },
  { name: "capabilities", order: "position", omit: ["position"] },
  { name: "capability_versions" },
  { name: "company_rules" },
  { name: "ontologies" },
  { name: "ontology_versions" },
  { name: "coherence_checks" },
  { name: "rows", order: "seq", omit: ["seq"], hold: [{ parent_row_id: null }] },
  { name: "row_notes" },
  { name: "views" },
  { name: "table_prefs" },
  { name: "waits" },
  { name: "rule_runs" },
  { name: "repeat_runs" },
  { name: "tutorials" },
  { name: "customize_suggestions" },
  { name: "book_settings" },
  { name: "book_accounts" },
  { name: "book_periods" },
  { name: "book_series" },
  { name: "book_parties" },
  { name: "book_journals", hold: [{ status: "draft", number: null, reverses: null }, { reversed_by: null }] },
  { name: "book_lines" },
  { name: "book_documents", hold: [{ status: "draft", against_id: null }] },
  { name: "book_document_lines" },
  { name: "book_payments" },
  { name: "book_allocations" },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A column holding an id gets its copy's, or nothing when what it pointed at stays behind (a chat, a change set).
// Inside JSON (app files, rows, rules, views), an id is swapped and anything else kept.
function remap(v: unknown, ids: Map<string, string>, top: boolean): unknown {
  if (typeof v === "string") return UUID.test(v) ? (ids.get(v.toLowerCase()) ?? (top ? null : v)) : v;
  if (Array.isArray(v)) return v.map((x) => remap(x, ids, false));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x, ids, false)]));
  return v;
}

async function readAll(tx: Tx, t: Table): Promise<Row[]> {
  const rows = await tx.execute<{ r: Row }>(sql.raw(`select to_jsonb(t) as r from ${t.name} t${t.order ? ` order by ${t.order}` : ""}`));
  return [...rows].map((x) => x.r);
}

async function insertAll(tx: Tx, table: string, rows: Row[], omit: string[] = []) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]!).filter((c) => !omit.includes(c)).map((c) => `"${c}"`).join(", ");
  for (let i = 0; i < rows.length; i += 1000) {
    const part = JSON.stringify(rows.slice(i, i + 1000));
    await tx.execute(
      sql`insert into ${sql.raw(table)} (${sql.raw(cols)}) select ${sql.raw(cols.split(", ").map((c) => `r.${c}`).join(", "))} from jsonb_array_elements(${part}::jsonb) with ordinality as e(j, n) cross join lateral jsonb_populate_record(null::${sql.raw(table)}, e.j) as r order by e.n`,
    );
  }
}

async function putBack(tx: Tx, table: string, rows: Row[], cols: string[]) {
  if (!rows.length) return;
  const set = cols.map((c) => `"${c}" = x."${c}"`).join(", ");
  const part = JSON.stringify(rows.map((r) => Object.fromEntries([["id", r.id], ...cols.map((c) => [c, r[c]])])));
  await tx.execute(sql`update ${sql.raw(table)} set ${sql.raw(set)} from jsonb_populate_recordset(null::${sql.raw(table)}, ${part}::jsonb) as x where ${sql.raw(table)}.id = x.id`);
}

const asWorkspace = async (tx: Tx, workspaceId: string) => {
  await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
  forgetSetup();
};

async function freeAddress(tx: Tx, sub: string): Promise<string> {
  for (let n = 1; n <= 20; n++) {
    const tail = n === 1 ? "-practice" : `-practice-${n}`;
    const address = `${sub.slice(0, 30 - tail.length).replace(/-+$/, "")}${tail}`;
    if (!checkAddress(address).ok) continue;
    const [taken] = await tx.execute<{ taken: boolean }>(sql`select subdomain_taken(${address}) as taken`);
    if (!taken?.taken) return address;
  }
  throw new KernelError("There's no free address for another practice copy.");
}

export async function makePracticeCopy(tx: Tx, ctx: KernelCtx) {
  if (edition.oneCompany()) throw new KernelError("A practice copy is made on bikeapp.si only.");
  await mustBeAdmin(tx, ctx);
  const source = ctx.workspaceId;
  const [w] = [...(await tx.execute<{ r: Row }>(sql`select to_jsonb(w) as r from workspaces w where id = ${source}`))].map((x) => x.r);
  if (!w) throw new KernelError("No workspace.");
  if (w.practice_of) throw new KernelError("This is a practice copy already. Make one from the company itself.");

  const read = new Map<string, Row[]>();
  for (const t of TABLES) read.set(t.name, await readAll(tx, t));
  const target = randomUUID();
  const ids = new Map<string, string>([[source, target]]);
  for (const rows of read.values()) for (const r of rows) if (typeof r.id === "string") ids.set(r.id, randomUUID());

  // Each upload's bytes, under the copy's own folder.
  const keys = new Map<string, string>();
  for (const u of read.get("uploads")!) {
    const key = String(u.key);
    const next = key.replace(`workspaces/${source}/`, `workspaces/${target}/`).replace(String(u.id), ids.get(String(u.id))!);
    const file = await getFile(key);
    if (file) await putFile(next, file.body, file.mime);
    keys.set(key, next);
  }

  const address = await freeAddress(tx, String(w.subdomain));
  const at = currentTime();
  const name = `${String(w.name)} (practice)`;
  const by = { who: ctx.actor.email };

  await asWorkspace(tx, target);
  const copy = remap(w, ids, true) as Row;
  await insertAll(tx, "workspaces", [
    { ...copy, id: target, subdomain: address, name, short_name: `${String(w.short_name)} (practice)`, owner_id: null, logo_key: null, created_at: at, practice_of: source, practice_at: at },
  ]);
  const later: { table: string; rows: Row[]; cols: string[] }[] = [];
  for (const t of TABLES) {
    const rows = read.get(t.name)!.map((r) => {
      const out = remap(r, ids, true) as Row;
      out.workspace_id = target;
      if (t.name === "uploads") out.key = keys.get(String(r.key));
      return out;
    });
    const held = rows.map((r) => ({ ...r, ...Object.assign({}, ...(t.hold ?? [])) }));
    await insertAll(tx, t.name, held, t.omit);
    for (const h of t.hold ?? []) {
      const cols = Object.keys(h);
      later.push({ table: t.name, cols, rows: rows.filter((r) => cols.some((c) => r[c] !== h[c])) });
    }
  }
  for (const l of later) await putBack(tx, l.table, l.rows, l.cols);
  await tx.execute(
    sql`update workspaces set owner_id = ${(ids.get(String(w.owner_id)) ?? null) as string | null}, logo_key = ${(w.logo_key ? (keys.get(String(w.logo_key)) ?? null) : null) as string | null} where id = ${target}`,
  );
  const counts = { people: read.get("people")!.length, apps: read.get("capabilities")!.filter((c) => !c.deleted_at).length, rows: read.get("rows")!.filter((r) => !r.deleted_at).length };
  await record(tx, { workspaceId: target }, { ...by, event: "practice.made", details: { from: String(w.name), address: String(w.subdomain), ...counts }, at });
  const handoff = await createHandoff(tx, { workspaceId: target, personId: ids.get(ctx.actor.id)! }, at);

  await asWorkspace(tx, source);
  await record(tx, ctx, { ...by, event: "practice.copied", details: { name, address, ...counts }, at });
  return { workspaceId: target, subdomain: address, name, ...counts, url: edition.workspaceUrl(address, `/handoff?t=${encodeURIComponent(handoff)}`) };
}

// S5b: a copy lasts 30 days, then it's removed by the hourly job; its admin can remove it sooner. Removing frees its
// address and takes it off the worker's list (0055_practice_removed.sql): no one reaches it again and nothing runs in
// it. Its rows stay in the database, as every row does (0023_locks.sql), and the company's Audit log says so.
export const PRACTICE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
export const removedOn = (made: Date) => new Date(made.getTime() + PRACTICE_DAYS * DAY);

async function companyOf(tx: Tx, source: string, copy: string) {
  await asWorkspace(tx, source);
  const [w] = await tx.select({ name: workspaces.name, subdomain: workspaces.subdomain }).from(workspaces);
  await asWorkspace(tx, copy);
  return w ?? null;
}

// In a copy's Settings: the company it came from, when it was made, and when it goes.
export async function practiceInfo(tx: Tx, ctx: KernelCtx) {
  await mustBeAdmin(tx, ctx);
  const [w] = await tx.select({ of: workspaces.practiceOf, at: workspaces.practiceAt }).from(workspaces);
  if (!w?.of || !w.at) return null;
  const company = await companyOf(tx, w.of, ctx.workspaceId);
  return { company: company?.name ?? "", companyUrl: company ? edition.workspaceUrl(company.subdomain, "/home") : null, madeAt: w.at, removedOn: removedOn(w.at) };
}

// In the company's Settings: its copies still there, each with its address.
export async function practiceCopies(tx: Tx, ctx: KernelCtx) {
  await mustBeAdmin(tx, ctx);
  const rows = await tx.execute<{ subdomain: string; name: string; practice_at: string }>(sql`select * from practice_copies()`);
  return [...rows].map((r) => ({ subdomain: r.subdomain, name: r.name, url: edition.workspaceUrl(r.subdomain, "/home"), removedOn: removedOn(new Date(r.practice_at)) }));
}

async function remove(tx: Tx, copy: string, who: string, why: "asked" | "expired", at: Date) {
  const [w] = await tx.select().from(workspaces);
  if (!w?.practiceOf) throw new KernelError("Only a practice copy can be removed.");
  await tx.update(workspaces).set({ removedAt: at, subdomain: `removed-${copy}` }).where(eq(workspaces.id, copy));
  await record(tx, { workspaceId: copy }, { who, event: "practice.removed", details: { address: w.subdomain, why }, at });
  await asWorkspace(tx, w.practiceOf);
  await record(tx, { workspaceId: w.practiceOf }, { who, event: "practice.removed", details: { name: w.name, address: w.subdomain, why }, at });
  const [company] = await tx.select({ subdomain: workspaces.subdomain }).from(workspaces);
  await asWorkspace(tx, copy);
  return { companyUrl: company ? edition.workspaceUrl(company.subdomain, "/home") : null };
}

// Its admin's Remove it now, in the copy.
export async function removePractice(tx: Tx, ctx: KernelCtx) {
  await mustBeAdmin(tx, ctx);
  return remove(tx, ctx.workspaceId, ctx.actor.email, "asked", ctx.now ?? currentTime());
}

// The hourly job, in each workspace: a copy made 30 days ago or more goes.
export async function removeExpiredPractice(tx: Tx, workspaceId: string, now: Date) {
  const [w] = await tx.select({ of: workspaces.practiceOf, at: workspaces.practiceAt }).from(workspaces);
  if (!w?.of || !w.at || removedOn(w.at) > now) return false;
  await remove(tx, workspaceId, "system", "expired", now);
  return true;
}

// Settings › Practice, on bikeapp.si: in the company, its copies and Make a practice copy; in a copy, where it came
// from, the day it goes, and Remove it now.
export type PracticeSettings =
  | { kind: "company"; copies: { name: string; url: string; until: string }[] }
  | { kind: "copy"; company: string; companyUrl: string | null; until: string }
  | null;

export async function practiceSettings(tx: Tx, ctx: KernelCtx): Promise<PracticeSettings> {
  if (edition.oneCompany()) return null;
  const [w] = await tx.select().from(workspaces);
  if (!w) return null;
  const day = (d: Date) => formatDate(todayIn(w.timeZone, d), formatsOf(w));
  const info = await practiceInfo(tx, ctx);
  if (info) return { kind: "copy", company: info.company, companyUrl: info.companyUrl, until: day(info.removedOn) };
  return { kind: "company", copies: (await practiceCopies(tx, ctx)).map((c) => ({ name: c.name, url: c.url, until: day(c.removedOn) })) };
}
