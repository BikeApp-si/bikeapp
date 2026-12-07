import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { validateFile } from "../appfile/validate.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import type { DigestMail } from "./digest.ts";
import { runRepeats } from "./repeats.ts";
import { write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/digest.test.ts (N3): a rule that repeats every day sends one digest email at its
// hour, listing the rows its condition holds for, each person only the rows they may see, and nothing on a day with
// none. Waits end at an end step. (Turning a rule off in Customize comes with Customize, F11.)

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-digest";
const S = schemaFor(C);
const ID = {
  ada: "00000000-0000-4000-8000-0000000000f1",
  maya: "00000000-0000-4000-8000-0000000000f2",
  rita: "00000000-0000-4000-8000-0000000000f3",
  omar: "00000000-0000-4000-8000-0000000000f4",
};
const SAVED = new Date("2026-11-08T16:00:00Z"); // Nov 8 in Chicago
const at = (day: string, hour: number) => new Date(`${day}T${String(hour + 6).padStart(2, "0")}:00:00Z`); // Chicago time
const tick = (day: string, hour: number) => runRepeats(sql, C, at(day, hour));
const digests = async () => [...(await sql.unsafe<{ person: string; payload: DigestMail }[]>(`select person, payload from ${S}.outbox where kind = 'digest'`))];
const as = (who: keyof typeof ID): Ctx => ({ company: C, person: ID[who], way: "screen", today: "2026-11-08", now: SAVED });

const digest = (people: string[]): Rule => ({
  id: "due",
  text: "Every morning at 7, email Ada and Maya the open deals whose next action is today or earlier.",
  reading: { when: "Every day at 7:00", then: "Email the deals due" },
  trigger: { kind: "repeats", sheet: "deals", every: { unit: "day" }, hour: 7 },
  condition: { op: "and", args: [{ op: "lte", args: [{ col: "next" }, { ref: "today" }] }, { op: "ne", args: [{ col: "status" }, "won"] }] },
  actions: [{ kind: "digest", people, columns: ["owner", "next", "status"], title: "Deals due" }],
  enabled: true,
});

const deals = (rules: Rule[], admin: string): CapabilityFile => ({
  name: "Deals",
  icon: "briefcase",
  sheets: [
    {
      id: "deals",
      name: "Deals",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Deal", type: "text", required: true },
        { id: "owner", name: "Owner", type: "person", required: true, default: { kind: "creator" } },
        { id: "next", name: "Next action", type: "date" },
        { id: "chase", name: "Chased by", type: "person" },
        { id: "note", name: "Note", type: "text" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "open", name: "Open", start: true }, { id: "won", name: "Won", end: "final" }],
    },
  ],
  roles: [
    { id: "sales_lead", name: "Sales lead", members: { kind: "people", people: [admin] }, can: ["see", "add", "edit", "delete", "move_steps", "customize"], scope: "all" },
    { id: "sales", name: "Sales", members: { kind: "people", people: [] }, can: ["see", "add", "edit", "move_steps"], scope: "own", scopeColumns: { deals: { column: "owner" } } },
  ],
  rules: [
    {
      id: "chase",
      text: "When a deal is added, ask whoever chases it for a note.",
      reading: { when: "a deal is added", then: "ask Chased by for a note" },
      trigger: { kind: "row_created", sheet: "deals" },
      actions: [{ kind: "ask_person", column: "chase", until: "note", label: "Add a note" }],
      enabled: true,
    },
    ...rules,
  ],
  later: [],
});

const rowIds: Record<string, string> = {};
beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(
    sql,
    C,
    [
      { id: ID.ada, name: "Ada Admin", email: "ada@digest.example", admin: true },
      { id: ID.maya, name: "Maya Chen", email: "maya@digest.example" },
      { id: ID.rita, name: "Rita Gomez", email: "rita@digest.example" },
      { id: ID.omar, name: "Omar Haddad", email: "omar@digest.example" },
    ],
    { timeZone: "America/Chicago" },
  );
  const file = deals([digest([ID.ada, ID.maya, ID.rita])], ID.ada);
  file.roles[1]!.members = { kind: "people", people: [ID.maya] };
  await installApp(sql, C, { key: "deals", id: "deals", file }, ID.ada, SAVED);
  const add = async (who: "ada" | "maya", name: string, next: string) => {
    const w = await write(sql, as(who), [{ kind: "add", app: "deals", sheet: "deals", values: { name, next, chase: ID.omar } }]);
    rowIds[name] = w.rows[0]!;
  };
  await add("ada", "Northwind renewal", "2026-12-01");
  await add("maya", "Kova pilot", "2026-12-07");
  await add("ada", "Lumen", "2026-12-20");
});

describe("a digest", () => {
  const errors = (rule: Rule) => {
    const r = validateFile(deals([rule], ID.ada), { people: new Set(Object.values(ID)) } as never);
    return r.ok ? [] : r.errors;
  };

  it("is checked: only a rule that repeats every day sends one, and it does nothing else", () => {
    const weekly = { ...digest([ID.ada]), trigger: { kind: "repeats", sheet: "deals", every: { unit: "week", weekday: 1 } } } as Rule;
    expect(errors(weekly)).toEqual([expect.stringMatching(/only a rule that repeats every day can/)]);
    const two = { ...digest([ID.ada]), actions: [...digest([ID.ada]).actions, { kind: "notify", people: [ID.ada], message: "Hi" }] } as Rule;
    expect(errors(two)).toEqual([expect.stringMatching(/so it does nothing else/)]);
    expect(errors(digest([ID.ada]))).toEqual([]);
  });

  it("waits for its hour, then sends nothing on a day with no rows due", async () => {
    await tick("2026-11-20", 6);
    await tick("2026-11-20", 7);
    expect(await digests()).toEqual([]);
  });

  it("sends one email to each person, with only the rows they may see", async () => {
    await tick("2026-12-07", 6);
    expect(await digests()).toEqual([]);
    await tick("2026-12-07", 7);
    await tick("2026-12-07", 9); // once a day
    const sent = await digests();
    expect(sent.map((s) => s.person).sort()).toEqual([ID.ada, ID.maya].sort()); // Rita has no role here
    const ada = sent.find((s) => s.person === ID.ada)!.payload;
    expect(ada).toMatchObject({ title: "Deals due", app: "Deals", on: "2026-12-07", columns: ["Deal", "Owner", "Next action", "Status"] });
    expect(ada.rows.map((r) => r.cells[0])).toEqual(["Northwind renewal", "Kova pilot"]);
    expect(ada.rows[0]!.cells.slice(1)).toEqual(["Ada Admin", "Dec 1, 2026", "Open"]);
    const maya = sent.find((s) => s.person === ID.maya)!.payload;
    expect(maya.rows.map((r) => r.cells[0])).toEqual(["Kova pilot"]);
  });

  it("keeps one run for the day, naming whom it emailed", async () => {
    const runs = await sql.unsafe(`select row_id, on_date, did from ${S}.rule_runs where rule = 'due'`);
    expect([...runs]).toEqual([
      { row_id: null, on_date: "2026-11-20", did: "nothing to send" },
      { row_id: null, on_date: "2026-12-07", did: "emailed 2 rows to Ada Admin, 1 row to Maya Chen" },
    ]);
  });

  it("lists no deal once it is won, and the won deal's waits are over", async () => {
    const northwind = rowIds["Northwind renewal"]!;
    const open = async () => [...(await sql.unsafe(`select id from ${S}.waits where row_id = $1 and cleared_at is null`, [northwind]))];
    expect(await open()).toHaveLength(1);
    await write(sql, { ...as("ada"), today: "2026-12-08", now: at("2026-12-08", 5) }, [{ kind: "move", app: "deals", sheet: "deals", row: northwind, step: "won" }]);
    expect(await open()).toEqual([]);
    await tick("2026-12-08", 7);
    const ada = (await digests()).filter((s) => s.person === ID.ada).map((s) => s.payload);
    expect(ada.find((m) => m.on === "2026-12-08")!.rows.map((r) => r.cells[0])).toEqual(["Kova pilot"]);
  });
});
