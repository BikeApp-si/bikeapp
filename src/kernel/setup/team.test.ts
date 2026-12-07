import { afterAll, describe, expect, it } from "vitest";
import { connect } from "../../db.ts";
import { TEAM_TEMPLATE } from "../../lib/team-template.ts";
import { schemaFor } from "../../tables/apply.ts";
import { setupCompany } from "../company.ts";
import { eventsOf } from "../events.ts";
import { checkTeamCsv } from "../people.ts";
import { draftFromFile, draftFromReading, finishTeam, leadsTable, setupRoles, teamSummary, type TeamReading } from "./team.ts";

// Setup's team (Bike 1's server/kernel/setup/team.test.ts): the pure rules unchanged; Finish over Freewheel's own
// People, its Audit entry an event.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const WADE = "00000000-0000-4000-8000-0000000000d1";
const MAYA = "00000000-0000-4000-8000-0000000000d2";
const AT = new Date(Date.UTC(2026, 9, 28, 12));

let n = 0;
async function freshCompany(email = "wade@fernwood.dev") {
  const company = `t-setup-team-${++n}`;
  await sql.unsafe(`drop schema if exists ${schemaFor(company)} cascade`);
  await setupCompany(sql, company, [{ id: WADE, name: "Wade Wilson", email, admin: true }]);
  return company;
}
const peopleOf = (company: string) =>
  sql.unsafe<{ id: string; email: string; title: string | null; team: string | null; setup_role: string | null; manager: string | null; no_manager: string | null; start_date: string | null; admin: boolean }[]>(
    `select id, email, title, team, setup_role, manager, no_manager, to_char(start_date, 'YYYY-MM-DD') as start_date, admin from ${schemaFor(company)}.people`,
  );

const fromTemplate = () => draftFromFile(checkTeamCsv(TEAM_TEMPLATE), "team.csv");

describe("setup roles", () => {
  it("gives the 14 their roles by the fixed rules, title before reporting line", () => {
    const roles = Object.fromEntries(fromTemplate().people.map((p) => [p.name, p.role]));
    expect(roles).toMatchObject({ "Wade Wilson": "Founder", "Priya Nair": "Team lead", "Dev Kumar": "Team lead", Krishna: "Ops", "Jon Bell": "Ops", "Lena Ortiz": "Finance", "Maya Chen": "Member", "Aisha Khan": "Member" });
    expect(new Set(Object.values(roles)).size).toBe(5);
  });

  it("reads IT only in capitals", () => {
    const one = (title: string) => setupRoles([{ key: "a", name: "A", email: null, title, team: null, manager: "b" }])[0]!.role;
    expect(one("IT support")).toBe("Ops");
    expect(one("Head of it")).toBe("Member");
    expect(one("Office manager")).toBe("Ops");
    expect(one("Finance lead")).toBe("Finance");
  });
});

describe("2e's leads", () => {
  it("lists the founder and those who report to the founder, with the others who report to them", () => {
    const t = leadsTable(fromTemplate());
    expect(t.leads.map((l) => [l.name, l.title, l.reports, l.role])).toEqual([
      ["Wade Wilson", "Founder", 0, "Founder"],
      ["Priya Nair", "Engineering lead", 4, "Team lead"],
      ["Dev Kumar", "Growth lead", 3, "Team lead"],
      ["Krishna", "Operations", 2, "Ops"],
      ["Lena Ortiz", "Accountant, part time", 0, "Finance"],
    ]);
    expect(t.others).toBe(9);
  });
});

describe("prompt 8's team reading", () => {
  const SAID = "I'm the founder, wade@fernwood.dev. Priya leads engineering and Dev leads growth.";
  const reading: TeamReading = {
    people: [
      { name: "Wade Wilson", email: "wade@fernwood.dev", title: "Founder", manager: null, team: "Leadership" },
      // A guessed email: it isn't in what the admin wrote, so it counts as missing.
      { name: "Priya", email: "priya@fernwood.dev", title: "Engineering lead", manager: "Wade Wilson", team: "Engineering" },
      { name: "Dev", email: null, title: "Growth lead", manager: "wade@fernwood.dev", team: "Growth" },
      { name: "Sam", email: null, title: null, manager: "Zed", team: null },
    ],
    teams: ["Leadership", "Engineering", "Growth"],
    problems: [],
  };

  it("accepts an email only when the admin wrote it, and asks for the rest", () => {
    const d = draftFromReading(reading, SAID, [], null);
    expect(d.people.map((p) => [p.name, p.email, p.manager, p.role])).toEqual([
      ["Wade Wilson", "wade@fernwood.dev", null, "Founder"],
      ["Priya", null, "wade@fernwood.dev", "Member"],
      ["Dev", null, "wade@fernwood.dev", "Member"],
      ["Sam", null, null, "Member"],
    ]);
    expect(d.problems).toEqual(["What is Priya's work email?", "What is Dev's work email?", "What is Sam's work email?", "Sam's manager Zed isn't in the team, so I left it empty."]);
  });

  it("takes an email the file gives, with its start date", () => {
    const known = fromTemplate().people;
    const d = draftFromReading(reading, SAID + "\n" + TEAM_TEMPLATE, known, "team.xlsx");
    expect(d.people.find((p) => p.name === "Priya")).toMatchObject({ email: "priya@fernwood.dev", startDate: "2024-03-01" });
  });
});

describe("finishTeam", () => {
  it("saves everyone with an email, managers and roles, and the owner's own line", async () => {
    const company = await freshCompany();
    const r = await sql.begin((tx) => finishTeam(tx, company, WADE, fromTemplate(), AT));
    expect(r).toMatchObject({ added: 13, skipped: 1, leftOut: [], noManager: [] });
    const all = await peopleOf(company);
    const by = (e: string) => all.find((p) => p.email === `${e}@fernwood.dev`)!;
    expect(by("wade")).toMatchObject({ title: "Founder", team: "Leadership", setup_role: "Founder", manager: null, admin: true });
    expect(by("maya")).toMatchObject({ manager: by("priya").id, setup_role: "Member", start_date: "2024-06-10" });
    expect(by("krishna").setup_role).toBe("Ops");
    expect(await teamSummary(sql, company)).toEqual({ people: 14, teams: 5, roles: 5 });
    expect(await eventsOf(sql, company, { event: ["people.imported"] })).toHaveLength(1);
  });

  it("leaves out people with no email, and saves their reports with no manager", async () => {
    const company = await freshCompany();
    const reading: TeamReading = {
      people: [
        { name: "Wade Wilson", email: "wade@fernwood.dev", title: "Founder", manager: null, team: null },
        { name: "Priya", email: null, title: "Engineering lead", manager: "Wade Wilson", team: null },
        { name: "Maya", email: "maya@fernwood.dev", title: "Backend engineer", manager: "Priya", team: null },
      ],
      teams: [],
      problems: [],
    };
    const d = draftFromReading(reading, "wade@fernwood.dev maya@fernwood.dev", [], null);
    const r = await sql.begin((tx) => finishTeam(tx, company, WADE, d, AT));
    expect(r).toMatchObject({ added: 1, leftOut: ["Priya"], noManager: ["Maya"] });
    const maya = (await peopleOf(company)).find((p) => p.email === "maya@fernwood.dev");
    expect(maya).toMatchObject({ manager: null, no_manager: null });
  });

  it("is for admins only", async () => {
    const company = await freshCompany("owner@x.dev");
    await sql.unsafe(`insert into ${schemaFor(company)}.people (id, name, email) values ($1, 'Maya', 'maya@x.dev')`, [MAYA]);
    await expect(sql.begin((tx) => finishTeam(tx, company, MAYA, fromTemplate(), AT))).rejects.toThrow("Only admins");
  });
});
