// Rules that copy values into another row, as an agent ran them on Dec 10:
// - "update that person with the found LinkedIn, email and phone" blanked the email and phone it hadn't found;
// - "start a deal at Target" was refused ("Stage changes by moving the row to a step"), so the move that set it off
//   was refused too.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { write, type Ctx } from "./write.ts";
import { asPerson, listRows } from "./reads.ts";

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-rules-copy";
const S = schemaFor(C);
const ADA = "00000000-0000-4000-8000-0000000000c1";
const as: Ctx = { company: C, person: ADA, way: "mcp", today: "2026-12-10" };
const rule = (id: string, r: Omit<Rule, "id" | "text" | "reading" | "enabled">): Rule => ({ id, text: id, reading: { when: "w", then: "t" }, enabled: true, ...r });

const file: CapabilityFile = {
  name: "Leads",
  icon: "search",
  sheets: [
    { id: "people", name: "People", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text", required: true }, { id: "email", name: "Email", type: "email" }, { id: "phone", name: "Phone", type: "phone" }, { id: "linkedin", name: "LinkedIn", type: "url" }, { id: "note", name: "Note", type: "text" }] },
    {
      id: "fixes",
      name: "Fixes",
      kind: "list",
      titleColumn: "summary",
      columns: [
        { id: "summary", name: "Summary", type: "text", required: true },
        { id: "person", name: "Person", type: "link", link: { sheet: "people" } },
        { id: "found_email", name: "Found email", type: "email" },
        { id: "found_phone", name: "Found phone", type: "phone" },
        { id: "found_linkedin", name: "Found LinkedIn", type: "url" },
        { id: "kind", name: "Kind", type: "choice", options: [{ id: "job_post", name: "Job post" }, { id: "site_visit", name: "Site visit" }] },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "new", name: "New", start: true }, { id: "found", name: "Found" }, { id: "done", name: "Done", end: "final", button: "Done" }],
    },
    { id: "deals", name: "Deals", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Deal", type: "text", required: true }, { id: "source", name: "Source", type: "text" }, { id: "company", name: "Company", type: "link", link: { sheet: "companies" } }, { id: "stage", name: "Stage", type: "step" }], steps: [{ id: "lead", name: "Lead", start: true }, { id: "target", name: "Target" }, { id: "won", name: "Won", end: "final", button: "Won" }] },
    { id: "companies", name: "Companies", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Company", type: "text", required: true }] },
    { id: "goals", name: "Goals", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Goal", type: "text", required: true }, { id: "deadline", name: "Deadline", type: "date" }, { id: "days_left", name: "Days left", type: "computed", result: "days", expr: { op: "days_until", args: [{ col: "deadline" }] } }] },
    { id: "weeks", name: "Weeks", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Week", type: "text", required: true }, { id: "goal", name: "Goal", type: "link", link: { sheet: "goals" } }, { id: "days_left", name: "Days left", type: "computed", result: "days", expr: { col: "days_left", via: "goal" } }] },
  ],
  roles: [{ id: "all", name: "Everyone", members: { kind: "people", people: [ADA] }, can: ["see", "add", "edit", "delete", "move_steps", "customize"], scope: "all" }],
  rules: [
    rule("copy_found", {
      trigger: { kind: "enters_step", sheet: "fixes", step: "found" },
      actions: [{ kind: "update_row_in", target: { sheet: "people" }, via: "person", map: { email: { col: "found_email" }, phone: { col: "found_phone" }, linkedin: { col: "found_linkedin" }, note: null } }],
    }),
    rule("start_deal", { trigger: { kind: "enters_step", sheet: "fixes", step: "done" }, actions: [{ kind: "create_row_in", target: { sheet: "companies" }, map: { name: { col: "summary" } } }, { kind: "create_row_in", target: { sheet: "deals" }, map: { name: { col: "summary" }, source: { col: "kind" }, stage: "target" } }] }),
  ],
  later: [],
} as unknown as CapabilityFile;

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [{ id: ADA, name: "Ada Admin", email: "ada@copy.example", admin: true }]);
  await installApp(sql, C, { key: "leads", id: "leads", file });
});
afterAll(() => sql.end());

const row = async (sheet: string, id: string) => (await sql.unsafe(`select * from ${S}.leads__${sheet} where __id = $1`, [id]))[0]!;

describe("rules that copy values into another row", () => {
  it("copy only what was found: an empty found value never blanks one the person has; a rule's own \"empty\" still clears", async () => {
    const p = await write(sql, as, [{ kind: "add", app: "leads", sheet: "people", values: { name: "Test Person", email: "test@example.com", phone: "+91 98450 12345", note: "met at event" } }]);
    const person = p.rows[0]!;
    const f = await write(sql, as, [{ kind: "add", app: "leads", sheet: "fixes", values: { summary: "Find LinkedIn", person, found_linkedin: "https://www.linkedin.com/in/test-person/" } }]);
    await write(sql, as, [{ kind: "move", app: "leads", sheet: "fixes", row: f.rows[0]!, step: "found" }]);
    expect(await row("people", person)).toMatchObject({ email: "test@example.com", phone: "+91 98450 12345", linkedin: "https://www.linkedin.com/in/test-person/", note: null });
  });

  it("a rule that starts a row at a step starts it there, and the move that set it off goes through", async () => {
    const f = await write(sql, as, [{ kind: "add", app: "leads", sheet: "fixes", values: { summary: "Signal Co", kind: "job_post" } }]);
    await write(sql, as, [{ kind: "move", app: "leads", sheet: "fixes", row: f.rows[0]!, step: "found" }]);
    await write(sql, as, [{ kind: "move", app: "leads", sheet: "fixes", row: f.rows[0]!, step: "done" }]);
    expect((await row("fixes", f.rows[0]!)).status).toBe("done");
    // A choice copied into a text question is written as its name.
    expect(await sql.unsafe(`select name, source, stage from ${S}.leads__deals`)).toEqual([{ name: "Signal Co", source: "Job post", stage: "target" }]);
    // "Start a company, then a deal for that company": the deal links to the company the rule just started.
    const [co] = await sql.unsafe(`select __id from ${S}.leads__companies where name = 'Signal Co'`);
    expect((await sql.unsafe(`select company from ${S}.leads__deals`))[0]!.company).toBe(co!.__id);
  });
});

describe("a column read through a link from one worked out when read", () => {
  it("a week's Days left reads its goal's, which uses today (Dec 10: it was empty)", async () => {
    const g = await write(sql, as, [{ kind: "add", app: "leads", sheet: "goals", values: { name: "Q1", deadline: "2027-02-16" } }]);
    await write(sql, as, [{ kind: "add", app: "leads", sheet: "weeks", values: { name: "Week of Dec 7", goal: g.rows[0]! } }]);
    const weeks = await asPerson(sql, C, ADA, new Date("2026-12-10T06:00:00Z"), (call) => listRows(call, "leads", "weeks"));
    expect(weeks[0]!.data.days_left).toBe(68);
  });
});
