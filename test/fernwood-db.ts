// Fernwood Labs in a test database, as Bike 1's seed makes it (seed/fernwood.ts): its 14 people with their titles,
// teams, managers and start dates (Leo's and Aisha's manager emails aren't in People, so they have none), Wade and
// Lena as admins, and its apps from test/fernwood-seed.json, Customer contracts left out when asked (Step 5 creates it).
import type postgres from "postgres";
import { installApps, setupCompany } from "../src/kernel/company.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { fernwoodFiles, fernwoodNames } from "./fernwood.ts";

// Each person by the first part of their email: title, team, manager's email, start date.
const PEOPLE: [string, string, string, string | null, string][] = [
  ["wade", "Founder", "Leadership", null, "2023-03-01"],
  ["priya", "Engineering lead", "Engineering", "wade", "2024-03-02"],
  ["maya", "Backend engineer", "Engineering", "priya", "2024-06-10"],
  ["omar", "Frontend engineer", "Engineering", "priya", "2024-08-05"],
  ["kim", "Platform engineer", "Engineering", "priya", "2026-10-20"],
  ["ana", "Senior backend engineer", "Engineering", "priya", "2026-11-02"],
  ["dev", "Growth lead", "Growth", "wade", "2024-04-15"],
  ["rita", "Account manager", "Growth", "dev", "2024-09-09"],
  ["leo", "Sales executive", "Growth", null, "2026-11-10"],
  ["nina", "Marketing manager", "Growth", "dev", "2025-02-03"],
  ["krishna", "Operations", "Operations", "wade", "2023-05-06"],
  ["jon", "IT and office", "Operations", "krishna", "2025-01-13"],
  ["aisha", "People partner", "Operations", null, "2025-07-01"],
  ["lena", "Accountant, part time", "Finance", "krishna", "2025-03-03"],
];

export type Fernwood = { company: string; ids: Map<string, string>; apps: Map<string, string> };

export async function seedFernwood(sql: postgres.Sql, company: string, opts: { contracts?: boolean; apps?: boolean; name?: string; timeZone?: string } = {}): Promise<Fernwood> {
  const s = `"${schemaFor(company)}"`;
  await sql.unsafe(`drop schema if exists ${s} cascade`);
  const byFirst = new Map([...fernwoodNames()].map(([id, name]) => [name.split(" ")[0]!.toLowerCase(), { id, name }]));
  const ids = new Map([...byFirst].map(([k, p]) => [k, p.id]));
  await setupCompany(
    sql,
    company,
    PEOPLE.map(([k, , , manager]) => ({ id: ids.get(k)!, name: byFirst.get(k)!.name, email: `${k}@fernwood.dev`, admin: k === "wade" || k === "lena", ...(manager ? { manager: ids.get(manager)! } : {}) })),
    { timeZone: opts.timeZone ?? "America/Chicago" },
  );
  await sql.unsafe(`update ${s}.company set name = $1, short_name = 'Fernwood'`, [opts.name ?? "Fernwood Labs"]);
  for (const [k, title, team, , start] of PEOPLE) await sql.unsafe(`update ${s}.people set title = $2, team = $3, start_date = $4 where id = $1`, [ids.get(k)!, title, team, start]);
  const apps = new Map<string, string>();
  if (opts.apps !== false) {
    const files = [...fernwoodFiles()].filter(([, f]) => opts.contracts !== false || f.name !== "Customer contracts");
    const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    await installApps(sql, company, files.map(([id, file]) => ({ key: keyOf(file.name), id, file })));
    for (const [id, f] of files) apps.set(f.name, id);
    // As Bike 1's seed: its apps are from before tutorials, so no card shows on them (kernel/tutorial.ts).
    await sql.unsafe(`update ${s}.apps set introduce = false`);
  }
  return { company, ids, apps };
}
