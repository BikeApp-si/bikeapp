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
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "new", name: "New", start: true }, { id: "found", name: "Found" }, { id: "done", name: "Done", end: "final", button: "Done" }],
    },
    { id: "deals", name: "Deals", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Deal", type: "text", required: true }, { id: "stage", name: "Stage", type: "step" }], steps: [{ id: "lead", name: "Lead", start: true }, { id: "target", name: "Target" }, { id: "won", name: "Won", end: "final", button: "Won" }] },
  ],
  roles: [{ id: "all", name: "Everyone", members: { kind: "people", people: [ADA] }, can: ["see", "add", "edit", "delete", "move_steps", "customize"], scope: "all" }],
  rules: [
    rule("copy_found", {
      trigger: { kind: "enters_step", sheet: "fixes", step: "found" },
      actions: [{ kind: "update_row_in", target: { sheet: "people" }, via: "person", map: { email: { col: "found_email" }, phone: { col: "found_phone" }, linkedin: { col: "found_linkedin" }, note: null } }],
    }),
    rule("start_deal", { trigger: { kind: "enters_step", sheet: "fixes", step: "done" }, actions: [{ kind: "create_row_in", target: { sheet: "deals" }, map: { name: { col: "summary" }, stage: "target" } }] }),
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
    const f = await write(sql, as, [{ kind: "add", app: "leads", sheet: "fixes", values: { summary: "Signal Co" } }]);
    await write(sql, as, [{ kind: "move", app: "leads", sheet: "fixes", row: f.rows[0]!, step: "found" }]);
    await write(sql, as, [{ kind: "move", app: "leads", sheet: "fixes", row: f.rows[0]!, step: "done" }]);
    expect((await row("fixes", f.rows[0]!)).status).toBe("done");
    expect(await sql.unsafe(`select name, stage from ${S}.leads__deals`)).toEqual([{ name: "Signal Co", stage: "target" }]);
  });
});
