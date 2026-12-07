// People (7f, 7g), from Bike 1's directory.ts: everyone in the company sees the list. Adding people is for admins;
// it sends no email and gives no roles (they sign in with an email code when they're ready). People aren't app rows,
// so adding them leaves an event for the Audit log, not a change set.
import { rolesOf } from "./access.ts";
import { canAtAll, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { logEvent } from "./events.ts";
import { checkNewPerson, checkTeamCsv, importPeople, type Imported, type NewPerson } from "./people.ts";
import { q } from "../tables/ddl.ts";

export type PersonRow = {
  id: string;
  name: string;
  email: string;
  title: string | null;
  team: string | null;
  manager: { id: string; name: string } | null;
  noManager: boolean; // the import named a manager who isn't in People
  startDate: string | null;
  isAdmin: boolean;
};

type Stored = { id: string; name: string; email: string; title: string | null; team: string | null; manager: string | null; no_manager: string | null; start_date: string | null; admin: boolean };

// Everyone, in the order they were added: the founder, then the team as the file listed it.
export async function listPeople(call: Call, opts: { search?: string; team?: string } = {}): Promise<PersonRow[]> {
  const all = await call.tx.unsafe<Stored[]>(
    `select id, name, email, title, team, manager, no_manager, to_char(start_date, 'YYYY-MM-DD') as start_date, admin from ${q(call.setup.schema)}.people order by seq`,
  );
  const byId = new Map(all.map((p) => [p.id, p]));
  const s = opts.search?.trim().toLowerCase();
  return all
    .filter((p) => !opts.team || p.team === opts.team)
    .filter((p) => !s || [p.name, p.email, p.title ?? "", p.team ?? ""].some((v) => v.toLowerCase().includes(s)))
    .map((p) => {
      const m = p.manager ? byId.get(p.manager) : undefined;
      return {
        id: p.id,
        name: p.name,
        email: p.email,
        title: p.title,
        team: p.team,
        manager: m ? { id: m.id, name: m.name } : null,
        noManager: !m && !!p.no_manager,
        startDate: p.start_date,
        isAdmin: p.admin,
      };
    });
}

export async function teamsOf(call: Call): Promise<string[]> {
  const rows = await call.tx.unsafe<{ team: string | null }[]>(`select distinct team from ${q(call.setup.schema)}.people`);
  return rows.map((r) => r.team).filter((t): t is string => !!t).sort();
}

// The roles a person holds, as "Requesters in Spend", in the sidebar's order (7g). Only in apps the one asking can
// see: an employee never learns of an app hidden from them through someone's roles.
export async function rolesHeld(call: Call, personId: string): Promise<string[]> {
  const hasReports = [...call.setup.people.values()].some((p) => p.manager === personId);
  const viewerIsAdmin = !!call.setup.people.get(call.ctx.person)?.admin;
  const out: string[] = [];
  for (const app of call.setup.apps) {
    if (!viewerIsAdmin) {
      let sees = false;
      for (const sheet of app.file.sheets) if ((sees = await canAtAll(call, app, sheet, "see"))) break;
      if (!sees) continue;
    }
    for (const r of await rolesOf(call.tx, call.setup, app, personId)) {
      // A role everyone holds is listed only when it gives this person something of their own: adding rows, or
      // (scoped to a team) people under them.
      if (r.members.kind === "everyone" && !r.can.includes("add") && !(r.scope === "team" && hasReports)) continue;
      out.push(`${r.name} in ${app.file.name}`);
    }
  }
  return out;
}

function mustBeAdmin(call: Call) {
  if (!call.setup.people.get(call.ctx.person)?.admin) throw new KernelError("Only admins can do that.");
}

export async function addPerson(call: Call, input: NewPerson): Promise<{ id: string }> {
  mustBeAdmin(call);
  const errors = Object.values(checkNewPerson(input));
  if (errors[0]) throw new KernelError(errors[0], errors);
  const s = q(call.setup.schema);
  const email = input.email.trim().toLowerCase();
  const [taken] = await call.tx.unsafe(`select 1 from ${s}.people where lower(email) = $1`, [email]);
  if (taken) throw new KernelError("Someone in People already has that email.");
  if (input.managerId) {
    const [m] = await call.tx.unsafe(`select 1 from ${s}.people where id = $1`, [input.managerId]);
    if (!m) throw new KernelError("The manager must be someone in People.");
  }
  const name = input.name.trim();
  const [p] = await call.tx.unsafe<{ id: string }[]>(
    `insert into ${s}.people (name, email, title, team, manager, start_date) values ($1, $2, $3, $4, $5, $6) returning id`,
    [name, email, input.title?.trim() || null, input.team?.trim() || null, input.managerId || null, input.startDate || null],
  );
  await logEvent(call.tx, call.ctx.company, { at: call.ctx.now ?? new Date(), who: call.ctx.person, agent: call.ctx.agent ?? null, event: "person.added", details: { person: email, name } });
  return { id: p!.id };
}

// Import CSV on 7f: the team CSV rules, all or nothing. A file with problems or questions saves nobody.
export async function importPeopleCsv(call: Call, file: { name: string; text: string }): Promise<Imported> {
  mustBeAdmin(call);
  const check = checkTeamCsv(file.text);
  const blocking = [...check.problems, ...check.questions];
  if (blocking.length) throw new KernelError(blocking[0]!, blocking);
  if (!check.rows.length) throw new KernelError("The file has nobody in it.");
  return importPeople(call.tx, call.ctx.company, call.ctx.person, check.rows, file.name, call.ctx.now);
}
