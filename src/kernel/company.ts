// A company in Freewheel: its own Postgres schema with its people, its apps and their versions, and the change sets
// every write leaves behind. The change sets are the record: the Audit log, undo and (later) events are read from
// them. They are only added to.
import type { CompanyRule } from "../appfile/company.ts";
import { removalProblem } from "./rule-deps.ts";
import { findLoop } from "./rule-graph.ts";
import { checkRule, companyRuleSet, ruleSetOf } from "./rule-set.ts";
import { createHash } from "node:crypto";
import type postgres from "postgres";
import type { CapabilityFile } from "../appfile/file.ts";
import { validateFile } from "../appfile/validate.ts";
import { applyAppsIn, schemaFor } from "../tables/apply.ts";
import type { App } from "../tables/compile.ts";
import { companySql, q } from "../tables/ddl.ts";
import { booksSql } from "../books/schema.ts";
import { chatPolicySql, dashboardPolicySql, guardSql, lockSql } from "../tables/security.ts";
import { building } from "../tenancy.ts";
import { oauthSql } from "../mcp/oauth-sql.ts";

export type Person = { id: string; name: string; email: string; manager?: string | null; admin?: boolean };

export class KernelError extends Error {
  constructor(message: string, readonly errors: string[] = [message]) {
    super(message);
  }
}

export function kernelSql(schema: string): string[] {
  const s = q(schema);
  return [
    ...companySql(schema),
    `alter table ${s}.people add column if not exists manager uuid references ${s}.people (id), add column if not exists admin boolean not null default false, add column if not exists seq bigint generated always as identity`,
    `create table if not exists ${s}.apps (id text primary key, key text not null unique, version integer not null, position serial)`,
    `create table if not exists ${s}.app_versions (app text not null references ${s}.apps (id), version integer not null, file jsonb not null, created_at timestamptz not null default now(), created_by uuid, primary key (app, version))`,
    // who: the person (an agent acts for one); agent: the agent's name when it came through one; way: how it came in.
    `create table if not exists ${s}.change_sets (id uuid primary key, seq bigint generated always as identity, at timestamptz not null, who uuid references ${s}.people (id), agent text, way text not null, undoes uuid references ${s}.change_sets (id))`,
    `create table if not exists ${s}.changes (change_set uuid not null references ${s}.change_sets (id), n integer not null, app text not null, sheet text not null, row_id uuid not null, parent uuid, op text not null, before jsonb, after jsonb, primary key (change_set, n))`,
    `create index if not exists changes_row on ${s}.changes (row_id)`,
    // F10: which changes a rule made, for a row's History.
    `alter table ${s}.changes add column if not exists by_rule boolean not null default false`,
    // The company's own settings (its time zone, for the day a date rule counts in); one row.
    `create table if not exists ${s}.company (one boolean primary key default true check (one), time_zone text not null default 'UTC', address text)`,
    // Date rules: at most once per row and the date it counts from, whatever its condition said.
    `create table if not exists ${s}.date_runs (app text not null, rule text not null, row_id uuid not null, base_date date not null, on_date date not null, ran_at timestamptz not null, primary key (app, rule, row_id, base_date))`,
    // What rules did in a change set; who waits on which row and why; emails to send once it commits; AI steps to run.
    // on: the date a repeating rule ran for (it may have no row: nothing added).
    `create table if not exists ${s}.rule_runs (change_set uuid not null references ${s}.change_sets (id), n integer not null, app text not null, rule text not null, row_id uuid, on_date date, did text not null, stopped text, primary key (change_set, n))`,
    // Company rules: one policy applied to several apps' sheets, saved as one versioned list (company-rules.ts).
    `create table if not exists ${s}.company_rules (version integer primary key, rules jsonb not null, created_at timestamptz not null default now(), created_by uuid references ${s}.people (id))`,
    `create table if not exists ${s}.repeat_runs (app text not null, rule text not null, on_date date not null, ran_at timestamptz not null, primary key (app, rule, on_date))`,
    `create table if not exists ${s}.waits (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, app text not null, sheet text not null, row_id uuid not null, person uuid not null references ${s}.people (id), rule text not null, step text, until_column text, label text, why text, decision jsonb, decided text, decided_by uuid, created_at timestamptz not null default now(), cleared_at timestamptz)`,
    `create index if not exists waits_row on ${s}.waits (row_id) where cleared_at is null`,
    `create table if not exists ${s}.outbox (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, person uuid not null references ${s}.people (id), kind text not null, payload jsonb not null, created_at timestamptz not null default now(), sent_at timestamptz)`,
    // The morning email: at most one a person a day (morning.ts).
    `create table if not exists ${s}.morning_emails (person uuid not null references ${s}.people (id), on_date date not null, items integer not null, queued_at timestamptz not null, primary key (person, on_date))`,
    // What changed this week: at most one email an admin a week (weekly.ts).
    `create table if not exists ${s}.weekly_emails (person uuid not null references ${s}.people (id), week_of date not null, quiet boolean not null, queued_at timestamptz not null, primary key (person, week_of))`,
    // Email replies taken (F13): once per message, and counted per person and day for the limit.
    `create table if not exists ${s}.email_replies (message_id text primary key, person uuid not null references ${s}.people (id), outbox_seq bigint not null, on_date date not null, at timestamptz not null, changes integer, skipped integer)`,
    `create table if not exists ${s}.ai_steps (id uuid primary key default gen_random_uuid(), app text not null, rule text not null, row_id uuid not null, question text not null, column_id text, created_at timestamptz not null default now(), done_at timestamptz)`,
    // Agents (F6): members with their own key, working for one person, never past what that person may do.
    `create table if not exists ${s}.agents (id uuid primary key default gen_random_uuid(), name text not null, person uuid not null references ${s}.people (id), key_hash text not null unique, hint text not null, apps text[], read_only boolean not null default false, row_limit integer not null default 10, calls_per_hour integer not null default 300, hour_start timestamptz, calls_this_hour integer not null default 0, created_at timestamptz not null default now(), created_by uuid references ${s}.people (id), revoked_at timestamptz)`,
    // An agent's bigger change, waiting on its person; and the answers to its requests, so a retry writes nothing.
    `create table if not exists ${s}.held_changes (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, agent uuid not null references ${s}.agents (id), person uuid not null references ${s}.people (id), call jsonb not null, what text not null, created_at timestamptz not null default now(), decided text, decided_by uuid, decided_at timestamptz, change_set uuid)`,
    `create table if not exists ${s}.agent_requests (agent uuid not null references ${s}.agents (id), request_id text not null, answer jsonb, created_at timestamptz not null default now(), primary key (agent, request_id))`,
    // Saved views of a sheet (a person's own, or shared when owner is null) and how each person arranges its table (F7).
    `create table if not exists ${s}.saved_views (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, app text not null references ${s}.apps (id) on delete cascade, sheet text not null, owner uuid references ${s}.people (id), name text not null, filters jsonb not null, sort jsonb, columns jsonb, layout text not null default 'table', group_by jsonb, created_by uuid not null references ${s}.people (id), created_at timestamptz not null, updated_at timestamptz not null)`,
    `create table if not exists ${s}.table_prefs (person uuid not null references ${s}.people (id), app text not null references ${s}.apps (id) on delete cascade, sheet text not null, columns jsonb not null, updated_at timestamptz not null, primary key (person, app, sheet))`,
    // What happened besides rows changing (a report run, a view shared, an agent made): the Audit log reads these with
    // the change sets (F12). Only added.
    `create table if not exists ${s}.events (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, at timestamptz not null, who uuid references ${s}.people (id), agent text, app text, event text not null, details jsonb not null default '{}', chat uuid)`,
    `create or replace trigger events_only_added before update or delete on ${s}.events for each row execute function ${s}.only_added()`,
    // Reports (F7): each run kept with its author (and its chat, from F9), saved ones, and the scheduled sends.
    `create table if not exists ${s}.reports (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, author uuid not null references ${s}.people (id), chat uuid, message uuid, first_id uuid references ${s}.reports (id), title text not null, query jsonb not null, chart text not null, series jsonb not null default '[]', how jsonb not null default '[]', missing text, sentence text not null, result jsonb not null, ran_at timestamptz not null)`,
    `create table if not exists ${s}.saved_reports (id uuid primary key default gen_random_uuid(), author uuid not null references ${s}.people (id), first_id uuid not null unique references ${s}.reports (id), saved_at timestamptz not null, unsaved_at timestamptz, every jsonb, every_since date, stopped_why text)`,
    `create table if not exists ${s}.report_sends (saved uuid not null references ${s}.saved_reports (id), on_date date not null, report uuid references ${s}.reports (id), refused text, sent_at timestamptz not null, primary key (saved, on_date))`,
    // Sign-in (F8): the company's name, codes asked for by its people, their sessions (one per browser, by host)
    // and the one-use hand-off from sign-up on the root address. Only hashes of codes and tokens are kept.
    `alter table ${s}.company add column if not exists name text, add column if not exists short_name text, add column if not exists trial text`,
    `create table if not exists ${s}.auth_codes (id uuid primary key default gen_random_uuid(), person uuid not null references ${s}.people (id), email text not null, code_hash text not null, expires_at timestamptz not null, tries_left integer not null, used_at timestamptz, created_at timestamptz not null, ip text)`,
    `create table if not exists ${s}.sessions (id text primary key, person uuid not null references ${s}.people (id), expires_at timestamptz not null, created_at timestamptz not null)`,
    `create table if not exists ${s}.handoffs (token_hash text primary key, person uuid not null references ${s}.people (id), expires_at timestamptz not null, used_at timestamptz)`,
    // Chats with Bike (F9): their author's alone; messages searchable by their words; the plans in them, in versions.
    `create table if not exists ${s}.chats (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, author uuid not null references ${s}.people (id), kind text not null, title text, apps text[] not null default '{}', created_at timestamptz not null, updated_at timestamptz not null, search tsvector generated always as (to_tsvector('english', coalesce(title, ''))) stored)`,
    `create table if not exists ${s}.messages (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, chat uuid not null references ${s}.chats (id), from_ text not null, text text not null, parts jsonb not null default '[]', status text not null default 'done', at timestamptz not null, search tsvector generated always as (to_tsvector('english', text)) stored)`,
    `create index if not exists messages_chat on ${s}.messages (chat, seq)`,
    `create table if not exists ${s}.plans (id uuid primary key default gen_random_uuid(), chat uuid not null references ${s}.chats (id), message uuid references ${s}.messages (id), version integer not null, draft jsonb not null, status text not null default 'waiting', app text, change_set uuid, created_at timestamptz not null, unique (chat, version))`,
    // Customize (F11): which app versions a change set made, so undoing it puts the earlier version back.
    `create table if not exists ${s}.app_changes (change_set uuid not null references ${s}.change_sets (id), app text not null references ${s}.apps (id), from_version integer not null, to_version integer not null, primary key (change_set, app))`,
    // The Inbox: when each person last opened Updates; what came after is new (inbox.ts).
    `create table if not exists ${s}.inbox_seen (person uuid primary key references ${s}.people (id), seen_at timestamptz not null)`,
    // Notes on a row (F12): fixed once posted (notes.ts).
    `create table if not exists ${s}.notes (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, app text not null, sheet text not null, row_id uuid not null, author uuid not null references ${s}.people (id), text text not null, at timestamptz not null)`,
    `create index if not exists notes_row on ${s}.notes (row_id, seq)`,
    `create or replace trigger notes_only_added before update or delete on ${s}.notes for each row execute function ${s}.only_added()`,
    // The Ontology (4e): every version prompt 6 wrote, with the app versions it read; the newest is current. Only added.
    `create table if not exists ${s}.ontology_versions (version integer primary key, input_hash text not null, written jsonb not null, read jsonb not null, written_at timestamptz not null, written_by uuid references ${s}.people (id))`,
    `create or replace trigger ontology_versions_only_added before update or delete on ${s}.ontology_versions for each row execute function ${s}.only_added()`,
    // People (7f, 7g): their title, team and start date; the manager an import named who wasn't in People (people.ts).
    `alter table ${s}.people add column if not exists title text, add column if not exists team text, add column if not exists start_date date, add column if not exists no_manager text, add column if not exists setup_role text`,
    // Settings (9b, M26): the company's website, address and how it writes money, numbers and dates; its logo (settings.ts).
    `alter table ${s}.company add column if not exists website text, add column if not exists street text, add column if not exists city text, add column if not exists address_region text, add column if not exists country text, add column if not exists currency text, add column if not exists number_grouping text, add column if not exists date_style text, add column if not exists fiscal_year_start integer`,
    // Admins may say yes from their own AI (Settings › MCP, off until an admin turns it on): approve in tools.ts.
    `alter table ${s}.company add column if not exists approve_in_chat boolean not null default false`,
    // G6 · a practice copy (kernel/practice.ts): the address it was copied from and when; it emails no one and goes after 30 days.
    `alter table ${s}.company add column if not exists practice_of text, add column if not exists practice_at timestamptz`,
    `create table if not exists ${s}.company_logo (one boolean primary key default true check (one), name text not null, mime text not null, bytes bytea not null, updated_at timestamptz not null, updated_by uuid references ${s}.people (id))`,
    `create or replace trigger change_sets_only_added before update or delete on ${s}.change_sets for each row execute function ${s}.only_added()`,
    `create or replace trigger changes_only_added before update or delete on ${s}.changes for each row execute function ${s}.only_added()`,
    // The books (F14): accounts, journals and their lines, number series, closed months.
    ...booksSql(s),
    // The drafts rules raised in the books (books/drafts.ts): one per rule and row; a draft deleted lets it be raised again.
    `create table if not exists ${s}.book_rule_drafts (document uuid primary key references ${s}.book_documents (id) on delete cascade, app text not null, row_id uuid not null, rule text not null, unique (app, row_id, rule))`,
    // The AI (F16): every call to a model, with its cost at list prices (and, hosted, the credits it took), logged in its
    // own transaction so a failed or refused call still counts (ai/log.ts). Only added.
    `create table if not exists ${s}.ai_calls (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, at timestamptz not null, prompt text not null, version integer not null, model text not null, tokens_in integer not null, tokens_out integer not null, cache_read integer not null, cache_write integer not null, cost_usd numeric(12, 6) not null, credits integer not null default 0, ms integer not null, person uuid references ${s}.people (id), app text, chat uuid, attempt integer not null, passed boolean not null, problem text)`,
    `create index if not exists ai_calls_at on ${s}.ai_calls (at)`,
    `create or replace trigger ai_calls_only_added before update or delete on ${s}.ai_calls for each row execute function ${s}.only_added()`,
    // Settings › AI: the company's own Anthropic key, sealed with SESSION_SECRET, its last four characters, and the
    // monthly cap in dollars (ai/settings.ts); one row.
    `create table if not exists ${s}.ai_settings (one boolean primary key default true check (one), key_sealed text, key_last4 text, cap_usd numeric(12, 2), updated_at timestamptz not null, updated_by uuid references ${s}.people (id))`,
    // Setup (2b–2f, F16): what the address set, what the company does, and where setup is while it runs (kernel/setup/).
    `alter table ${s}.company add column if not exists holiday_country text, add column if not exists what_it_does text, add column if not exists business_model text, add column if not exists products jsonb not null default '[]', add column if not exists setup jsonb, add column if not exists setup_done_at timestamptz`,
    // Public holidays a build found in the policies, with the file and page that list them (holidays.ts).
    `create table if not exists ${s}.holidays (date date primary key, name text not null, file text not null, page integer, created_at timestamptz not null)`,
    // Work for the worker (jobs/run.ts): written in the caller's transaction, so it exists only if what it answers does.
    `create table if not exists ${s}.jobs (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, person uuid references ${s}.people (id), kind text not null, payload jsonb not null, message uuid, status text not null default 'queued', error text, created_at timestamptz not null, started_at timestamptz, finished_at timestamptz)`,
    `create index if not exists jobs_queued on ${s}.jobs (created_at, seq) where status = 'queued'`,
    // An AI step's state and who confirms it; its suggestion, kept apart from the row until a person settles it (proposals.ts).
    `alter table ${s}.ai_steps add column if not exists sheet text, add column if not exists person uuid, add column if not exists status text not null default 'queued'`,
    `create table if not exists ${s}.proposals (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, app text not null, sheet text not null, row_id uuid not null, column_id text not null, ai_step uuid references ${s}.ai_steps (id), value jsonb not null, reason text not null, confidence real not null, person uuid references ${s}.people (id), status text not null default 'waiting', created_at timestamptz not null, decided_by uuid references ${s}.people (id), decided_at timestamptz)`,
    `create index if not exists proposals_waiting on ${s}.proposals (row_id) where status = 'waiting'`,
    // F16 plans and chat: files a person attached to a chat message, kept for that chat's work (src/chat/files.ts); only
    // the person who attached one opens it.
    `create table if not exists ${s}.chat_files (id uuid primary key default gen_random_uuid(), person uuid not null references ${s}.people (id), name text not null, mime text not null, bytes bytea not null, created_at timestamptz not null)`,
    // F18 · uploads: every uploaded file, a chat's or a row's file question's: its name, kind and who uploaded it; the
    // bytes are in storage (files/storage.ts) under key. chat_files above is no longer written (kernel/uploads.ts).
    `create table if not exists ${s}.uploads (id uuid primary key default gen_random_uuid(), person uuid not null references ${s}.people (id), name text not null, mime text not null, size integer not null, key text not null, created_at timestamptz not null)`,
    // F18 · deleting an app (9d, X7): it stays in the record, with its rows, marked; the change set that removed it.
    `alter table ${s}.apps add column if not exists removed_at timestamptz, add column if not exists removed_by uuid`,
    // F16 · Customize: the three suggestion chips for an app's version (6b, 6g), written once after it is saved
    // (src/chat/customize-suggestions.ts).
    `create table if not exists ${s}.customize_suggestions (app text not null references ${s}.apps (id) on delete cascade, version integer not null, items jsonb not null, created_at timestamptz not null, primary key (app, version))`,
    // F16 · ontology: the coherence check's one current result, and the hash of the app texts it read (kernel/coherence.ts).
    `create table if not exists ${s}.coherence (one boolean primary key default true check (one), input_hash text not null, items jsonb not null, checked_at timestamptz not null)`,
    // G6 · each app's tutorial (Bike 1's 0034_tutorials): one per version and kind of access, kept as written; who
    // closed which ("Got it"). introduce: the card shows on apps made from now on (today's are false) and on any app
    // after a Customize change, which change_title names.
    `alter table ${s}.apps add column if not exists introduce boolean not null default false, add column if not exists change_title text`,
    `alter table ${s}.apps alter column introduce set default true`,
    `create table if not exists ${s}.tutorials (id uuid primary key default gen_random_uuid(), app text not null references ${s}.apps (id), version integer not null, access_hash text not null, page jsonb not null, steps_hash text not null, written_at timestamptz not null, unique (app, version, access_hash))`,
    `create table if not exists ${s}.tutorial_seen (person uuid not null references ${s}.people (id), app text not null references ${s}.apps (id), tutorial uuid not null references ${s}.tutorials (id), steps_hash text not null, seen_at timestamptz not null, primary key (person, app))`,
    // H2 · email in (email-in.ts): an app's own address, by its random word, while an admin has it on; and each email
    // taken in, once per message: its proposed row waits on its sender until they add or decline it.
    `create table if not exists ${s}.email_in (app text primary key references ${s}.apps (id) on delete cascade, token text not null unique, sheet text not null, turned_on_by uuid references ${s}.people (id), turned_on_at timestamptz not null)`,
    `create table if not exists ${s}.email_in_mail (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, message_id text not null unique, person uuid not null references ${s}.people (id), app text not null, sheet text not null, subject text not null, on_date date not null, status text not null, proposed jsonb not null default '{}', files jsonb not null default '[]', problems jsonb not null default '[]', could_not_read text, created_at timestamptz not null, decided_at timestamptz, change_set uuid)`,
    `create index if not exists email_in_mail_waiting on ${s}.email_in_mail (person) where status = 'waiting'`,
    // As Bike 1's locks (0023): chats and their messages and plans are never deleted; a job is marked, never changed in
    // what it does or removed.
    `create or replace function ${s}.kept() returns trigger language plpgsql as $$ begin raise exception 'This is kept as it was written.'; end $$`,
    `create or replace trigger chats_kept before delete on ${s}.chats for each row execute function ${s}.kept()`,
    `create or replace trigger messages_kept before delete on ${s}.messages for each row execute function ${s}.kept()`,
    `create or replace trigger plans_kept before delete on ${s}.plans for each row execute function ${s}.kept()`,
    `create or replace trigger jobs_kept before delete or update of kind, payload on ${s}.jobs for each row execute function ${s}.kept()`,
    // S5 · apps that connect by signing in (mcp/oauth.tsx): their registrations and the codes they trade.
    ...oauthSql(s),
    // G3 · dashboards: each a set of tiles (report queries) an admin saved, shared with everyone or kept to its maker;
    // drafts the AI proposed, waiting on Save; and each person's summary, written from their own numbers.
    `create table if not exists ${s}.dashboards (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, maker uuid not null references ${s}.people (id), title text not null, shared boolean not null default false, spec jsonb not null, version integer not null default 1, created_at timestamptz not null, updated_at timestamptz not null, updated_by uuid references ${s}.people (id), removed_at timestamptz, removed_by uuid references ${s}.people (id))`,
    `create table if not exists ${s}.dashboard_drafts (id uuid primary key default gen_random_uuid(), author uuid not null references ${s}.people (id), dashboard uuid references ${s}.dashboards (id), prompt text not null, title text not null, spec jsonb not null, created_at timestamptz not null, saved_at timestamptz)`,
    // Each saved version of a dashboard, kept so a change can be undone (Go back to this version).
    `create table if not exists ${s}.dashboard_versions (dashboard uuid not null references ${s}.dashboards (id), version integer not null, title text not null, shared boolean not null, spec jsonb not null, saved_at timestamptz not null, saved_by uuid not null references ${s}.people (id), primary key (dashboard, version))`,
    `create table if not exists ${s}.dashboard_summaries (dashboard uuid not null references ${s}.dashboards (id), person uuid not null references ${s}.people (id), version integer not null, text text not null, written_at timestamptz not null, primary key (dashboard, person))`,
    // F19 · row security: every table locked to its company, chats to their author, the record kept as written.
    ...guardSql(schema),
    ...chatPolicySql(schema),
    ...dashboardPolicySql(schema),
    lockSql(schema),
  ];
}

// Which kernel tables a company's schema was last brought up to: a hash of the statements, the same for every company.
// The sheets' policies are made with their apps (tables/apply.ts); a change to how they are written is named here, so
// ensureKernel makes them again for every company's apps as they are, with their tables' indexes (G4: sort and search).
const SHEET_POLICIES = "who and where read once per query (Dec 8); sort and search indexes (G4)";
export const KERNEL = createHash("sha256").update(kernelSql("x").join("\n") + SHEET_POLICIES).digest("hex").slice(0, 16);

// Brings a company's own tables up to this version of the kernel: every statement only adds (if not exists), so it is
// safe to run again; it runs only when the kernel has changed since. The hourly job calls it before each company.
export async function ensureKernel(sql: postgres.Sql, company: string): Promise<void> {
  const schema = schemaFor(company);
  const [c] = await building(sql).unsafe<{ kernel: string | null }[]>(`select to_jsonb(c) ->> 'kernel' as kernel from ${q(schema)}.company c`);
  if (c?.kernel === KERNEL) return;
  await building(sql).begin(async (tx) => {
    await tx.unsafe(`select pg_advisory_xact_lock(hashtext($1))`, [schema]);
    for (const st of kernelSql(schema)) await tx.unsafe(st);
    const apps = await tx.unsafe<{ id: string; key: string; file: CapabilityFile }[]>(
      `select a.id, a.key, v.file from ${q(schema)}.apps a join ${q(schema)}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`,
    );
    if (apps.length) await applyAppsIn(tx, company, apps.map((a) => ({ key: a.key, id: a.id, file: a.file })));
    await tx.unsafe(`alter table ${q(schema)}.company add column if not exists kernel text`);
    await tx.unsafe(`update ${q(schema)}.company set kernel = $1`, [KERNEL]);
  });
}

export async function setupCompany(sql: postgres.Sql, company: string, people: Person[], opts: { timeZone?: string } = {}): Promise<void> {
  const schema = schemaFor(company);
  await building(sql).begin(async (tx) => {
    for (const s of kernelSql(schema)) await tx.unsafe(s);
    await tx.unsafe(`insert into ${q(schema)}.company (time_zone, address) values ($1, $2) on conflict (one) do ${opts.timeZone ? "update set time_zone = excluded.time_zone, address = excluded.address" : "update set address = excluded.address"}`, [opts.timeZone ?? "UTC", company]);
    for (const p of people)
      await tx.unsafe(`insert into ${q(schema)}.people (id, name, email, admin) values ($1, $2, $3, $4) on conflict (id) do nothing`, [p.id, p.name, p.email, p.admin ?? false]);
    for (const p of people) if (p.manager) await tx.unsafe(`update ${q(schema)}.people set manager = $2 where id = $1`, [p.id, p.manager]);
    await tx.unsafe(`alter table ${q(schema)}.company add column if not exists kernel text`);
    await tx.unsafe(`update ${q(schema)}.company set kernel = $1`, [KERNEL]);
  });
}

// Installs a new version of an app (or its first): checked against the app file's rules and the company's other
// apps and people, its tables changed, its version written, all in one transaction.
export async function installApp(sql: postgres.Sql, company: string, app: { key: string; id: string; file: CapabilityFile }, by: string | null = null, at?: Date): Promise<number> {
  return (await installApps(sql, company, [app], by, at))[0]!;
}

// Several apps at once, as one change (an app and what it also changes): each is checked against the others as they
// will be, so two apps that read each other go in together.
// at: when it was saved (a test or a replay sets it; a date rule counts from the day the version that added it was saved).
export async function installApps(sql: postgres.Sql, company: string, given: { key: string; id: string; file: CapabilityFile; at?: Date }[], by: string | null = null, at?: Date): Promise<number[]> {
  return building(sql).begin((tx) => installAppsIn(tx, company, given, by, at));
}

// The same, inside a transaction the caller holds (Customize's Apply moves rows in the same one).
export async function installAppsIn(tx: postgres.TransactionSql, company: string, given: { key: string; id: string; file: CapabilityFile; at?: Date }[], by: string | null = null, at?: Date): Promise<number[]> {
  const schema = schemaFor(company);
  {
    const current = await tx.unsafe<{ id: string; key: string; version: number; file: CapabilityFile }[]>(
      `select a.id, a.key, a.version, v.file from ${q(schema)}.apps a join ${q(schema)}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`,
    );
    const people = new Set((await tx.unsafe<{ id: string }[]>(`select id from ${q(schema)}.people`)).map((p) => p.id));
    const newIds = new Set(given.map((a) => a.id));
    const files = new Map([...current.filter((a) => !newIds.has(a.id)).map((a) => [a.id, a.file] as const), ...given.map((a) => [a.id, a.file] as const)]);
    const checked = given.map((app) => {
      const others = new Map([...files].filter(([id]) => id !== app.id));
      const r = validateFile(app.file, { selfId: app.id, others, people });
      if (!r.ok) throw new KernelError(r.errors[0]!, r.errors);
      return { ...app, file: r.file };
    });
    // The company rules' parts on these apps must still fit them.
    const [saved] = await tx.unsafe<{ version: number; rules: CompanyRule[] }[]>(`select version, rules from ${q(schema)}.company_rules order by version desc limit 1`);
    const parts = companyRuleSet(saved ?? null);
    const after = new Map([...files, ...checked.map((a) => [a.id, a.file] as const)]);
    for (const e of parts.filter((p) => newIds.has(p.capabilityId))) {
      const errors = checkRule(after, people, e.capabilityId, e.rule).map((err) => `The company rule “${e.rule.text}”: ${err}`);
      if (errors.length) throw new KernelError(errors[0]!, errors);
    }
    // A rule that would set itself off again through another app is never saved.
    const loop = findLoop(after, [...ruleSetOf(after), ...parts]);
    if (loop) throw new KernelError(loop);
    // A rule another rule depends on stays until that one is removed or changed.
    const before = new Map(current.map((a) => [a.id, a.file] as const));
    const removed = removalProblem(before, [...ruleSetOf(before), ...parts], after, [...ruleSetOf(after), ...parts]);
    if (removed) throw new KernelError(removed);
    const apps: App[] = [...current.filter((a) => !newIds.has(a.id)).map((a) => ({ key: a.key, id: a.id, file: a.file })), ...checked.map((a) => ({ key: a.key, id: a.id, file: a.file }))];
    await applyAppsIn(tx, company, apps);
    const versions: number[] = [];
    for (const app of checked) {
      const was = current.find((a) => a.id === app.id);
      const version = (was?.version ?? 0) + 1;
      if (was) await tx.unsafe(`update ${q(schema)}.apps set version = $2 where id = $1`, [app.id, version]);
      else await tx.unsafe(`insert into ${q(schema)}.apps (id, key, version) values ($1, $2, $3)`, [app.id, app.key, version]);
      await tx.unsafe(`insert into ${q(schema)}.app_versions (app, version, file, created_by, created_at) values ($1, $2, $3, $4, $5)`, [app.id, version, tx.json(app.file as never), by, (app.at ?? at ?? new Date()).toISOString()]);
      versions.push(version);
    }
    return versions;
  }
}
