// A practice copy (Bike 1's server/kernel/practice.ts; 0.7, S5 and S5b; G6). Hosted only, as the Bike on a company's
// own server holds one company. An admin copies the company to a new address, "fernwood-practice", named "Fernwood
// Labs (practice)": its people, apps and every version, rows, notes, views, waits, the Ontology, uploads, tutorials and
// the books, so anyone can try a change there first. Every id is new, and each one inside app files, rows and rules
// points at its copy. The record (change sets and the Audit log), chats, reports, agents, AI calls and emails waiting
// to go stay behind. Nothing reaches the real company: the copy's emails are kept as sent and never go out
// (jobs/tick.ts), and its rows link to nothing outside it. One transaction: read as the company, write as the copy.
// A copy lasts 30 days, then the hourly job removes it; its admin can remove it sooner. Removing frees its address and
// stops everything in it; its rows stay in the database, under a schema of its own that nothing reads.
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import type { CapabilityFile } from "../appfile/file.ts";
import { createHandoff } from "../auth/session.ts";
import { checkAddress } from "../lib/address.ts";
import { dayIn, formatDate } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import type { TableSpec } from "../tables/compile.ts";
import { createSql, q } from "../tables/ddl.ts";
import { lockSql, sheetPolicySql } from "../tables/security.ts";
import { building } from "../tenancy.ts";
import { singleMode, workspaceUrl } from "../web/host.ts";
import { kernelSql, KERNEL, KernelError } from "./company.ts";
import { companyAt, ensureDirectory } from "./directory.ts";
import { logEvent } from "./events.ts";
import { companyFormats, mustBeAdmin } from "./settings.ts";
import { getFile, putFile } from "../files/storage.ts";

type Tx = postgres.TransactionSql;
type Row = Record<string, unknown>;
export type Asking = { company: string; person: string; now?: Date };

export const PRACTICE_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
export const removedOn = (made: Date) => new Date(made.getTime() + PRACTICE_DAYS * DAY);

// The company's own tables that come along, besides its sheets' tables. A line goes before what it belongs to: a
// posted journal or document takes no new lines, and the links between them are checked once everything is in.
const COPIED = [
  "people",
  "apps",
  "app_versions",
  "company_rules",
  "ontology_versions",
  "coherence",
  "company_logo",
  "holidays",
  "customize_suggestions",
  "uploads",
  "tutorials",
  "tutorial_seen",
  "saved_views",
  "table_prefs",
  // G3: the saved dashboards and their versions come along; their drafts and summaries stay behind, as chats do.
  "dashboards",
  "dashboard_versions",
  "notes",
  "waits",
  "date_runs",
  "repeat_runs",
  "book_settings",
  "book_accounts",
  "book_periods",
  "book_series",
  "book_parties",
  "book_lines",
  "book_journals",
  "book_document_lines",
  "book_documents",
  "book_payments",
  "book_allocations",
  "book_rule_drafts",
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A column holding an id gets its copy's, or nothing when what it pointed at stays behind. Inside JSON (app files,
// file answers, views), an id is swapped and anything else kept; so is one inside JSON kept as text (a file
// question's answer is stored as its JSON).
function remap(v: unknown, ids: Map<string, string>, top: boolean): unknown {
  if (typeof v === "string" && UUID.test(v)) return ids.get(v.toLowerCase()) ?? (top ? null : v);
  if (typeof v === "string" && /^["[{]/.test(v)) {
    try {
      return JSON.stringify(remap(JSON.parse(v), ids, false));
    } catch {
      return v;
    }
  }
  if (Array.isArray(v)) return v.map((x) => remap(x, ids, false));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, remap(x, ids, false)]));
  return v;
}
const remapRow = (r: Row, ids: Map<string, string>): Row => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, remap(v, ids, true)]));

// Whose rows a statement reads or writes, for the tables' row security: the system's work in this company.
const as = (tx: Tx, company: string) => tx.unsafe(`select set_config('fw.company', $1, true), set_config('fw.person', 'system', true)`, [schemaFor(company)]);

async function readAll(tx: Tx, schema: string, table: string): Promise<Row[]> {
  return (await tx.unsafe<{ r: Row }[]>(`select to_jsonb(t) as r from ${q(schema)}.${q(table)} t`)).map((x) => x.r);
}

// Written as they were, numbers included (an identity column's value kept, so People's order and the Owner stay).
async function insertAll(tx: Tx, schema: string, table: string, rows: Row[]) {
  if (!rows.length) return;
  const cols = await tx.unsafe<{ column_name: string; is_identity: string }[]>(
    `select column_name, is_identity from information_schema.columns where table_schema = $1 and table_name = $2 and is_generated = 'NEVER' order by ordinal_position`,
    [schema, table],
  );
  const names = cols.map((c) => q(c.column_name)).join(", ");
  const overriding = cols.some((c) => c.is_identity === "YES") ? " overriding system value" : "";
  const t = `${q(schema)}.${q(table)}`;
  for (let i = 0; i < rows.length; i += 1000)
    await tx.unsafe(`insert into ${t} (${names})${overriding} select ${names} from jsonb_populate_recordset(null::${t}, $1::jsonb)`, [tx.json(rows.slice(i, i + 1000) as never)]);
}

// Each counter goes on from the highest number copied.
async function countersOn(tx: Tx, schema: string) {
  const cols = await tx.unsafe<{ table_name: string; column_name: string }[]>(
    `select table_name, column_name from information_schema.columns where table_schema = $1 and (is_identity = 'YES' or column_default like 'nextval(%')`,
    [schema],
  );
  for (const c of cols) {
    const t = `${q(schema)}.${q(c.table_name)}`;
    await tx.unsafe(`select setval(pg_get_serial_sequence($1, $2), coalesce((select max(${q(c.column_name)}) from ${t}), 0) + 1, false)`, [t, c.column_name]);
  }
}

// The copy's links between tables, checked once every row is in (each made deferrable while it's written, then put back).
async function foreignKeys(tx: Tx, schema: string) {
  return tx.unsafe<{ tbl: string; name: string }[]>(`select conrelid::regclass::text as tbl, conname as name from pg_constraint where contype = 'f' and connamespace = to_regnamespace($1)`, [q(schema)]);
}

async function freeAddress(tx: Tx, company: string): Promise<string> {
  for (let n = 1; n <= 20; n++) {
    const tail = n === 1 ? "-practice" : `-practice-${n}`;
    const address = `${company.slice(0, 30 - tail.length).replace(/-+$/, "")}${tail}`;
    if (!checkAddress(address).ok) continue;
    const [taken] = await tx.unsafe<{ taken: boolean }[]>(`select exists (select 1 from bike.companies where address = $1) or to_regnamespace($2) is not null as taken`, [address, q(schemaFor(address))]);
    if (!taken?.taken) return address;
  }
  throw new KernelError("There's no free address for another practice copy.");
}

export type Made = { address: string; name: string; people: number; apps: number; rows: number; url: string };

export async function makePracticeCopy(app: postgres.Sql, w: Asking): Promise<Made> {
  if (singleMode()) throw new KernelError("A practice copy is made on bikeapp.si only.");
  const sql = building(app);
  await ensureDirectory(sql);
  const at = w.now ?? new Date();
  const from = schemaFor(w.company);
  const made = await sql.begin(async (tx) => {
    await as(tx, w.company);
    await mustBeAdmin(tx, q(from), w.person);
    const [co] = await tx.unsafe<{ r: Row }[]>(`select to_jsonb(c) as r from ${q(from)}.company c`);
    if (!co) throw new KernelError("No workspace.");
    if (co.r.practice_of) throw new KernelError("This is a practice copy already. Make one from the company itself.");

    // A company with no apps yet has no sheets' tables.
    const [hasSheets] = await tx.unsafe<{ ok: boolean }[]>(`select to_regclass($1) is not null as ok`, [`${q(from)}.__tables`]);
    const specs = hasSheets?.ok ? (await tx.unsafe<{ spec: TableSpec }[]>(`select spec from ${q(from)}.__tables order by name`)).map((x) => x.spec) : [];
    const tables = [...COPIED, ...specs.map((s) => s.name)];
    const read = new Map<string, Row[]>();
    for (const t of tables) read.set(t, await readAll(tx, from, t));
    const ids = new Map<string, string>();
    for (const rows of read.values()) for (const r of rows) for (const k of ["id", "__id"]) if (typeof r[k] === "string" && UUID.test(r[k])) ids.set(r[k].toLowerCase(), randomUUID());

    const address = await freeAddress(tx, w.company);
    await tx.unsafe(`insert into bike.companies (address, created_at, practice_of) values ($1, $2, $3)`, [address, at.toISOString(), w.company]);
    const to = schemaFor(address);
    const name = `${String(co.r.name ?? w.company)} (practice)`;
    await as(tx, address);
    for (const st of kernelSql(to)) await tx.unsafe(st);
    for (const st of createSql(to, specs)) await tx.unsafe(st);
    await tx.unsafe(`create table if not exists ${q(to)}.__tables (name text primary key, spec jsonb not null)`);
    for (const s of specs) await tx.unsafe(`insert into ${q(to)}.__tables (name, spec) values ($1, $2)`, [s.name, tx.json(s as never)]);
    await tx.unsafe(`alter table ${q(to)}.company add column if not exists kernel text`);

    const fks = await foreignKeys(tx, to);
    for (const f of fks) await tx.unsafe(`alter table ${f.tbl} alter constraint ${q(f.name)} deferrable initially deferred`);
    await tx.unsafe(`set constraints all deferred`);
    await insertAll(tx, to, "company", [
      { ...co.r, address, name, short_name: `${String(co.r.short_name ?? co.r.name ?? w.company)} (practice)`, practice_of: w.company, practice_at: at.toISOString(), kernel: KERNEL },
    ]);
    // Each upload's bytes, under the copy's own address.
    const uploads = read.get("uploads")!.map((u) => ({ ...remapRow(u, ids), key: `companies/${address}/uploads/${ids.get(String(u.id).toLowerCase())}` }));
    for (const [i, u] of read.get("uploads")!.entries()) {
      const file = await getFile(String(u.key));
      if (file) await putFile(String(uploads[i]!.key), file.body, file.mime);
    }
    for (const t of tables) await insertAll(tx, to, t, t === "uploads" ? uploads : read.get(t)!.map((r) => remapRow(r, ids)));
    await countersOn(tx, to);
    await tx.unsafe(`set constraints all immediate`);
    for (const f of fks) await tx.unsafe(`alter table ${f.tbl} alter constraint ${q(f.name)} not deferrable`);

    // Row security on every table, and each live app's sheets by its roles, as the copy's apps now name them.
    const apps = await tx.unsafe<{ id: string; key: string; file: CapabilityFile }[]>(
      `select a.id, a.key, v.file from ${q(to)}.apps a join ${q(to)}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`,
    );
    await tx.unsafe([lockSql(to), ...sheetPolicySql(to, apps)].join(";\n")).simple();

    const live = new Set(apps.map((a) => a.key));
    const counts = {
      people: read.get("people")!.length,
      apps: apps.length,
      rows: specs.filter((s) => live.has(s.app) && s.kind !== "lines").reduce((n, s) => n + read.get(s.name)!.length, 0),
    };
    const admin = ids.get(w.person.toLowerCase())!;
    await logEvent(tx, address, { at, who: admin, event: "practice.made", details: { from: String(co.r.name ?? w.company), address: w.company, ...counts } });
    const handoff = await createHandoff(tx, address, admin, at);
    await as(tx, w.company);
    await logEvent(tx, w.company, { at, who: w.person, event: "practice.copied", details: { name, address, ...counts } });
    return { address, name, ...counts, handoff };
  });
  const { handoff, ...rest } = made;
  return { ...rest, url: workspaceUrl(made.address, `/handoff?t=${encodeURIComponent(handoff)}`) };
}

type Practice = { of: string | null; at: Date | null };
async function practiceOf(tx: Tx | postgres.Sql, company: string): Promise<Practice> {
  const [c] = await tx.unsafe<{ of: string | null; at: Date | null }[]>(`select practice_of as of, practice_at as at from ${q(schemaFor(company))}.company`);
  return { of: c?.of ?? null, at: c?.at ? new Date(c.at) : null };
}

// Removing: an entry on each side, then the address is free (out of the directory, its schema renamed so nothing
// finds it, the hourly job included).
async function remove(tx: Tx, copy: string, by: string | null, why: "asked" | "expired", at: Date): Promise<{ companyUrl: string | null }> {
  const S = q(schemaFor(copy));
  const p = await practiceOf(tx, copy);
  if (!p.of) throw new KernelError("Only a practice copy can be removed.");
  const [c] = await tx.unsafe<{ name: string | null }[]>(`select name from ${S}.company`);
  await logEvent(tx, copy, { at, who: by, event: "practice.removed", details: { address: copy, why } });
  const company = (await tx.unsafe<{ ok: boolean }[]>(`select to_regnamespace($1) is not null as ok`, [q(schemaFor(p.of))]))[0]?.ok ? p.of : null;
  if (company) {
    await as(tx, company);
    // The same person in the company, by their email; the hourly job is nobody.
    const [email] = by ? await tx.unsafe<{ email: string }[]>(`select email from ${S}.people where id = $1`, [by]) : [];
    const [them] = email ? await tx.unsafe<{ id: string }[]>(`select id from ${q(schemaFor(company))}.people where lower(email) = lower($1)`, [email.email]) : [];
    await logEvent(tx, company, { at, who: them?.id ?? null, event: "practice.removed", details: { name: c?.name ?? copy, address: copy, why } });
    await as(tx, copy);
  }
  await tx.unsafe(`alter schema ${S} rename to ${q(`removed_${schemaFor(copy).slice(3)}_${at.getTime().toString(36)}`)}`);
  await tx.unsafe(`delete from bike.companies where address = $1`, [copy]);
  return { companyUrl: company ? workspaceUrl(company, "/home") : null };
}

// Its admin's Remove it now, in the copy.
export async function removePractice(app: postgres.Sql, w: Asking) {
  return building(app).begin(async (tx) => {
    await as(tx, w.company);
    await mustBeAdmin(tx, q(schemaFor(w.company)), w.person);
    return remove(tx, w.company, w.person, "asked", w.now ?? new Date());
  });
}

// The hourly job, in each company: a copy made 30 days ago or more goes.
export async function removeExpiredPractice(app: postgres.Sql, company: string, now: Date): Promise<boolean> {
  return building(app).begin(async (tx) => {
    await as(tx, company);
    const p = await practiceOf(tx, company);
    if (!p.of || !p.at || removedOn(p.at) > now) return false;
    await remove(tx, company, null, "expired", now);
    return true;
  });
}

// In a copy's Settings: the company it came from, when it was made, and when it goes.
export async function practiceInfo(app: postgres.Sql, w: Asking) {
  const sql = building(app);
  await mustBeAdmin(sql, q(schemaFor(w.company)), w.person);
  const p = await practiceOf(sql, w.company);
  if (!p.of || !p.at) return null;
  const company = await companyAt(sql, p.of);
  return { company: company?.name ?? "", companyUrl: company ? workspaceUrl(p.of, "/home") : null, madeAt: p.at, removedOn: removedOn(p.at) };
}

// In the company's Settings: its copies still there, each with its address.
export async function practiceCopies(app: postgres.Sql, w: Asking) {
  const sql = building(app);
  await ensureDirectory(sql);
  await mustBeAdmin(sql, q(schemaFor(w.company)), w.person);
  const rows = await sql.unsafe<{ address: string; created_at: Date }[]>(`select address, created_at from bike.companies where practice_of = $1 order by created_at, address`, [w.company]);
  const out: { address: string; name: string; url: string; removedOn: Date }[] = [];
  for (const r of rows) out.push({ address: r.address, name: (await companyAt(sql, r.address))?.name ?? r.address, url: workspaceUrl(r.address, "/home"), removedOn: removedOn(new Date(r.created_at)) });
  return out;
}

// Settings › Practice, on bikeapp.si: in the company, its copies and Make a practice copy; in a copy, where it came
// from, the day it goes, and Remove it now. Null on a company's own server.
export type PracticeSettings =
  | { kind: "company"; copies: { name: string; url: string; until: string }[] }
  | { kind: "copy"; company: string; companyUrl: string | null; until: string }
  | null;

export async function practiceSettings(app: postgres.Sql, w: Asking & { timeZone: string }): Promise<PracticeSettings> {
  if (singleMode()) return null;
  const f = await companyFormats(building(app), w.company);
  const day = (d: Date) => formatDate(dayIn(d, w.timeZone), f);
  const info = await practiceInfo(app, w);
  if (info) return { kind: "copy", company: info.company, companyUrl: info.companyUrl, until: day(info.removedOn) };
  return { kind: "company", copies: (await practiceCopies(app, w)).map((c) => ({ name: c.name, url: c.url, until: day(c.removedOn) })) };
}

// A practice copy's emails are kept as sent and never go out (the outbox, jobs/tick.ts).
export async function isPractice(sql: postgres.Sql | Tx, company: string): Promise<boolean> {
  return !!(await practiceOf(sql, company)).of;
}
