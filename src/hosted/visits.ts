// Visits to bikeapp.si's pages, counted by the service itself (Dec 8): no cookies, nothing sent anywhere, nothing kept
// about a visitor but a one-way mark for the day (the day, a secret, the network address and the browser, hashed),
// so a person who opens five pages counts once. The marks go after two days; only each day's totals stay. Robots,
// link previews and scripts aren't counted. The start-of-day check reads the totals (scripts/morning.ts).
import { createHash } from "node:crypto";
import type postgres from "postgres";
import { APP_ROLE } from "../tables/security.ts";
import { building } from "../tenancy.ts";

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const ROBOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|monitor|uptime|curl|wget|python|httpx|go-http|java\/|headless|lighthouse|scan/i;

export const visitsSql = [
  `create schema if not exists bike`,
  `create table if not exists bike.site_visits (day date not null, path text not null, views integer not null default 0, primary key (day, path))`,
  `create table if not exists bike.site_visitors (day date not null, mark text not null, primary key (day, mark))`,
  ...["site_visits", "site_visitors"].flatMap((t) => [
    `alter table bike.${t} enable row level security, force row level security`,
    `drop policy if exists fw_root on bike.${t}`,
    `create policy fw_root on bike.${t} for all using (coalesce(current_setting('fw.company', true), '') = '') with check (coalesce(current_setting('fw.company', true), '') = '')`,
  ]),
  `do $fw$ begin
    if exists (select 1 from pg_roles where rolname = ${lit(APP_ROLE)}) then
      execute ${lit(`grant usage on schema bike to ${APP_ROLE}`)};
      execute ${lit(`grant select, insert, update, delete on bike.site_visits, bike.site_visitors to ${APP_ROLE}`)};
    end if;
  end $fw$`,
];

const ready = new WeakSet<object>();
async function ensureVisits(sql: postgres.Sql) {
  if (ready.has(sql)) return;
  await building(sql).begin(async (tx) => {
    await tx.unsafe(`select pg_advisory_xact_lock(hashtext('bike.site_visits'))`);
    for (const s of visitsSql) await tx.unsafe(s);
  });
  ready.add(sql);
}

// India's day, where Bike is made.
export const visitDay = (now: Date) => new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);

export const isRobot = (userAgent: string | null) => !userAgent || ROBOT.test(userAgent);

// One page opened: its day's views, and the visitor's mark for the day.
export async function countVisit(sql: postgres.Sql, v: { path: string; ip: string | null; userAgent: string | null; now: Date }): Promise<void> {
  if (isRobot(v.userAgent)) return;
  await ensureVisits(sql);
  const day = visitDay(v.now);
  const mark = createHash("sha256").update(`${day}|${process.env.SESSION_SECRET ?? ""}|${v.ip ?? ""}|${v.userAgent}`).digest("base64url").slice(0, 22);
  await sql.unsafe(`insert into bike.site_visits (day, path, views) values ($1, $2, 1) on conflict (day, path) do update set views = bike.site_visits.views + 1`, [day, v.path.slice(0, 200)]);
  await sql.unsafe(`insert into bike.site_visitors (day, mark) values ($1, $2) on conflict do nothing`, [day, mark]);
  await sql.unsafe(`delete from bike.site_visitors where day < ($1::date - 2)`, [day]);
}

export type DayVisits = { day: string; visitors: number; views: number; pages: { path: string; views: number }[] };

// A day's totals: visitors (while their marks are kept, the last two days), page views, and the most opened pages.
export async function visitsOn(sql: postgres.Sql, day: string): Promise<DayVisits> {
  await ensureVisits(sql);
  const [v] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from bike.site_visitors where day = $1`, [day]);
  const pages = await sql.unsafe<{ path: string; views: number }[]>(`select path, views from bike.site_visits where day = $1 order by views desc, path`, [day]);
  return { day, visitors: v?.n ?? 0, views: pages.reduce((s, p) => s + p.views, 0), pages: pages.slice(0, 10).map((p) => ({ path: p.path, views: p.views })) };
}
