import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import type { Call } from "./call.ts";
import { installApp, setupCompany } from "./company.ts";
import { eventsOf } from "./events.ts";
import { checkNewPerson } from "./people.ts";
import { addPerson, importPeopleCsv, listPeople, rolesHeld } from "./people-list.ts";
import { asPerson } from "./reads.ts";

// People (Bike 1's directory.test.ts): Ada (admin) manages Priya and Rita; Priya manages Maya and Omar.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-people-list";
const id = {
  ada: "00000000-0000-4000-8000-0000000000d1",
  priya: "00000000-0000-4000-8000-0000000000d2",
  rita: "00000000-0000-4000-8000-0000000000d3",
  maya: "00000000-0000-4000-8000-0000000000d4",
  omar: "00000000-0000-4000-8000-0000000000d5",
};
type Name = keyof typeof id;
const as = <T,>(n: Name, fn: (call: Call) => Promise<T>) => asPerson(sql, COMPANY, id[n], new Date(Date.UTC(2026, 10, 1, 9)), fn);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: id.ada, name: "Ada Admin", email: "ada@example.dev", admin: true },
    { id: id.priya, name: "Priya Nair", email: "priya@example.dev", manager: id.ada },
    { id: id.rita, name: "Rita Gomez", email: "rita@example.dev", manager: id.ada },
    { id: id.maya, name: "Maya Chen", email: "maya@example.dev", manager: id.priya },
    { id: id.omar, name: "Omar Ali", email: "omar@example.dev", manager: id.priya },
  ]);
});

const file = (manager: string): CapabilityFile => ({
  name: "Spend",
  icon: "wallet",
  sheets: [
    {
      id: "expenses",
      name: "Expenses",
      kind: "list",
      titleColumn: "what",
      columns: [
        { id: "what", name: "What for", type: "text", required: true },
        { id: "who", name: "Who", type: "person", default: { kind: "creator" } },
      ],
    },
  ],
  roles: [
    { id: "finance", name: "Finance", members: { kind: "people", people: [manager] }, can: ["see"], scope: "all" },
    { id: "requesters", name: "Requesters", members: { kind: "everyone" }, can: ["see", "add"], scope: "own", scopeColumns: { expenses: { column: "who" } } },
  ],
  rules: [],
  later: [],
});

describe("People", () => {
  it("lists everyone with their manager, and searches and filters by team", async () => {
    await sql.unsafe(`update ${schemaFor(COMPANY)}.people set team = 'Engineering' where id = $1`, [id.maya]);
    const all = await as("maya", (c) => listPeople(c));
    expect(all.map((p) => p.name)).toEqual(["Ada Admin", "Priya Nair", "Rita Gomez", "Maya Chen", "Omar Ali"]);
    expect(all.find((p) => p.name === "Maya Chen")?.manager?.name).toBe("Priya Nair");
    expect((await as("maya", (c) => listPeople(c, { search: "GOMEZ" }))).map((p) => p.name)).toEqual(["Rita Gomez"]);
    expect((await as("maya", (c) => listPeople(c, { team: "Engineering" }))).map((p) => p.name)).toEqual(["Maya Chen"]);
  });

  it("names the roles a person holds in each app", async () => {
    await installApp(sql, COMPANY, { key: "spend", id: "spend", file: file(id.rita) }, id.ada);
    expect(await as("ada", (c) => rolesHeld(c, id.rita))).toEqual(["Finance in Spend", "Requesters in Spend"]);
    expect(await as("ada", (c) => rolesHeld(c, id.maya))).toEqual(["Requesters in Spend"]);
  });

  it("adds a person as an admin, with an Audit entry and no roles", async () => {
    const { id: leoId } = await as("ada", (c) => addPerson(c, { name: "Leo Grant", email: "Leo@Example.dev", title: "Sales executive", managerId: id.rita, startDate: "2026-11-10" }));
    const leo = (await as("ada", (c) => listPeople(c))).find((p) => p.id === leoId)!;
    expect(leo).toMatchObject({ email: "leo@example.dev", manager: { name: "Rita Gomez" }, startDate: "2026-11-10", isAdmin: false });
    const entry = (await eventsOf(sql, COMPANY, { event: ["person.added"] })).at(-1);
    expect(entry?.details).toEqual({ person: "leo@example.dev", name: "Leo Grant" });
    expect(entry?.who).toBe(id.ada);
    expect(await as("ada", (c) => rolesHeld(c, leoId))).toEqual(["Requesters in Spend"]); // only the role everyone has
  });

  it("refuses a duplicate email, a bad date, and anyone who isn't an admin", async () => {
    await expect(as("ada", (c) => addPerson(c, { name: "Leo Again", email: "leo@example.dev" }))).rejects.toThrow(/already has that email/);
    await expect(as("ada", (c) => addPerson(c, { name: "Kim", email: "kim@example.dev", startDate: "2026-02-30" }))).rejects.toThrow(/real date/);
    await expect(as("maya", (c) => addPerson(c, { name: "Kim", email: "kim@example.dev" }))).rejects.toThrow(/Only admins/);
    expect(checkNewPerson({ name: "", email: "nope" })).toEqual({ name: "Full name is needed.", email: "That isn't an email address." });
  });

  it("imports a team CSV all or nothing", async () => {
    const bad = "Full name,Work email\nNina Park,nina@example.dev\nJon Bell,not-an-email\n";
    await expect(as("ada", (c) => importPeopleCsv(c, { name: "team.csv", text: bad }))).rejects.toThrow(/isn't an email/);
    expect((await as("ada", (c) => listPeople(c, { search: "nina" }))).length).toBe(0);
    const good = "Full name,Work email,Job title,Team,Manager email\nNina Park,nina@example.dev,Marketing manager,Growth,leo@example.dev\n";
    expect(await as("ada", (c) => importPeopleCsv(c, { name: "team.csv", text: good }))).toEqual({ added: 1, skipped: 0, flagged: 0 });
    expect((await as("ada", (c) => listPeople(c, { search: "nina" })))[0]?.manager?.name).toBe("Leo Grant");
  });
});
