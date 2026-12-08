// What changed this week and the Ontology's versions (0.5, M34), on a copy of Fernwood (Bike 1's fernwood-34) with
// three Ontology versions written without the AI (Bike 1's seed/ontology-versions.ts): version 1 (Oct 14) read five
// apps, before Customer contracts; version 2 (Oct 21) read six, Hiring and Customer contracts a version back;
// version 3 (today, 9:00 am) reads them as they are, so the page is current and asks for nothing.
// Bike 1 also ran seedHistory here; its rows come in on Oct 12 and Oct 26–27, outside the weeks the flows read.
import type postgres from "postgres";
import { saveCoherence, coherenceHash } from "../../src/kernel/coherence.ts";
import { hashOf, ontologyInput, readOf, saveOntology, type OntologyRead, type OntologyWritten } from "../../src/kernel/ontology.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { fernwood, type Seed } from "../seed.ts";

const PEOPLE = "People is the single source of truth for the organisation: 14 employees across 5 teams, each with a reporting line. Every app uses it to decide who owns a piece of work and who can see it.";
const SPEND = "Spend records expenses and purchases as they move from Submitted to Paid; each person sees their own, and Lena sees all of them. Time off holds requests, balances and holidays.";
const SENTENCES: Record<string, string> = {
  Hiring: "Openings, candidates and interviews. Priya and Dev move their candidates from Applied to Hired; anyone can refer a candidate.",
  Onboarding: "A first-week plan for every new starter, with tasks for IT, the manager and a buddy.",
  "Time off": "Requests, balances and holidays. Each person sees their own; managers see their team.",
  Spend: "Expenses and purchases from Submitted to Paid. Each person sees their own; Lena sees all.",
  "Tools and budgets": "Every software seat and vendor budget, with renewal dates.",
  "Customer contracts": "Contracts from Draft to Renewed or Ended. Owners see their own; Wade and Krishna see all.",
};

function written(apps: string[], paragraphs: string[], first = false): OntologyWritten {
  const lower = apps.map((a) => a.toLowerCase());
  return {
    intro: `Fernwood is a 14-person software company. It runs ${apps.length} apps on Bike: ${lower.slice(0, -1).join(", ")} and ${lower.at(-1)}.`,
    paragraphs,
    sentences: Object.fromEntries(apps.map((a) => [a, first && a === "Hiring" ? "Openings and candidates. Priya and Dev move their candidates from Applied to Hired." : (SENTENCES[a] ?? `${a}.`)])),
    phrases: { "Hiring > Onboarding": "when someone is hired, their first week is planned" },
    worth: [],
  };
}

// Today at 9:00 am in Chicago (Fernwood's time zone), whatever today is.
function todayAtNine(): Date {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  const guess = new Date(`${parts.year}-${parts.month}-${parts.day}T09:00:00Z`);
  const local = new Date(guess.toLocaleString("en-US", { timeZone: "America/Chicago" }));
  const utc = new Date(guess.toLocaleString("en-US", { timeZone: "UTC" }));
  return new Date(guess.getTime() + (utc.getTime() - local.getTime()));
}

async function ontologyVersions(sql: postgres.Sql, company: string) {
  const [wade] = await sql.unsafe<{ id: string }[]>(`select id from ${q(schemaFor(company))}.people where email = 'wade@fernwood.dev'`);
  const at = (d: Date) => ({ company, person: wade!.id, now: d });
  const nine = todayAtNine();
  const input = await ontologyInput(sql, at(nine));
  const now = readOf(input);
  const back = (r: OntologyRead): OntologyRead => (r.name === "Hiring" || r.name === "Customer contracts" ? { ...r, version: Math.max(1, r.version - 1) } : r);
  const six = now.map(back);
  const five = six.filter((r) => r.name !== "Customer contracts");
  const names = (rs: OntologyRead[]) => rs.map((r) => r.name);
  const hiring = "The employee lifecycle starts in Hiring, which holds openings and candidates. When a candidate is marked Hired, Onboarding starts a first-week plan for them, with tasks for IT, the manager and a buddy.";
  const contracts = "On the revenue side, Customer contracts tracks customer agreements from Draft to Renewed or Ended. Account owners see only their own contracts; Wade and Krishna see every one.";
  await saveOntology(sql, at(new Date("2026-10-14T21:10:00Z")), "seed-1", written(names(five), [PEOPLE, hiring, SPEND], true), five);
  await saveOntology(sql, at(new Date("2026-10-21T16:45:00Z")), "seed-2", written(names(six), [PEOPLE, hiring, SPEND, contracts]), six);
  const interviews = hiring.replace("openings and candidates", "openings, candidates and interviews");
  await saveOntology(sql, at(nine), hashOf(input), written(names(now), [PEOPLE, interviews, SPEND, contracts]), now);
  await saveCoherence(sql, at(nine), coherenceHash(input), []);
}

// Wade made every app, as in Bike 1's seed: the replay saves the apps' versions without who saved them, and the
// Ontology names an app's owner from who saved its version 1.
async function madeByWade(sql: postgres.Sql, company: string) {
  const S = q(schemaFor(company));
  await sql.unsafe(`update ${S}.app_versions set created_by = (select id from ${S}.people where email = 'wade@fernwood.dev') where created_by is null`);
}

export default {
  "fernwood-34": async (sql, address) => {
    await fernwood(sql, address);
    await madeByWade(sql, address);
    await ontologyVersions(sql, address);
  },
} satisfies Record<string, Seed>;
