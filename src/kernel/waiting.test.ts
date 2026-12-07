import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { reasonFor, waitingCounts, waitingFor } from "./waiting.ts";
import { write, type Ctx, type Op } from "./write.ts";

// Ported from Bike 1's server/kernel/waiting.test.ts: a row waits on a person only when something names them, says
// why, ends when the row leaves the step or the column is filled, and is never listed to someone who can't see it.
// (The table's "waits on others" and its Waiting on me filter come with the table, F10.)

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-waiting";
const S = schemaFor(C);
const ID = {
  ada: "00000000-0000-4000-8000-0000000000d1",
  priya: "00000000-0000-4000-8000-0000000000d2",
  maya: "00000000-0000-4000-8000-0000000000d3",
  omar: "00000000-0000-4000-8000-0000000000d4",
  rita: "00000000-0000-4000-8000-0000000000d5",
};
type Who = keyof typeof ID;
const NOW = new Date("2026-10-27T15:00:00Z");
const as = (who: Who): Ctx => ({ company: C, person: ID[who], way: "screen", today: "2026-10-27", now: NOW });
const run = async (who: Who, op: Op) => (await write(sql, as(who), [op])).rows[0]!;
const items = (who: Who) => waitingFor(sql, C, ID[who], { at: NOW });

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
        { id: "declined", name: "Declined", end: "exit", moveIn: "not_submitter" },
        { id: "taken", name: "Taken", end: "final" },
      ],
    },
  ],
  roles: [
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "own", scopeColumns: { requests: { column: "who" } } },
    { id: "managers", name: "Managers", members: { kind: "everyone" }, can: ["see", "move_steps"], moveFrom: ["submitted"], scope: "team", scopeColumns: { requests: { column: "who" } } },
    { id: "admins", name: "Admins", members: { kind: "people", people: [ID.ada] }, can: ["see", "move_steps"], scope: "all" },
  ],
  rules: [
    { id: "to_manager", text: "Requests go to the person’s manager.", reading: { when: "w", then: "t" }, trigger: { kind: "enters_step", sheet: "requests", step: "submitted" }, actions: [{ kind: "ask_person", managerOf: "who", step: "submitted", label: "Approve or decline" }], enabled: true },
    { id: "tell_approved", text: "Tell the person.", reading: { when: "w", then: "t" }, trigger: { kind: "enters_step", sheet: "requests", step: "approved" }, actions: [{ kind: "notify", columns: ["who"], people: [ID.rita], message: "Approved." }], enabled: true },
  ],
  later: [],
});

// An expense waits on whoever submitted it while it needs a receipt.
const spendFile = (): CapabilityFile => ({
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
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "needs_receipt", name: "Needs a receipt", start: true, moveOut: "submitter" },
        { id: "submitted", name: "Submitted" },
        { id: "paid", name: "Paid", end: "final" },
      ],
    },
  ],
  roles: [
    { id: "own", name: "Own", members: { kind: "everyone" }, can: ["see", "add", "move_steps"], moveFrom: ["needs_receipt"], scope: "own", scopeColumns: { expenses: { column: "who" } } },
    { id: "finance", name: "Finance", members: { kind: "people", people: [ID.ada] }, can: ["see", "move_steps"], scope: "all" },
  ],
  rules: [],
  later: [],
});

// Candidates and their interviews: an interview without a score waits on its interviewer; an offer waits on Ada's
// decision.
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
        { id: "approval", name: "Offer approval", type: "choice", options: [{ id: "approved", name: "Approved" }, { id: "declined", name: "Declined" }] },
        { id: "stage", name: "Stage", type: "step" },
      ],
      steps: [
        { id: "applied", name: "Applied", start: true },
        { id: "offer", name: "Offer" },
        { id: "hired", name: "Hired", end: "final" },
      ],
    },
    {
      id: "interviews",
      name: "Interviews",
      kind: "list",
      titleColumn: "candidate",
      row: { one: "interview", many: "interviews" },
      columns: [
        { id: "candidate", name: "Candidate", type: "link", link: { sheet: "candidates" }, required: true },
        { id: "interviewer", name: "Interviewer", type: "person" },
        { id: "score", name: "Score", type: "number" },
      ],
    },
  ],
  roles: [
    { id: "recruiting", name: "Recruiting", members: { kind: "people", people: [ID.ada, ID.priya] }, can: ["see", "add", "edit", "move_steps"], scope: "all" },
    { id: "interviewers", name: "Interviewers", members: { kind: "column", sheet: "interviews", column: "interviewer" }, can: ["see", "edit"], sheets: ["interviews"], scope: "own", scopeColumns: { interviews: { column: "interviewer" } } },
  ],
  rules: [
    { id: "scorecard", text: "An interview waits on its interviewer for a score.", reading: { when: "w", then: "t" }, trigger: { kind: "row_created", sheet: "interviews" }, actions: [{ kind: "ask_person", column: "interviewer", until: "score", label: "Your scorecard" }], enabled: true },
    { id: "approve_offer", text: "An offer waits on Ada.", reading: { when: "w", then: "t" }, trigger: { kind: "enters_step", sheet: "candidates", step: "offer" }, actions: [{ kind: "ask_person", person: ID.ada, label: "Approve the offer", decision: { column: "approval", approve: "approved", decline: "declined" } }], enabled: true },
    { id: "send", text: "Approved offers wait on Priya to send.", reading: { when: "w", then: "t" }, trigger: { kind: "field_changed", sheet: "candidates", field: "approval" }, condition: { op: "eq", args: [{ col: "approval" }, "approved"] }, actions: [{ kind: "ask_person", person: ID.priya, step: "offer", label: "Send the offer" }], enabled: true },
  ],
  later: [],
});

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@waiting.example", admin: true },
    { id: ID.priya, name: "Priya Shah", email: "priya@waiting.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@waiting.example", manager: ID.priya },
    { id: ID.omar, name: "Omar Haddad", email: "omar@waiting.example" },
    { id: ID.rita, name: "Rita Gomez", email: "rita@waiting.example" },
  ]);
  await installApp(sql, C, { key: "time_off", id: "time_off", file: timeOffFile() }, ID.ada);
  await installApp(sql, C, { key: "spend", id: "spend", file: spendFile() }, ID.ada);
  await installApp(sql, C, { key: "hiring", id: "hiring", file: hiringFile() }, ID.ada);
});

describe("Waiting on me", () => {
  it("lists only rows that name the person: a manager's request waits on Priya, not on Ada who may also move it", async () => {
    const id = await run("maya", { kind: "add", app: "time_off", sheet: "requests", values: { from: "2026-12-28" } });
    const priya = await items("priya");
    expect(priya.map((i) => [i.appName, i.title, i.step, i.label, i.why])).toEqual([["Time off", "Maya Chen", "Submitted", "Approve or decline", "you are Maya’s manager"]]);
    expect((await items("ada")).some((i) => i.rowId === id)).toBe(false);
    expect(await waitingCounts(sql, C, ID.priya)).toEqual({ time_off: 1 });
  });

  it("says why on the row, and who the rules email once the person decides (X1)", async () => {
    const [item] = await items("priya");
    expect(await reasonFor(sql, C, ID.priya, "time_off", item!.rowId)).toBe(
      "Waiting on you because you are Maya’s manager. Rule: “Requests go to the person’s manager.” Maya and Rita are emailed when you decide.",
    );
    expect(await reasonFor(sql, C, ID.maya, "time_off", item!.rowId)).toBeNull();
  });

  it("ends when the row leaves the step", async () => {
    const [item] = await items("priya");
    await run("priya", { kind: "move", app: "time_off", sheet: "requests", row: item!.rowId, step: "approved" });
    expect(await items("priya")).toEqual([]);
  });

  it("a step only the submitter moves on waits on them, and on nobody else", async () => {
    await run("maya", { kind: "add", app: "spend", sheet: "expenses", values: { what: "Taxi to SFO" } });
    expect((await items("maya")).map((i) => [i.title, i.step, i.waitId])).toEqual([["Taxi to SFO", "Needs a receipt", null]]);
    expect((await items("ada")).filter((i) => i.app === "spend")).toEqual([]);
  });

  it("an until-wait ends when its column is filled", async () => {
    const cand = await run("priya", { kind: "add", app: "hiring", sheet: "candidates", values: { name: "Tom Weiss" } });
    const iv = await run("priya", { kind: "add", app: "hiring", sheet: "interviews", values: { candidate: cand, interviewer: ID.omar } });
    expect((await items("omar")).map((i) => [i.title, i.rowName, i.label, i.step])).toEqual([["Tom Weiss", "Interview", "Your scorecard", null]]);
    await expect(run("omar", { kind: "decide", app: "hiring", sheet: "interviews", row: iv, choice: "approve" })).rejects.toThrow("That doesn't ask for a decision.");
    await run("omar", { kind: "change", app: "hiring", sheet: "interviews", row: iv, values: { score: 3 } });
    expect(await items("omar")).toEqual([]);
  });

  it("a decision is recorded with who, ends the wait and runs the rules that watch it", async () => {
    const id = await run("priya", { kind: "add", app: "hiring", sheet: "candidates", values: { name: "Sam Okafor" } });
    await run("priya", { kind: "move", app: "hiring", sheet: "candidates", row: id, step: "offer" });
    await expect(run("priya", { kind: "move", app: "hiring", sheet: "candidates", row: id, step: "hired" })).rejects.toThrow("Sam Okafor is waiting on Ada Admin to decide.");
    const [mine] = (await items("ada")).filter((i) => i.rowId === id);
    expect(mine).toMatchObject({ decision: true, label: "Approve the offer" });
    await expect(run("priya", { kind: "decide", app: "hiring", sheet: "candidates", row: id, choice: "approve" })).rejects.toThrow("That isn't waiting on you.");
    await run("ada", { kind: "decide", app: "hiring", sheet: "candidates", row: id, choice: "approve" });
    const [row] = await sql.unsafe(`select approval from ${S}.hiring__candidates where __id = $1`, [id]);
    expect(row!.approval).toBe("approved");
    expect((await items("priya")).filter((i) => i.rowId === id).map((i) => i.label)).toEqual(["Send the offer"]);
    const [cleared] = await sql.unsafe(`select decided, decided_by from ${S}.waits where row_id = $1 and rule = 'approve_offer'`, [id]);
    expect(cleared).toEqual({ decided: "approved", decided_by: ID.ada });
    // Now Priya may move it on.
    await run("priya", { kind: "move", app: "hiring", sheet: "candidates", row: id, step: "hired" });
    expect([...(await sql.unsafe(`select 1 from ${S}.waits where row_id = $1 and cleared_at is null`, [id]))]).toEqual([]);
  });

  it("never lists a row the person can no longer see", async () => {
    const id = await run("maya", { kind: "add", app: "time_off", sheet: "requests", values: { from: "2027-01-04" } });
    expect((await items("priya")).some((i) => i.rowId === id)).toBe(true);
    // The managers' role is taken away: the wait stays recorded, but Priya can't see the row.
    const file = timeOffFile();
    file.roles = file.roles.filter((r) => r.id !== "managers");
    await installApp(sql, C, { key: "time_off", id: "time_off", file }, ID.ada);
    expect((await items("priya")).some((i) => i.rowId === id)).toBe(false);
  });
});
