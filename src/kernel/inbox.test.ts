import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { markUpdatesSeen, toDo, updatesFor, waitingOnOthers } from "./inbox.ts";
import { waitingFor } from "./waiting.ts";
import { importRows, write, type Ctx, type Op } from "./write.ts";

// Ported from Bike 1's server/kernel/inbox.test.ts (M31): To do is Waiting on me; Waiting on others is what the rows a
// person sent wait on; Updates are what others did to the rows they sent, are named in or were asked about, only rows
// they may see, never their own changes.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-inbox";
const ID = {
  ada: "00000000-0000-4000-8000-0000000000e1",
  priya: "00000000-0000-4000-8000-0000000000e2",
  maya: "00000000-0000-4000-8000-0000000000e3",
  rita: "00000000-0000-4000-8000-0000000000e4",
};
type P = keyof typeof ID;
const at = (day: number, min = 0) => new Date(Date.UTC(2026, 9, day, 15, min));
const ctx = (who: P, when: Date): Ctx => ({ company: C, person: ID[who], way: "screen", today: when.toISOString().slice(0, 10), now: when });
const run = async (who: P, op: Op, when: Date) => (await write(sql, ctx(who, when), [op])).rows[0]!;
const move = (who: P, app: string, sheet: string, row: string, step: string, when: Date) => run(who, { kind: "move", app, sheet, row, step }, when);
const me = (who: P, when: Date) => ({ company: C, person: ID[who], now: when });

let request = "";
let candidate = "";
let referred = "";

const timeOffFile = (): CapabilityFile => ({
  name: "Time off",
  icon: "calendar-days",
  sheets: [
    {
      id: "requests",
      name: "Requests",
      kind: "list",
      titleColumn: "who",
      row: { one: "request", many: "requests" },
      columns: [
        { id: "who", name: "Who", type: "person", default: { kind: "creator" }, required: true },
        { id: "from", name: "From", type: "date" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "submitted", name: "Submitted", start: true },
        { id: "approved", name: "Approved", moveIn: "not_submitter" },
        { id: "taken", name: "Taken", end: "final" },
      ],
    },
  ],
  roles: [
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "own", scopeColumns: { requests: { column: "who" } } },
    { id: "managers", name: "Managers", members: { kind: "everyone" }, can: ["see", "move_steps"], moveFrom: ["submitted"], scope: "team", scopeColumns: { requests: { column: "who" } } },
    { id: "admins", name: "Admins", members: { kind: "people", people: [ID.ada] }, can: ["see", "add"], scope: "all" },
  ],
  rules: [
    { id: "to_manager", text: "Requests go to the person’s manager.", reading: { when: "w", then: "t" }, trigger: { kind: "enters_step", sheet: "requests", step: "submitted" }, actions: [{ kind: "ask_person", managerOf: "who", step: "submitted", label: "Approve or decline" }], enabled: true },
  ],
  later: [],
});

// Candidates (Recruiting only), each with who referred them; an offer waits on Ada.
const hiringFile = (): CapabilityFile => ({
  name: "Hiring",
  icon: "briefcase",
  sheets: [
    {
      id: "candidates",
      name: "Candidates",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "referred_by", name: "Referred by", type: "person" },
        { id: "stage", name: "Stage", type: "step" },
      ],
      steps: [
        { id: "applied", name: "Applied", start: true },
        { id: "offer", name: "Offer" },
        { id: "hired", name: "Hired", end: "final" },
      ],
    },
  ],
  roles: [{ id: "recruiting", name: "Recruiting", members: { kind: "people", people: [ID.ada, ID.priya] }, can: ["see", "add", "edit", "move_steps"], scope: "all" }],
  rules: [
    { id: "approve_offer", text: "An offer waits on Ada.", reading: { when: "w", then: "t" }, trigger: { kind: "enters_step", sheet: "candidates", step: "offer" }, actions: [{ kind: "ask_person", person: ID.ada, step: "offer", label: "Approve the offer" }], enabled: true },
  ],
  later: [],
});

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@inbox.example", admin: true },
    { id: ID.priya, name: "Priya Shah", email: "priya@inbox.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@inbox.example", manager: ID.priya },
    { id: ID.rita, name: "Rita Gomez", email: "rita@inbox.example" },
  ]);
  await installApp(sql, C, { key: "time_off", id: "time_off", file: timeOffFile() }, ID.ada);
  await installApp(sql, C, { key: "hiring", id: "hiring", file: hiringFile() }, ID.ada);
  // Priya adds a candidate Maya referred (Maya can't see candidates).
  referred = await run("priya", { kind: "add", app: "hiring", sheet: "candidates", values: { name: "Hannah Cole", referred_by: ID.maya } }, at(19));
  // Maya asks for Dec 28–31; the rule asks Priya, her manager.
  request = await run("maya", { kind: "add", app: "time_off", sheet: "requests", values: { from: "2026-12-28" } }, at(20));
  // Priya adds a candidate, then moves it to Offer.
  candidate = await run("priya", { kind: "add", app: "hiring", sheet: "candidates", values: { name: "Sam Okafor" } }, at(21));
  await move("priya", "hiring", "candidates", candidate, "offer", at(22));
});

describe("To do", () => {
  it("is Waiting on me, item for item", async () => {
    const [mine, waiting] = await Promise.all([toDo(sql, me("priya", at(27))), waitingFor(sql, C, ID.priya, { at: at(27) })]);
    expect(mine).toEqual(waiting);
    expect(mine.map((i) => [i.title, i.label])).toEqual([["Maya Chen", "Approve or decline"]]);
  });
});

describe("Waiting on others", () => {
  it("lists the request Maya sent, waiting on Priya since the rule asked", async () => {
    const w = await waitingOnOthers(sql, me("maya", at(27)));
    expect(w).toEqual([expect.objectContaining({ rowId: request, appName: "Time off", title: "Maya Chen", on: "Priya Shah", label: "Approve or decline", step: "Submitted", since: at(20) })]);
  });

  it("lists what waits on someone else only for the person who sent the row: Priya's offer waits on Ada, Ada has none", async () => {
    expect(await waitingOnOthers(sql, me("priya", at(27)))).toEqual([expect.objectContaining({ rowId: candidate, on: "Ada Admin", label: "Approve the offer" })]);
    expect(await waitingOnOthers(sql, me("ada", at(27)))).toEqual([]);
  });
});

describe("Updates", () => {
  it("are what others did to rows a person is part of, never their own changes", async () => {
    expect(await updatesFor(sql, me("maya", at(27)))).toEqual([]); // only her own add so far; Hannah Cole is a row she can't see
    await move("priya", "time_off", "requests", request, "approved", at(23));
    const after = await updatesFor(sql, me("maya", at(27)));
    expect(after.map((u) => [u.who, u.title, u.appName, u.text])).toEqual([["Priya Shah", "Maya Chen", "Time off", "Moved from Submitted to Approved"]]);
    expect(after[0]!.when).toMatch(/^Oct 23, \d{1,2}:00 [AP]M$/);
  });

  it("count a row a rule asked about, and read a rule's sentence only to admins", async () => {
    const ada = await updatesFor(sql, me("ada", at(27)));
    expect(ada.map((u) => [u.who, u.title, u.text])).toEqual([
      ["A rule", "Sam Okafor", "“An offer waits on Ada.”: asked Ada Admin"],
      ["Priya Shah", "Sam Okafor", "Moved from Applied to Offer"],
      ["Priya Shah", "Sam Okafor", "Created"],
    ]);
    expect(ada[0]!.byRule).toBe(true);
  });

  it("count a row a person column names them in", async () => {
    await run("priya", { kind: "add", app: "hiring", sheet: "candidates", values: { name: "Leo Grant", referred_by: ID.ada } }, at(24));
    const ada = await updatesFor(sql, me("ada", at(27)));
    expect(ada[0]).toMatchObject({ who: "Priya Shah", title: "Leo Grant", text: "Created" });
  });

  it("are new until the person opens Updates, then only later entries are", async () => {
    const all = await updatesFor(sql, me("ada", at(27)));
    expect(all.every((u) => u.isNew)).toBe(true);
    await markUpdatesSeen(sql, me("ada", at(27)));
    expect((await updatesFor(sql, me("ada", at(27)))).some((u) => u.isNew)).toBe(false);
    await move("priya", "hiring", "candidates", candidate, "hired", at(28));
    const later = await updatesFor(sql, me("ada", at(28, 5)));
    expect(later.filter((u) => u.isNew).map((u) => u.text)).toEqual(["Moved from Offer to Hired"]);
  });

  it("leave out a row the person can't see, though it names them", async () => {
    const maya = await updatesFor(sql, me("maya", at(28)));
    expect(maya.some((u) => u.rowId === referred)).toBe(false);
  });
});

describe("imports (decided Nov 7)", () => {
  it("send nothing: an imported candidate's changes and waits aren't its importer's", async () => {
    const [ravi] = (await importRows(sql, ctx("priya", at(29)), "hiring", "candidates", [{ values: { name: "Ravi Menon" } }])).rows;
    await move("ada", "hiring", "candidates", ravi!, "offer", at(29, 5)); // the rule asks Ada
    expect((await updatesFor(sql, me("priya", at(30)))).some((u) => u.rowId === ravi)).toBe(false);
    expect((await waitingOnOthers(sql, me("priya", at(30)))).some((w) => w.rowId === ravi)).toBe(false);
  });

  it("aren't an update; a row imported with someone in its creator column is still theirs", async () => {
    const [old] = (await importRows(sql, ctx("ada", at(29)), "time_off", "requests", [{ values: { who: ID.maya, from: "2026-06-02" } }])).rows;
    const maya = await updatesFor(sql, me("maya", at(30)));
    expect(maya.some((u) => u.rowId === old)).toBe(false);
    expect((await waitingOnOthers(sql, me("maya", at(30)))).map((w) => w.rowId)).toContain(old);
    await move("priya", "time_off", "requests", old!, "approved", at(29, 10));
    expect((await updatesFor(sql, me("maya", at(30))))[0]).toMatchObject({ rowId: old, who: "Priya Shah", text: "Moved from Submitted to Approved" });
  });
});
