import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { runDateRules } from "./dates.ts";
import { importRows, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/date-rules.test.ts: the morning's date rules catch up on dates passed since the
// rule was saved, once per row and date, in the company's time zone.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-dates";
const S = schemaFor(COMPANY);
const ID = { ada: "00000000-0000-4000-8000-0000000000d1", rita: "00000000-0000-4000-8000-0000000000d2", priya: "00000000-0000-4000-8000-0000000000d3", omar: "00000000-0000-4000-8000-0000000000d4" };
// 06:00 in Chicago on a given day.
const six = (day: string) => new Date(`${day}T11:00:00Z`);

const REMIND: Rule = {
  id: "remind",
  text: "60 days before the notice date, it waits on its owner.",
  reading: { when: "w", then: "t" },
  trigger: { kind: "date_reached", sheet: "contracts", date: "notice_date", offsetDays: -60 },
  actions: [{ kind: "ask_person", column: "owner", step: "due", label: "Decide on the renewal" }],
  enabled: true,
};
const INTERVIEW: Rule = {
  id: "scorecard",
  text: "On the interview day, if there's no score, it waits on the interviewer.",
  reading: { when: "w", then: "t" },
  trigger: { kind: "date_reached", sheet: "contracts", date: "call", offsetDays: 0 },
  condition: { op: "empty", args: [{ col: "score" }] },
  actions: [{ kind: "ask_person", column: "owner", until: "score", label: "Your scorecard" }],
  enabled: true,
};

const file = (rules: Rule[]): CapabilityFile => ({
  name: "Contracts",
  icon: "file",
  sheets: [
    {
      id: "contracts",
      name: "Contracts",
      kind: "list",
      titleColumn: "customer",
      columns: [
        { id: "customer", name: "Customer", type: "text", required: true },
        { id: "renews_on", name: "Renews on", type: "date" },
        { id: "notice", name: "Notice", type: "days" },
        { id: "notice_date", name: "Notice date", type: "computed", result: "date", expr: { op: "date_add", args: [{ col: "renews_on" }, { op: "sub", args: [0, { col: "notice" }] }, "days"] } },
        { id: "owner", name: "Owner", type: "person" },
        { id: "call", name: "Call", type: "datetime" },
        { id: "score", name: "Score", type: "number" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "active", name: "Active", start: true }, { id: "due", name: "Renewal due" }, { id: "renewed", name: "Renewed", end: "final" }],
    },
  ],
  roles: [{ id: "all", name: "All", members: { kind: "everyone" }, can: ["see", "add"], scope: "all" }],
  rules,
  later: [],
});

const tick = (day: string, app?: string) => runDateRules(sql, COMPANY, six(day), { app });
const ctx = (at: string): Ctx => ({ company: COMPANY, person: ID.ada, way: "import", today: at.slice(0, 10), now: new Date(at) });
const add = async (values: Record<string, unknown>, at: string, app = "contracts") => (await importRows(sql, ctx(at), app, "contracts", [{ values: { status: "active", ...values } }])).rows[0]!;
const stepOf = async (id: string) => (await sql.unsafe(`select status from ${S}.contracts__contracts where __id = $1`, [id]))[0]!.status;
const runsOf = (id: string) => sql.unsafe(`select rule, base_date, on_date, ran_at from ${S}.date_runs where row_id = $1`, [id]);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(
    sql,
    COMPANY,
    [
      { id: ID.ada, name: "Ada Admin", email: "ada@dates.example", admin: true },
      { id: ID.rita, name: "Rita Gomez", email: "rita@dates.example" },
      { id: ID.priya, name: "Priya Nair", email: "priya@dates.example" },
      { id: ID.omar, name: "Omar Ali", email: "omar@dates.example" },
    ],
    { timeZone: "America/Chicago" },
  );
  // The rule is saved on Aug 12; the contracts come in on Oct 21.
  await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: file([REMIND, INTERVIEW]) }, ID.ada, new Date("2026-08-12T16:00:00Z"));
});

describe("date rules", () => {
  it("catch up on dates passed since the rule was saved, on the first run after the row exists; older dates never fire", async () => {
    // Orbit: notice date Dec 10, so its date is Oct 11. Pinecone: notice date Oct 4, so Aug 5, before the save.
    const orbit = await add({ customer: "Orbit Health", renews_on: "2027-01-09", notice: 30, owner: ID.rita }, "2026-10-21T16:02:00Z");
    const pinecone = await add({ customer: "Pinecone Labs", renews_on: "2026-12-03", notice: 60, owner: ID.rita }, "2026-10-21T16:02:00Z");
    expect(await tick("2026-10-22")).toEqual({ ran: 1 });
    expect(await stepOf(orbit)).toBe("due");
    expect(await stepOf(pinecone)).toBe("active");
    expect([...(await runsOf(orbit))]).toEqual([{ rule: "remind", base_date: "2026-12-10", on_date: "2026-10-11", ran_at: six("2026-10-22") }]);
    const [run] = await sql.unsafe(`select r.did, c.way, c.who, c.at from ${S}.rule_runs r join ${S}.change_sets c on c.id = r.change_set where r.row_id = $1`, [orbit]);
    expect(run).toEqual({ did: "moved Active → Renewal due; asked Rita Gomez", way: "rule", who: null, at: six("2026-10-22") });
  });

  it("runs once per row and date, so running the same day again changes nothing", async () => {
    expect(await tick("2026-10-22")).toEqual({ ran: 0 });
    expect(await tick("2026-10-27")).toEqual({ ran: 0 });
  });

  it("a date and time counts on its day in the company's time zone; the run is logged even when the condition fails", async () => {
    // 01:00 UTC on Oct 28 is Oct 27 in Chicago.
    const done = await add({ customer: "Kova", owner: ID.omar, call: "2026-10-28T01:00:00Z", score: 3 }, "2026-10-26T12:00:00Z");
    const open = await add({ customer: "Tom Weiss", owner: ID.priya, call: "2026-10-28T01:00:00Z" }, "2026-10-26T12:00:00Z");
    expect(await tick("2026-10-26")).toEqual({ ran: 0 });
    expect(await tick("2026-10-27")).toEqual({ ran: 2 });
    const asked = await sql.unsafe(`select row_id, person, label, step from ${S}.waits where rule = 'scorecard' and cleared_at is null order by created_at`);
    expect(asked.map((w) => [w.row_id, w.person, w.label, w.step])).toEqual([[open, ID.priya, "Your scorecard", null]]);
    expect(await runsOf(done)).toHaveLength(1);
  });

  it("counts from the version that added the rule, not a later one that kept it", async () => {
    // A new version on Oct 25 still has the rule: the rule's save stays Aug 12.
    await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: file([REMIND, INTERVIEW]) }, ID.ada, new Date("2026-10-25T10:00:00Z"));
    const brightline = await add({ customer: "Brightline", renews_on: "2027-02-02", notice: 90, owner: ID.rita }, "2026-10-26T12:00:00Z");
    expect(await tick("2026-10-28")).toEqual({ ran: 1 });
    expect(await stepOf(brightline)).toBe("due");
  });

  it("a rule moved earlier (60 → 90 days) catches up a row whose new date has passed, once; rows already reminded for the same notice date aren't reminded again", async () => {
    // Lumen's notice date is Jan 16, 75 days after Nov 2: the 60-day date (Nov 17) hasn't come, the 90-day one (Oct 18) has.
    const lumen = await add({ customer: "Lumen Retail", renews_on: "2027-02-15", notice: 30, owner: ID.rita }, "2026-11-01T12:00:00Z");
    expect(await tick("2026-11-02")).toEqual({ ran: 0 });
    const earlier = { ...REMIND, trigger: { ...REMIND.trigger, offsetDays: -90 } };
    await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: file([earlier, INTERVIEW]) }, ID.ada, new Date("2026-11-02T15:00:00Z"));
    // Orbit (Dec 10) and Brightline (Nov 4) were reminded under 60 days; Pinecone's 90-day date (Jul 6) is before the rule's first save.
    expect(await tick("2026-11-03")).toEqual({ ran: 1 });
    expect(await stepOf(lumen)).toBe("due");
    expect(await tick("2026-11-04")).toEqual({ ran: 0 });
    expect((await runsOf(lumen)).map((r) => [r.rule, r.base_date, r.on_date])).toEqual([["remind", "2027-01-16", "2026-10-18"]]);
  });
});

describe("a date rule from the day a row was added", () => {
  it("runs 14 days after the row was added (6f)", async () => {
    const STALE: Rule = {
      id: "stale",
      text: "If a contract is still in Draft 14 days after it was added, remind its owner.",
      reading: { when: "w", then: "t" },
      trigger: { kind: "date_reached", sheet: "contracts", from: "added", offsetDays: 14 },
      condition: { op: "eq", args: [{ col: "status" }, "active"] },
      actions: [{ kind: "notify", columns: ["owner"], message: "Still in Draft." }],
      enabled: true,
    };
    await installApp(sql, COMPANY, { key: "drafts", id: "drafts", file: { ...file([STALE]), name: "Drafts" } }, ID.ada, new Date("2026-11-05T10:00:00Z"));
    const quill = await add({ customer: "Quill Media", owner: ID.rita }, "2026-11-06T12:00:00Z", "drafts");
    expect(await tick("2026-11-19", "drafts")).toEqual({ ran: 0 });
    expect(await tick("2026-11-20", "drafts")).toEqual({ ran: 1 });
    expect((await sql.unsafe(`select rule, base_date, on_date from ${S}.date_runs where row_id = $1`, [quill])).map((r) => [r.rule, r.base_date, r.on_date])).toEqual([["stale", "2026-11-06", "2026-11-20"]]);
  });
});
