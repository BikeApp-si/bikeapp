// Fernwood Labs as Bike 1's seed leaves it (seedWorkspace + seedCapabilities: six apps, Customer contracts at version 4
// and Hiring at 3, with their rows), made by replaying the seed's recorded kernel writes (test/replays) through
// Freewheel's one door, then the people's titles and teams and the company's name as Bike 1's seed/fernwood.ts gives
// them. For tests that replay Bike 1's recorded AI answers on the seeded Fernwood (F16).
import { readFileSync } from "node:fs";
import type postgres from "postgres";
import { replay, type Entry, type Report } from "../src/replay/replay.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";

const SEED = new URL("./replays/f5afeb71-a9aa-4f2d-8cff-c126e1c55c3b.jsonl", import.meta.url).pathname;

export const FERNWOOD_PEOPLE: [email: string, title: string, team: string][] = [
  ["wade", "Founder", "Leadership"],
  ["priya", "Engineering lead", "Engineering"],
  ["maya", "Backend engineer", "Engineering"],
  ["omar", "Frontend engineer", "Engineering"],
  ["kim", "Platform engineer", "Engineering"],
  ["ana", "Senior backend engineer", "Engineering"],
  ["dev", "Growth lead", "Growth"],
  ["rita", "Account manager", "Growth"],
  ["leo", "Sales executive", "Growth"],
  ["nina", "Marketing manager", "Growth"],
  ["krishna", "Operations", "Operations"],
  ["jon", "IT and office", "Operations"],
  ["aisha", "People partner", "Operations"],
  ["lena", "Accountant, part time", "Finance"],
];

export async function seedFernwood(sql: postgres.Sql, company: string): Promise<{ report: Report; ids: Map<string, string> }> {
  const entries = readFileSync(SEED, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Entry);
  // Bike 1's uploads (their bytes and their names) aren't in the seed: a file question's value, an upload's id, is left out.
  const fileColumns = new Set<string>();
  for (const e of entries) for (const a of e.state?.apps ?? []) for (const sh of a.file.sheets) for (const c of sh.columns) if (c.type === "file") fileColumns.add(c.id);
  const strip = (v: unknown): void => {
    if (Array.isArray(v)) return v.forEach(strip);
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (o.values && typeof o.values === "object") for (const k of fileColumns) delete (o.values as Record<string, unknown>)[k];
    Object.values(o).forEach(strip);
  };
  for (const e of entries) if (e.args) strip(e.args);
  const report = await replay(sql, company, entries);
  const S = q(schemaFor(company));
  await sql.unsafe(`update ${S}.company set name = 'Fernwood Labs', currency = 'USD', time_zone = 'America/Chicago'`);
  // As Bike 1's seed: its apps are from before tutorials, so no card shows on them (kernel/tutorial.ts).
  await sql.unsafe(`update ${S}.apps set introduce = false`);
  for (const [who, title, team] of FERNWOOD_PEOPLE) await sql.unsafe(`update ${S}.people set title = $2, team = $3 where email = $1`, [`${who}@fernwood.dev`, title, team]);
  const ids = new Map((await sql.unsafe<{ id: string; email: string }[]>(`select id, email from ${S}.people`)).map((p) => [p.email.split("@")[0]!, p.id]));
  return { report, ids };
}
