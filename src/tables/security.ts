// Row security in Postgres: everyone sees only their part, checked by the database as well as by the kernel. The app
// connects as its own role (APP_ROLE), which owns nothing, so it can't switch row security off or rewrite the record.
// Every table of a company's schema has row security on and forced, with two kinds of policy:
// - fw_company (restrictive, every table): rows show only while the transaction names this company (fw.company).
// - who is asking (fw.person, a person's id, or "system" for the kernel's own work: rules, recounts, the worker):
//   a sheet's rows follow the same roles and scopes as the kernel's access.ts; chats are their author's; the rest
//   of the company's tables are open to the company.
// The helpers that read across rows (a team, whoever a column names, one link away) run as the setup's role, which
// must work past row security (a superuser, or BYPASSRLS), and answer nothing outside the company named.
import type { Permission, Role, Sheet } from "../appfile/file.ts";
import { tableName, type App } from "./compile.ts";

export const APP_ROLE = process.env.FREEWHEEL_APP_ROLE ?? "freewheel_app";
if (!/^[a-z_][a-z0-9_]{0,62}$/.test(APP_ROLE)) throw new Error("FREEWHEEL_APP_ROLE must be a plain role name.");

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

// The app's role, made without a login if it isn't there (a setup role that can't make roles leaves it to whoever runs
// the database, who also gives it its login).
export const appRoleSql = `do $fw$ begin
  if not exists (select 1 from pg_roles where rolname = ${lit(APP_ROLE)}) then create role ${APP_ROLE} nologin nosuperuser nobypassrls noinherit; end if;
exception when insufficient_privilege or duplicate_object then null;
end $fw$`;

// Who is asking, and the helpers the policies call.
export function guardSql(schema: string): string[] {
  const s = q(schema);
  const definer = `stable security definer set search_path = pg_catalog`;
  return [
    appRoleSql,
    `create or replace function ${s}.fw_here() returns boolean language sql stable as $$ select coalesce(current_setting('fw.company', true) = ${lit(schema)}, false) $$`,
    `create or replace function ${s}.fw_system() returns boolean language sql stable as $$ select coalesce(current_setting('fw.person', true) = 'system', false) $$`,
    `create or replace function ${s}.fw_person() returns uuid language sql stable as $$ select case when current_setting('fw.person', true) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then current_setting('fw.person', true)::uuid end $$`,
    // The person and everyone below them in the manager chain (setup.ts teamOf). In plpgsql, so the tables' own
    // setup can make it before the kernel adds People's manager column.
    `create or replace function ${s}.fw_team() returns uuid[] language plpgsql ${definer} as $$
      declare team uuid[];
      begin
        with recursive t(id) as (select ${s}.fw_person() where ${s}.fw_here() union select p.id from ${s}.people p join t on p.manager = t.id)
        select coalesce(array_agg(id), '{}') into team from t where id is not null;
        return team;
      end $$`,
    // Whether some row of a sheet names the person in a column (a role's members by column, access.ts isMember).
    `create or replace function ${s}.fw_named(tbl text, col text) returns boolean language plpgsql ${definer} as $$
      declare hit boolean := false;
      begin
        if ${s}.fw_here() and ${s}.fw_person() is not null then execute format('select exists (select 1 from %I.%I where %I = $1)', ${lit(schema)}, tbl, col) into hit using ${s}.fw_person(); end if;
        return hit;
      end $$`,
    // The rows of one of this company's tables whose text columns contain the words, up to most of them, as ids (G4).
    // Row security lets Postgres read a search from its trigram index only past the policies (ilike isn't leakproof),
    // which reads every row; this reads the index, and the kernel's own query then keeps only the rows the person may
    // see, so nothing more is shown.
    `create or replace function ${s}.fw_search(tbl text, cols text[], words text, most integer) returns uuid[] language plpgsql ${definer} as $$
      declare hit uuid[]; cond text;
      begin
        if not ${s}.fw_here() or coalesce(array_length(cols, 1), 0) = 0 then return '{}'; end if;
        select string_agg(format('%I ilike $1', c), ' or ') into cond from unnest(cols) c;
        execute format('select array_agg(__id) from (select __id from %I.%I where %s limit $2) x', ${lit(schema)}, tbl, cond) into hit using words, most;
        return coalesce(hit, '{}');
      end $$`,
    // A person column one link away (a scope's via); only person columns, only in this company.
    `create or replace function ${s}.fw_hop(tbl text, col text, id uuid) returns uuid language plpgsql ${definer} as $$
      declare v uuid;
      begin
        if not ${s}.fw_here() or id is null then return null; end if;
        if not exists (select 1 from information_schema.columns c where c.table_schema = ${lit(schema)} and c.table_name = tbl and c.column_name = col and c.data_type = 'uuid') then return null; end if;
        execute format('select %I from %I.%I where __id = $1', col, ${lit(schema)}, tbl) into v using id;
        return v;
      end $$`,
  ];
}

// Tables the app may add to but never change or remove from: the record (change sets, the Audit log's events, notes,
// app versions, the AI log) and what was set up from it. Jobs are marked, never changed in what they do.
const ONLY_ADDED = ["change_sets", "changes", "rule_runs", "app_changes", "events", "notes", "app_versions", "ontology_versions", "ai_calls", "dashboard_versions"];
const NEVER_CHANGED = ["customize_suggestions", "tutorials"];
const NEVER_REMOVED = ["chats", "messages", "plans"];
const PRIVATE = ["chats", "messages", "plans", "dashboards", "dashboard_drafts", "dashboard_summaries", "dashboard_versions"];

// Every table of the schema locked as above, and the app's role given what it may do; safe to run again.
export function lockSql(schema: string): string {
  const s = q(schema);
  const sl = lit(schema);
  const each = (tables: string[], what: string) =>
    tables.map((t) => `if to_regclass(${lit(`${s}.${q(t)}`)}) is not null then execute ${lit(`revoke ${what} on ${s}.${q(t)} from ${APP_ROLE}`)}; end if;`).join("\n    ");
  return `do $fw$
declare t text; sheets text[] := '{}';
begin
  if to_regclass(${lit(`${s}.__tables`)}) is not null then select coalesce(array_agg(name), '{}') into sheets from ${s}.__tables; end if;
  for t in select tablename from pg_tables where schemaname = ${sl} loop
    execute format('alter table %I.%I enable row level security, force row level security', ${sl}, t);
    -- Made again when it still calls fw_here() for every row (before Dec 8), not once per query.
    if not exists (select 1 from pg_policies where schemaname = ${sl} and tablename = t and policyname = 'fw_company' and qual ilike '%select%') then
      execute format('drop policy if exists fw_company on %I.%I', ${sl}, t);
      execute format('create policy fw_company on %I.%I as restrictive using ((select %I.fw_here())) with check ((select %I.fw_here()))', ${sl}, t, ${sl}, ${sl});
    end if;
    if not (t = any(sheets)) and not (t = any(${lit(`{${PRIVATE.join(",")}}`)}::text[])) and not exists (select 1 from pg_policies where schemaname = ${sl} and tablename = t and policyname = 'fw_open') then
      execute format('create policy fw_open on %I.%I using (true) with check (true)', ${sl}, t);
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = ${lit(APP_ROLE)}) then
    execute ${lit(`grant usage on schema ${s} to ${APP_ROLE}`)};
    execute ${lit(`grant select, insert, update, delete on all tables in schema ${s} to ${APP_ROLE}`)};
    execute ${lit(`grant usage, select on all sequences in schema ${s} to ${APP_ROLE}`)};
    execute ${lit(`grant execute on all functions in schema ${s} to ${APP_ROLE}`)};
    execute ${lit(`alter default privileges in schema ${s} grant select, insert, update, delete on tables to ${APP_ROLE}`)};
    execute ${lit(`alter default privileges in schema ${s} grant usage, select on sequences to ${APP_ROLE}`)};
    ${each(ONLY_ADDED, "update, delete")}
    ${each(NEVER_CHANGED, "update, delete")}
    ${each(NEVER_REMOVED, "delete")}
    ${each(["company_rules"], "update, delete")}
    ${each(["__tables"], "insert, update, delete")}
    if to_regclass(${lit(`${s}.jobs`)}) is not null then
      execute ${lit(`revoke update, delete on ${s}.jobs from ${APP_ROLE}`)};
      execute ${lit(`grant update (status, error, started_at, finished_at) on ${s}.jobs to ${APP_ROLE}`)};
    end if;
  end if;
end $fw$`;
}

// Chats, their messages and plans: their author's alone (as Bike 1's), and the kernel's own work.
export function chatPolicySql(schema: string): string[] {
  const s = q(schema);
  const author = `${once(s, "fw_system")} or author = ${once(s, "fw_person")}`;
  const ofChat = `exists (select 1 from ${s}.chats c where c.id = chat)`;
  return [
    ...["chats", "messages", "plans"].map((t) => `drop policy if exists fw_author on ${s}.${t}`),
    `create policy fw_author on ${s}.chats using (${author}) with check (${author})`,
    `create policy fw_author on ${s}.messages using (${ofChat}) with check (${ofChat})`,
    `create policy fw_author on ${s}.plans using (${ofChat}) with check (${ofChat})`,
  ];
}

// Dashboards (G3): a shared one for everyone, a kept one for its maker only; a draft (not yet saved) and a summary
// (written from one person's own numbers) for their person alone; and the kernel's own work.
export function dashboardPolicySql(schema: string): string[] {
  const s = q(schema);
  const system = once(s, "fw_system");
  const me = once(s, "fw_person");
  const seen = `${system} or shared or maker = ${me}`;
  return [
    ...["dashboards", "dashboard_drafts", "dashboard_summaries", "dashboard_versions"].map((t) => `drop policy if exists fw_viewer on ${s}.${t}`),
    `create policy fw_viewer on ${s}.dashboards using (${seen}) with check (${seen})`,
    `create policy fw_viewer on ${s}.dashboard_drafts using (${system} or author = ${me}) with check (${system} or author = ${me})`,
    `create policy fw_viewer on ${s}.dashboard_summaries using (${system} or person = ${me}) with check (${system} or person = ${me})`,
    // A version is seen by whoever may see its dashboard (the subquery reads dashboards under their own policy).
    `create policy fw_viewer on ${s}.dashboard_versions using (${system} or exists (select 1 from ${s}.dashboards d where d.id = dashboard)) with check (${system} or exists (select 1 from ${s}.dashboards d where d.id = dashboard))`,
  ];
}

// --- the directory: what Freewheel keeps outside any company (kernel/directory.ts) -------------------------------

// The list of companies and the limits are read and added to from anywhere; sign-ups only on the root address, where
// no company is named. A company's own name and settings are read across companies only through company_at, which
// gives the lookup fields and nothing else.
export function directorySecuritySql(): string[] {
  const root = `coalesce(current_setting('fw.company', true), '') = ''`;
  const policy = (table: string, name: string, using: string, what = "all") => [
    `drop policy if exists ${name} on bike.${table}`,
    what === "insert"
      ? `create policy ${name} on bike.${table} for insert with check (${using})`
      : `create policy ${name} on bike.${table} for ${what} using (${using})${what === "select" ? "" : ` with check (${using})`}`,
  ];
  return [
    appRoleSql,
    `create or replace function bike.company_at(address text) returns table (name text, short_name text, time_zone text, trial text)
      language plpgsql stable security definer set search_path = pg_catalog as $$
      declare s text := 'co_' || replace(address, '-', '_');
      begin
        if address !~ '^[a-z0-9-]{1,40}$' or to_regclass(format('%I.company', s)) is null then return; end if;
        return query execute format('select j ->> ''name'', j ->> ''short_name'', j ->> ''time_zone'', j ->> ''trial'' from (select to_jsonb(c) as j from %I.company c) x', s);
      end $$`,
    ...["companies", "rate_limit_events", "signups", "signup_codes"].map((t) => `alter table bike.${t} enable row level security, force row level security`),
    ...policy("companies", "fw_read", "true", "select"),
    ...policy("companies", "fw_add", "true", "insert"),
    ...policy("rate_limit_events", "fw_open", "true"),
    ...policy("signups", "fw_root", root),
    ...policy("signup_codes", "fw_root", root),
    `do $fw$ begin
      if exists (select 1 from pg_roles where rolname = ${lit(APP_ROLE)}) then
        execute ${lit(`grant usage on schema bike to ${APP_ROLE}`)};
        execute ${lit(`grant select, insert on bike.companies to ${APP_ROLE}`)};
        execute ${lit(`grant select, insert, delete on bike.rate_limit_events to ${APP_ROLE}`)};
        execute ${lit(`grant select, insert, update on bike.signups, bike.signup_codes to ${APP_ROLE}`)};
        execute ${lit(`grant execute on function bike.company_at(text) to ${APP_ROLE}`)};
      end if;
    end $fw$`,
  ];
}

// Who and where, read once per query: a policy that calls fw_person() bare reads the settings again for every row
// (Postgres inlines it), which made a 200,000-row sheet 40–70 times slower than without row security (Dec 8).
const once = (s: string, fn: "fw_here" | "fw_person" | "fw_system") => `(select ${s}.${fn}())`;

// --- a sheet's rows: the kernel's roles and scopes, as SQL ---------------------------------------------------------

// The rows of the deciding sheet one role gives, over columns prefixed by p ("" or "d."); null when it gives none.
function roleSql(schema: string, apps: App[], app: App, decider: Sheet, role: Role, p: string): string | null {
  const s = q(schema);
  const m = role.members;
  const member =
    m.kind === "everyone"
      ? "true"
      : m.kind === "people"
        ? m.people.length
          ? `${once(s, "fw_person")} = any(${lit(`{${m.people.join(",")}}`)}::uuid[])`
          : "false"
        : `(select ${s}.fw_named(${lit(tableName(app.key, m.sheet))}, ${lit(m.column)}))`;
  if (role.scope === "all") return member;
  const sc = role.scopeColumns?.[decider.id];
  if (!sc) return null;
  let value = `${p}${q(sc.column)}`;
  if (sc.via) {
    const link = decider.columns.find((c) => c.id === sc.via)?.link;
    const target = link && (link.capability === undefined ? app : apps.find((a) => a.id === link.capability || `@app:${a.key}` === link.capability));
    if (!link || !target) return null;
    value = `${s}.fw_hop(${lit(tableName(target.key, link.sheet))}, ${lit(sc.column)}, ${p}${q(sc.via)})`;
  }
  return `(${member} and ${value} ${role.scope === "own" ? `= ${once(s, "fw_person")}` : `= any((select ${s}.fw_team())::uuid[])`})`;
}

function permSql(schema: string, apps: App[], app: App, decider: Sheet, perms: Permission[], p: string): string {
  const parts: string[] = [];
  for (const role of app.file.roles) {
    if (!perms.some((x) => role.can.includes(x)) || (role.sheets && !role.sheets.includes(decider.id))) continue;
    const r = roleSql(schema, apps, app, decider, role, p);
    if (r) parts.push(r);
  }
  return parts.length ? parts.join(" or ") : "false";
}

// The four policies of every sheet table, made again from the apps as they are now. Lines go with their document:
// adding, changing or removing one is editing it (write.ts), and they show while it does.
export function sheetPolicySql(schema: string, apps: App[]): string[] {
  const s = q(schema);
  const out: string[] = [];
  for (const app of apps)
    for (const sheet of app.file.sheets) {
      const table = `${s}.${q(tableName(app.key, sheet.id))}`;
      const lines = sheet.kind === "lines";
      const decider = lines ? app.file.sheets.find((x) => x.id === sheet.parentSheet) : sheet;
      if (!decider) continue;
      const rows = (perms: Permission[]) => {
        if (!lines) return permSql(schema, apps, app, decider, perms, "");
        const parent = `${s}.${q(tableName(app.key, decider.id))}`;
        return `exists (select 1 from ${parent} d where d.__id = __parent and (${permSql(schema, apps, app, decider, perms, "d.")}))`;
      };
      const may = (perms: Permission[]) => `${once(s, "fw_system")} or ${rows(perms)}`;
      const change: Permission[] = lines ? ["edit"] : ["edit", "move_steps"];
      for (const name of ["fw_see", "fw_add", "fw_edit", "fw_delete"]) out.push(`drop policy if exists ${name} on ${table}`);
      out.push(
        `create policy fw_see on ${table} for select using (${may(["see"])})`,
        `create policy fw_add on ${table} for insert with check (${may(lines ? ["edit", "add"] : ["add"])})`,
        `create policy fw_edit on ${table} for update using (${may(change)}) with check (${may(change)})`,
        `create policy fw_delete on ${table} for delete using (${may(lines ? ["edit"] : ["delete"])})`,
      );
    }
  return out;
}
