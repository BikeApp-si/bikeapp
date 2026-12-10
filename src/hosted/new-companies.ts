// The start-of-day check's list of new companies (Dec 10): each company made in the last 14 days, how it found Bike
// (source.ts) and how far it got: an app built, people added, whether anyone came back on a later day, the last day
// anyone was active. Days are India's. Only reads, in a read-only transaction, as the database's owner (it looks into
// every company); the founder shows only as their email's domain.
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";

export type NewCompany = {
  address: string;
  name: string;
  createdOn: string;
  source: string | null;
  founderDomain: string | null;
  builtApp: boolean;
  peopleAdded: number;
  cameBack: boolean;
  lastActiveOn: string | null;
};

const INDIA = `'Asia/Kolkata'`;

// One company's progress. Active means signed in (a session or a sign-in) or a change made by a person.
const progressSql = (s: string) => `
  with active as (
    select (created_at at time zone ${INDIA})::date as day from ${s}.sessions
    union all select (at at time zone ${INDIA})::date from ${s}.events where event = 'auth.signin'
    union all select (at at time zone ${INDIA})::date from ${s}.change_sets where who is not null
  )
  select
    (select name from ${s}.company) as name,
    (select nullif(split_part(email, '@', 2), '') from ${s}.people where admin order by seq limit 1) as "founderDomain",
    exists (select 1 from ${s}.apps) as "builtApp",
    greatest((select count(*) from ${s}.people)::int - 1, 0) as "peopleAdded",
    exists (select 1 from active where day > $1::date) as "cameBack",
    (select max(day) from active)::text as "lastActiveOn"`;

export async function newCompanies(sql: postgres.Sql, now: Date, days = 14): Promise<NewCompany[]> {
  return sql.begin("read only", async (tx) => {
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    const companies = await tx.unsafe<{ address: string; createdOn: string; source: string | null }[]>(
      `select address, (created_at at time zone ${INDIA})::date::text as "createdOn", source from bike.companies
        where created_at >= $1 and created_at <= $2 and practice_of is null order by created_at, address`,
      [since, now.toISOString()],
    );
    const out: NewCompany[] = [];
    for (const c of companies) {
      const s = q(schemaFor(c.address));
      const [made] = await tx.unsafe<{ ok: boolean }[]>(`select to_regclass($1) is not null and to_regclass($2) is not null as ok`, [`${s}.people`, `${s}.sessions`]);
      if (!made?.ok) continue;
      const [p] = await tx.unsafe<Omit<NewCompany, "address" | "createdOn" | "source">[]>(progressSql(s), [c.createdOn]);
      out.push({ ...c, ...p!, name: p!.name ?? c.address });
    }
    return out;
  });
}

// One plain line a company, for the start-of-day check.
export function newCompanyLine(c: NewCompany): string {
  return [
    `${c.createdOn}  ${c.name} (${c.address})`,
    `from ${c.source ?? "—"}`,
    c.founderDomain ? `@${c.founderDomain}` : "no founder",
    c.builtApp ? "built an app" : "no app yet",
    `${c.peopleAdded} ${c.peopleAdded === 1 ? "person" : "people"} added`,
    c.cameBack ? "came back" : "not back yet",
    `last active ${c.lastActiveOn ?? "—"}`,
  ].join(" · ");
}
