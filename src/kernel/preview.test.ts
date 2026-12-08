import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { installApp, setupCompany } from "./company.ts";
import { previewRule } from "./preview.ts";
import { importRows, write, type Ctx } from "./write.ts";

// What a rule would have done on the last 90 days, before it is saved (Bike 1's preview tests): replayed by the
// kernel over the rows and change sets, writing nothing; admins only.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-preview";
const ADA = "00000000-0000-4000-8000-0000000000c1";
const MAYA = "00000000-0000-4000-8000-0000000000c2";
const RITA = "00000000-0000-4000-8000-0000000000c3";
const PRIYA = "00000000-0000-4000-8000-0000000000c4";
const NOW = new Date("2026-10-27T15:00:00Z");
const at = (person: string, now: Date): Ctx => ({ company: COMPANY, person, way: "screen", today: now.toISOString().slice(0, 10), now });

const file: CapabilityFile = {
  name: "Customer contracts",
  icon: "file",
  sheets: [
    {
      id: "contracts",
      name: "Contracts",
      kind: "list",
      titleColumn: "customer",
      row: { one: "contract", many: "contracts" },
      columns: [
        { id: "customer", name: "Customer", type: "text", required: true },
        { id: "value", name: "Value a year", type: "money" },
        { id: "notice_date", name: "Notice date", type: "date" },
        { id: "owner", name: "Owner", type: "person" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "draft", name: "Draft", start: true }, { id: "active", name: "Active" }, { id: "due", name: "Renewal due" }, { id: "renewed", name: "Renewed", end: "final" }],
    },
  ],
  roles: [{ id: "all", name: "All", members: { kind: "everyone" }, can: ["see", "add", "move_steps"], scope: "all" }],
  rules: [],
  later: [],
};

const rule = (r: Omit<Rule, "id" | "text" | "reading" | "enabled">): Rule => ({ id: "new", text: "t", reading: { when: "w", then: "t" }, enabled: true, ...r });
const preview = (r: Rule, who = ADA) => previewRule(sql, at(who, NOW), "contracts", r);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ADA, name: "Ada Admin", email: "ada@p.example", admin: true },
    { id: MAYA, name: "Maya Chen", email: "maya@p.example" },
    { id: RITA, name: "Rita Gomez", email: "rita@p.example" },
    { id: PRIYA, name: "Priya Nair", email: "priya@p.example" },
  ]);
  await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file });
  const { rows } = await importRows(sql, at(ADA, new Date("2026-07-01T12:00:00Z")), "contracts", "contracts", [
    { values: { customer: "Northwind", value: 3_840_000, notice_date: "2026-10-15", owner: RITA, status: "active" } },
    { values: { customer: "Orbit Health", value: 1_440_000, notice_date: "2026-12-10", owner: RITA, status: "active" } },
    { values: { customer: "Brightline", value: 5_760_000, notice_date: "2026-11-04", owner: PRIYA, status: "active" } },
    { values: { customer: "Old one", value: 100_000, notice_date: "2026-03-01", owner: PRIYA, status: "active" } },
  ]);
  await write(sql, at(ADA, new Date("2026-10-22T15:00:00Z")), [{ kind: "move", app: "contracts", sheet: "contracts", row: rows[0]!, step: "due" }]);
});

describe("previewRule", () => {
  it("replays a date rule over the last 90 days and says what it would have done, writing nothing", async () => {
    const s = q(schemaFor(COMPANY));
    const counts = async () => (await sql.unsafe(`select (select count(*) from ${s}."contracts__contracts")::int as r, (select count(*) from ${s}.change_sets)::int as c, (select count(*) from ${s}.waits)::int as w`))[0];
    const before = await counts();
    const p = await preview(rule({ trigger: { kind: "date_reached", sheet: "contracts", date: "notice_date", offsetDays: -60 }, actions: [{ kind: "ask_person", column: "owner", step: "due" }] }));
    // Northwind Aug 16, Brightline Sep 5, Orbit Oct 11; the old one (Jan 1) is outside the 90 days.
    expect(p.items.map((i) => [i.title, i.on, i.did])).toEqual([
      ["Northwind", "2026-08-16", ["ask Rita Gomez at Renewal due"]],
      ["Brightline", "2026-09-05", ["ask Priya Nair at Renewal due"]],
      ["Orbit Health", "2026-10-11", ["ask Rita Gomez at Renewal due"]],
    ]);
    expect(p.summary).toBe("On your last 90 days, this rule would have moved 3 contracts to Renewal due for someone to act on.");
    expect(await counts()).toEqual(before);
  });

  it("applies the condition, and reads moves from the change sets", async () => {
    const p = await preview(rule({ trigger: { kind: "enters_step", sheet: "contracts", step: "due" }, condition: { op: "gt", args: [{ col: "value" }, 3_000_000] }, actions: [{ kind: "notify", people: [ADA], message: "m" }] }));
    expect(p.items.map((i) => [i.title, i.on])).toEqual([["Northwind", "2026-10-22"]]);
    expect(p.summary).toBe("On your last 90 days, this rule would have sent a reminder about 1 contract.");
  });

  it("says when it wouldn't have run, refuses a rule that isn't valid, and is for admins only", async () => {
    expect((await preview(rule({ trigger: { kind: "row_created", sheet: "contracts" }, actions: [{ kind: "move_to_step", step: "active" }] }))).summary).toBe("On your last 90 days, this rule wouldn't have run.");
    await expect(preview(rule({ trigger: { kind: "row_created", sheet: "ghost" }, actions: [{ kind: "move_to_step", step: "active" }] }))).rejects.toThrow("That rule isn't valid.");
    await expect(preview(rule({ trigger: { kind: "row_created", sheet: "contracts" }, actions: [{ kind: "move_to_step", step: "active" }] }), MAYA)).rejects.toThrow(/Only admins/);
  });
});
