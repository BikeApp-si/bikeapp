import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { auditLog } from "./audit.ts";
import { installApp, KernelError, setupCompany } from "./company.ts";
import { asPerson } from "./reads.ts";
import { applyNote, MAX_NOTE_CHANGES, previewNote, type NoteOp } from "./update-notes.ts";
import { undo, write } from "./write.ts";

// H1 · Update from a note (plan §9l): the kernel's half. What the AI planned from a note is tried as the person, in a
// transaction rolled back, so the preview shows only what would be written and why the rest wouldn't; Apply writes
// what they kept in one change set, its way in "note", undone as any other.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-update-notes";
const S = schemaFor(C);
const ID = { ada: "00000000-0000-4000-8000-0000000017a1", priya: "00000000-0000-4000-8000-0000000017a2", maya: "00000000-0000-4000-8000-0000000017a3" };
const NOW = new Date("2026-10-27T14:00:00Z");
const ctx = (n: keyof typeof ID) => ({ company: C, person: ID[n], way: "note" as const, today: "2026-10-27", now: NOW });

const timeOff: CapabilityFile = {
  name: "Time off",
  icon: "calendar-days",
  sheets: [
    {
      id: "requests",
      name: "Requests",
      kind: "list",
      titleColumn: "who",
      row: { one: "request", many: "requests" },
      columns: [{ id: "who", name: "Who", type: "person", default: { kind: "creator" } }, { id: "days", name: "Days", type: "number" }, { id: "status", name: "Status", type: "step" }],
      steps: [{ id: "submitted", name: "Submitted", start: true }, { id: "approved", name: "Approved" }, { id: "taken", name: "Taken", end: "final" }],
    },
  ],
  roles: [
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit", "move_steps"], scope: "team", scopeColumns: { requests: { column: "who" } } },
    { id: "office", name: "Office", members: { kind: "people", people: [ID.ada] }, can: ["see", "edit", "move_steps"], scope: "all" },
  ],
  rules: [],
  later: [],
};

const deals: CapabilityFile = {
  name: "Deals",
  icon: "handshake",
  sheets: [
    {
      id: "deals",
      name: "Deals",
      kind: "list",
      titleColumn: "name",
      row: { one: "deal", many: "deals" },
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "owner", name: "Owner", type: "person", default: { kind: "creator" } },
        { id: "value", name: "Value", type: "money" },
        { id: "stage", name: "Stage", type: "step" },
      ],
      steps: [{ id: "lead", name: "Lead", start: true }, { id: "proposal", name: "Proposal" }, { id: "won", name: "Won", end: "final" }],
    },
  ],
  roles: [{ id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit", "move_steps"], scope: "team", scopeColumns: { deals: { column: "owner" } } }],
  rules: [],
  later: [],
};

let mayaLeave: string;
let adaLeave: string;
let kova: string;
const leave = async (id: string) => (await sql.unsafe(`select days::int as days, status from ${S}."time_off__requests" where __id = $1`, [id]))[0];
const deal = async (id: string) => (await sql.unsafe(`select name, value::int as value, stage, owner::text as owner from ${S}."deals__deals" where __id = $1`, [id]))[0];
const sets = async () => Number((await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${S}.change_sets`))[0]!.n);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(
    sql,
    C,
    [
      { id: ID.ada, name: "Ada Admin", email: "ada@notes.example", admin: true },
      { id: ID.priya, name: "Priya Shah", email: "priya@notes.example" },
      { id: ID.maya, name: "Maya Chen", email: "maya@notes.example", manager: ID.priya },
    ],
    { timeZone: "America/Chicago" },
  );
  await installApp(sql, C, { key: "time_off", id: "time_off", file: timeOff }, ID.ada, new Date("2026-10-20T14:00:00Z"));
  await installApp(sql, C, { key: "deals", id: "deals", file: deals }, ID.ada, new Date("2026-10-20T14:00:00Z"));
  mayaLeave = (await write(sql, { ...ctx("maya"), way: "screen" }, [{ kind: "add", app: "time_off", sheet: "requests", values: { days: 5 } }])).rows[0]!;
  adaLeave = (await write(sql, { ...ctx("ada"), way: "screen" }, [{ kind: "add", app: "time_off", sheet: "requests", values: { days: 2 } }])).rows[0]!;
  kova = (await write(sql, { ...ctx("maya"), way: "screen" }, [{ kind: "add", app: "deals", sheet: "deals", values: { name: "Kova Labs", value: 1_000_000 } }])).rows[0]!;
});
afterAll(async () => {
  await sql.end();
});

describe("the preview of a note's changes", () => {
  it("says each change in plain words, with its app, and writes nothing", async () => {
    const before = await sets();
    const ops: NoteOp[] = [
      { kind: "change", app: "deals", sheet: "deals", row: kova, values: { value: 1_200_000 } },
      { kind: "move", app: "deals", sheet: "deals", row: kova, step: "proposal" },
      { kind: "add", app: "deals", sheet: "deals", values: { name: "Lumen", value: 500_000 } },
      { kind: "move", app: "time_off", sheet: "requests", row: mayaLeave, step: "approved" },
    ];
    const p = await previewNote(sql, ctx("maya"), ops);
    expect(p.lines.map(({ app, title, text, owner }) => ({ app, title, text, owner }))).toEqual([
      { app: "Deals", title: "Kova Labs", text: "Value: $10,000 → $12,000", owner: null },
      { app: "Deals", title: "Kova Labs", text: "Stage: Lead → Proposal", owner: null },
      { app: "Deals", title: "Lumen", text: "New deal: Name Lumen · Owner Maya Chen · Value $5,000", owner: null },
      { app: "Time off", title: "Maya Chen", text: "Status: Submitted → Approved", owner: null },
    ]);
    expect(p.lines.map((l) => l.op)).toEqual(ops);
    expect(p.couldNot).toEqual([]);
    expect(await sets()).toBe(before);
    expect(await deal(kova)).toMatchObject({ value: 1_000_000, stage: "lead" });
    expect(await leave(mayaLeave)).toEqual({ days: 5, status: "submitted" });
  });

  it("lists what the kernel wouldn't do, with its own reason", async () => {
    const p = await previewNote(sql, ctx("maya"), [
      // Ada's request: Maya can't see it.
      { kind: "change", app: "time_off", sheet: "requests", row: adaLeave, values: { days: 9 } },
      { kind: "change", app: "deals", sheet: "deals", row: kova, values: { name: "" } },
      { kind: "change", app: "time_off", sheet: "requests", row: mayaLeave, values: { days: 4 } },
    ]);
    expect(p.lines.map((l) => l.text)).toEqual(["Days: 5 → 4"]);
    expect(p.couldNot).toEqual([
      { what: "A change", why: "That row doesn't exist, or you can't see it." },
      { what: "A change to Kova Labs", why: expect.stringMatching(/Name/) },
    ]);
    expect(await leave(adaLeave)).toEqual({ days: 2, status: "submitted" });
  });

  it("names whose row a change touches when it isn't the person's own (an admin's note for the team)", async () => {
    const p = await previewNote(sql, ctx("ada"), [
      { kind: "move", app: "time_off", sheet: "requests", row: mayaLeave, step: "approved" },
      { kind: "change", app: "time_off", sheet: "requests", row: adaLeave, values: { days: 3 } },
    ]);
    expect(p.lines.map((l) => [l.title, l.owner])).toEqual([["Maya Chen", "Maya Chen"], ["Ada Admin", null]]);
  });

  it("never plans a delete, and stops at the limit", async () => {
    const many = Array.from({ length: MAX_NOTE_CHANGES + 2 }, (_, i) => ({ kind: "change", app: "deals", sheet: "deals", row: kova, values: { value: 1_100_000 + i * 100 } }) as NoteOp);
    const p = await previewNote(sql, ctx("maya"), [{ kind: "delete", app: "deals", sheet: "deals", row: kova } as unknown as NoteOp, ...many]);
    expect(p.lines).toHaveLength(MAX_NOTE_CHANGES);
    expect(p.couldNot).toEqual([
      { what: "A delete", why: "Rows aren't deleted from a note. Open the app to delete it." },
      { what: "2 more changes", why: `Bike takes at most ${MAX_NOTE_CHANGES} changes from one note.` },
    ]);
    expect(await deal(kova)).toMatchObject({ name: "Kova Labs" });
  });
});

describe("Apply", () => {
  it("writes the changes kept as the person, in one change set with its way in, and Undo puts them back", async () => {
    const before = await sets();
    const done = await applyNote(sql, ctx("maya"), [
      { kind: "change", app: "deals", sheet: "deals", row: kova, values: { value: 1_200_000 } },
      { kind: "move", app: "time_off", sheet: "requests", row: mayaLeave, step: "approved" },
    ]);
    expect(await sets()).toBe(before + 1);
    expect(await deal(kova)).toMatchObject({ value: 1_200_000 });
    expect(await leave(mayaLeave)).toEqual({ days: 5, status: "approved" });
    const [cs] = await sql.unsafe(`select who::text, way from ${S}.change_sets where id = $1`, [done.changeSet]);
    expect(cs).toEqual({ who: ID.maya, way: "note" });

    const log = await asPerson(sql, C, ID.ada, NOW, (call) => auditLog(call));
    const mine = log.entries.filter((e) => e.changeSet === done.changeSet);
    expect(mine.map((e) => [e.app, e.text])).toEqual(
      expect.arrayContaining([
        ["Deals", "Deals/Kova Labs · Value 10000 → 12000 · via an update note"],
        ["Time off", "Requests/Maya Chen · Submitted → Approved · via an update note"],
      ]),
    );

    await undo(sql, { ...ctx("maya"), way: "screen" }, done.changeSet);
    expect(await deal(kova)).toMatchObject({ value: 1_000_000 });
    expect(await leave(mayaLeave)).toEqual({ days: 5, status: "submitted" });
  });

  it("is all or nothing: one change the kernel refuses writes none of them", async () => {
    const before = await sets();
    await expect(
      applyNote(sql, ctx("maya"), [
        { kind: "change", app: "deals", sheet: "deals", row: kova, values: { value: 1_300_000 } },
        { kind: "change", app: "time_off", sheet: "requests", row: adaLeave, values: { days: 9 } },
      ]),
    ).rejects.toThrow(KernelError);
    expect(await sets()).toBe(before);
    expect(await deal(kova)).toMatchObject({ value: 1_000_000 });
  });

  it("takes only values, moves and new rows, and no more than the limit", async () => {
    await expect(applyNote(sql, ctx("maya"), [{ kind: "delete", app: "deals", sheet: "deals", row: kova } as unknown as NoteOp])).rejects.toThrow("Rows aren't deleted from a note.");
    const many = Array.from({ length: MAX_NOTE_CHANGES + 1 }, () => ({ kind: "change", app: "deals", sheet: "deals", row: kova, values: { value: 1_100_000 } }) as NoteOp);
    await expect(applyNote(sql, ctx("maya"), many)).rejects.toThrow(`at most ${MAX_NOTE_CHANGES} changes`);
    await expect(applyNote(sql, ctx("maya"), [])).rejects.toThrow("Tick at least one change.");
    expect(await deal(kova)).toMatchObject({ name: "Kova Labs", value: 1_000_000 });
  });

  it("an admin's note for the team is written with the admin's own access, as the admin", async () => {
    const done = await applyNote(sql, ctx("ada"), [{ kind: "move", app: "time_off", sheet: "requests", row: mayaLeave, step: "approved" }]);
    const [cs] = await sql.unsafe(`select who::text from ${S}.change_sets where id = $1`, [done.changeSet]);
    expect(cs).toEqual({ who: ID.ada });
    expect(await leave(mayaLeave)).toEqual({ days: 5, status: "approved" });
  });
});
