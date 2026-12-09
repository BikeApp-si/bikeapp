// Dashboards kept (G3): made by admins, each kept to its maker until they share it with everyone. What the AI proposed waits as a
// draft, private to the admin who asked, until they click Save; the kernel checks it again then. Every save, rename
// and delete is an Audit log event; a deleted dashboard is marked, never removed, and comes back with Undo; every
// saved version is kept, so a change can be undone with Go back to this version. Postgres
// keeps the same lines (tables/security.ts dashboardPolicySql).
import type postgres from "postgres";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { KernelError } from "../company.ts";
import { logEvent } from "../events.ts";
import { mustBeAdmin } from "../report/store.ts";
import type { Visible } from "../report/run.ts";
import { checkSpec } from "./check.ts";
import { specSchema, type DashboardSpec } from "./spec.ts";

export type Who = { company: string; person: string; now?: Date };
type Db = postgres.TransactionSql;

export type Dashboard = { id: string; title: string; shared: boolean; maker: string; makerName: string; spec: DashboardSpec; version: number; updatedAt: Date };
export type Draft = { id: string; dashboard: string | null; prompt: string; title: string; spec: DashboardSpec };

const S = (w: Who) => q(schemaFor(w.company));
const at = (w: Who) => w.now ?? new Date();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GONE = "That dashboard doesn't exist.";
const quoted = (t: string) => `“${t}”`;

type Row = { id: string; title: string; shared: boolean; maker: string; maker_name: string; spec: DashboardSpec; version: number; updated_at: Date };
const asDashboard = (r: Row): Dashboard => ({ id: r.id, title: r.title, shared: r.shared, maker: r.maker, makerName: r.maker_name, spec: r.spec, version: r.version, updatedAt: r.updated_at });

// The ones this person may open: shared ones, and their own. Deleted ones are gone from here.
const SEEN = `d.removed_at is null and (d.shared or d.maker = $1)`;
const SELECT = (w: Who) => `select d.id, d.title, d.shared, d.maker, p.name as maker_name, d.spec, d.version, d.updated_at from ${S(w)}.dashboards d join ${S(w)}.people p on p.id = d.maker`;

export async function listDashboards(tx: Db, w: Who): Promise<Dashboard[]> {
  return [...(await tx.unsafe<Row[]>(`${SELECT(w)} where ${SEEN} order by lower(d.title), d.seq`, [w.person]))].map(asDashboard);
}

// One this person may open; anyone else's kept one is refused as not there.
export async function getDashboard(tx: Db, w: Who, id: string): Promise<Dashboard> {
  if (!UUID.test(id)) throw new KernelError(GONE);
  const [r] = await tx.unsafe<Row[]>(`${SELECT(w)} where ${SEEN} and d.id = $2`, [w.person, id]);
  if (!r) throw new KernelError(GONE);
  return asDashboard(r);
}

// What the AI proposed, kept for its admin until Save. dashboard: the one it changes.
export async function saveDraft(tx: Db, w: Who, d: { dashboard: string | null; prompt: string; title: string; spec: DashboardSpec }): Promise<string> {
  await mustBeAdmin(tx, w);
  if (d.dashboard) await getDashboard(tx, w, d.dashboard);
  const [r] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.dashboard_drafts (author, dashboard, prompt, title, spec, created_at) values ($1, $2, $3, $4, $5, $6) returning id`, [
    w.person,
    d.dashboard,
    d.prompt,
    d.title,
    tx.json(d.spec as never),
    at(w).toISOString(),
  ]);
  return r!.id;
}

export async function getDraft(tx: Db, w: Who, id: string): Promise<Draft> {
  await mustBeAdmin(tx, w);
  const none = new KernelError("That preview isn't there any more. Ask again.");
  if (!UUID.test(id)) throw none;
  const [r] = await tx.unsafe<{ id: string; dashboard: string | null; prompt: string; title: string; spec: DashboardSpec }[]>(
    `select id, dashboard, prompt, title, spec from ${S(w)}.dashboard_drafts where id = $1 and author = $2 and saved_at is null`,
    [id, w.person],
  );
  if (!r) throw none;
  return { id: r.id, dashboard: r.dashboard, prompt: r.prompt, title: r.title, spec: r.spec };
}

// Save on the preview: the draft is checked again against the apps the admin can see now, then becomes the dashboard
// (a new one, or the next version of the one it changes). Only its maker may keep it to themselves.
export async function saveDashboard(tx: Db, w: Who, draftId: string, shared: boolean, visible: Visible): Promise<string> {
  const draft = await getDraft(tx, w, draftId);
  const spec = specSchema.parse(draft.spec);
  const problems = checkSpec(spec, visible);
  if (problems.length) throw new KernelError(problems[0]!, problems);
  const now = at(w).toISOString();
  let id: string;
  let version = 1;
  if (draft.dashboard) {
    const was = await getDashboard(tx, w, draft.dashboard);
    if (!shared && was.maker !== w.person) throw new KernelError(`Only ${was.makerName} can keep this dashboard to themselves.`);
    version = was.version + 1;
    await tx.unsafe(`update ${S(w)}.dashboards set title = $2, spec = $3, shared = $4, version = $5, updated_at = $6, updated_by = $7 where id = $1`, [was.id, draft.title, tx.json(spec as never), shared, version, now, w.person]);
    id = was.id;
  } else {
    const [r] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.dashboards (maker, title, shared, spec, created_at, updated_at, updated_by) values ($1, $2, $3, $4, $5, $5, $1) returning id`, [w.person, draft.title, shared, tx.json(spec as never), now]);
    id = r!.id;
  }
  await keepVersion(tx, w, id, version, draft.title, shared, spec, now);
  await tx.unsafe(`update ${S(w)}.dashboard_drafts set saved_at = $2 where id = $1`, [draft.id, now]);
  await logEvent(tx, w.company, { at: at(w), who: w.person, event: "dashboard.saved", details: { dashboard: quoted(draft.title), version, tiles: spec.tiles.length, seenBy: shared ? "everyone" : "its maker only" } });
  return id;
}

export async function renameDashboard(tx: Db, w: Who, id: string, title: string): Promise<void> {
  await mustBeAdmin(tx, w);
  const d = await getDashboard(tx, w, id);
  const name = title.trim();
  if (!name) throw new KernelError("Give the dashboard a name.");
  if (name.length > 60) throw new KernelError("Keep the name to 60 characters.");
  if (name === d.title) return;
  await tx.unsafe(`update ${S(w)}.dashboards set title = $2, updated_at = $3, updated_by = $4 where id = $1`, [d.id, name, at(w).toISOString(), w.person]);
  await logEvent(tx, w.company, { at: at(w), who: w.person, event: "dashboard.renamed", details: { from: d.title, to: name } });
}

const keepVersion = (tx: Db, w: Who, id: string, version: number, title: string, shared: boolean, spec: DashboardSpec, now: string) =>
  tx.unsafe(`insert into ${S(w)}.dashboard_versions (dashboard, version, title, shared, spec, saved_at, saved_by) values ($1, $2, $3, $4, $5, $6, $7)`, [id, version, title, shared, tx.json(spec as never), now, w.person]);

export type Version = { version: number; title: string; tiles: number; savedAt: Date; savedBy: string };

// Every saved version of a dashboard this person may open, newest first.
export async function versionsOf(tx: Db, w: Who, id: string): Promise<Version[]> {
  const d = await getDashboard(tx, w, id);
  const rows = await tx.unsafe<{ version: number; title: string; tiles: number; saved_at: Date; saved_by: string }[]>(
    `select v.version, v.title, jsonb_array_length(v.spec->'tiles') as tiles, v.saved_at, p.name as saved_by from ${S(w)}.dashboard_versions v join ${S(w)}.people p on p.id = v.saved_by where v.dashboard = $1 order by v.version desc`,
    [d.id],
  );
  return rows.map((r) => ({ version: r.version, title: r.title, tiles: r.tiles, savedAt: r.saved_at, savedBy: r.saved_by }));
}

// Go back to an earlier version: its tiles become the next version, checked again against the apps the admin can see
// now. Who sees it stays as it is; nothing in between is lost, since every version is kept.
export async function goBackTo(tx: Db, w: Who, id: string, version: number, visible: Visible): Promise<void> {
  await mustBeAdmin(tx, w);
  const d = await getDashboard(tx, w, id);
  const [old] = await tx.unsafe<{ title: string; spec: DashboardSpec }[]>(`select title, spec from ${S(w)}.dashboard_versions where dashboard = $1 and version = $2`, [d.id, version]);
  if (!old) throw new KernelError("That version doesn't exist.");
  if (version === d.version) return;
  const spec = specSchema.parse(old.spec);
  const problems = checkSpec(spec, visible);
  if (problems.length) throw new KernelError(problems[0]!, problems);
  const now = at(w).toISOString();
  const next = d.version + 1;
  await tx.unsafe(`update ${S(w)}.dashboards set title = $2, spec = $3, version = $4, updated_at = $5, updated_by = $6 where id = $1`, [d.id, old.title, tx.json(spec as never), next, now, w.person]);
  await keepVersion(tx, w, d.id, next, old.title, d.shared, spec, now);
  await logEvent(tx, w.company, { at: at(w), who: w.person, event: "dashboard.went-back", details: { dashboard: quoted(old.title), to: version, version: next } });
}

// Undo a delete: the dashboard is back, as it was, for whoever saw it before.
export async function restoreDashboard(tx: Db, w: Who, id: string): Promise<void> {
  await mustBeAdmin(tx, w);
  if (!UUID.test(id)) throw new KernelError(GONE);
  const [r] = await tx.unsafe<{ id: string; title: string }[]>(`select d.id, d.title from ${S(w)}.dashboards d where d.id = $1 and d.removed_at is not null and (d.shared or d.maker = $2)`, [id, w.person]);
  if (!r) throw new KernelError(GONE);
  await tx.unsafe(`update ${S(w)}.dashboards set removed_at = null, removed_by = null, updated_at = $2, updated_by = $3 where id = $1`, [r.id, at(w).toISOString(), w.person]);
  await logEvent(tx, w.company, { at: at(w), who: w.person, event: "dashboard.restored", details: { dashboard: quoted(r.title) } });
}

// Marked deleted, kept in the record with its tiles; Undo brings it back (restoreDashboard).
export async function deleteDashboard(tx: Db, w: Who, id: string): Promise<void> {
  await mustBeAdmin(tx, w);
  const d = await getDashboard(tx, w, id);
  await tx.unsafe(`update ${S(w)}.dashboards set removed_at = $2, removed_by = $3 where id = $1`, [d.id, at(w).toISOString(), w.person]);
  await logEvent(tx, w.company, { at: at(w), who: w.person, event: "dashboard.deleted", details: { dashboard: quoted(d.title) } });
}

// This person's summary of a dashboard, written from their own numbers; none until they click Refresh summary, or
// once the dashboard has changed since.
export async function summaryOf(tx: Db, w: Who, d: Dashboard): Promise<{ text: string; writtenAt: Date } | null> {
  const [r] = await tx.unsafe<{ text: string; written_at: Date }[]>(`select text, written_at from ${S(w)}.dashboard_summaries where dashboard = $1 and person = $2 and version = $3`, [d.id, w.person, d.version]);
  return r ? { text: r.text, writtenAt: r.written_at } : null;
}

export async function keepSummary(tx: Db, w: Who, d: Dashboard, text: string): Promise<void> {
  await getDashboard(tx, w, d.id);
  await tx.unsafe(
    `insert into ${S(w)}.dashboard_summaries (dashboard, person, version, text, written_at) values ($1, $2, $3, $4, $5)
     on conflict (dashboard, person) do update set version = excluded.version, text = excluded.text, written_at = excluded.written_at`,
    [d.id, w.person, d.version, text, at(w).toISOString()],
  );
}
