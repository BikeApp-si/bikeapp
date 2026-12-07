import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../../appfile/file.ts";
import { connect } from "../../db.ts";
import { sendOutbox, tick } from "../../jobs/tick.ts";
import { renderMail } from "../../mail/render.ts";
import type { Email } from "../../mail/send.ts";
import { schemaFor } from "../../tables/apply.ts";
import { installApp, setupCompany } from "../company.ts";
import { eventsOf } from "../events.ts";
import { asPerson } from "../reads.ts";
import { write } from "../write.ts";
import { runReport } from "./run.ts";
import { saveForLater, setSchedule } from "./saved.ts";
import type { ReportQuery } from "./schema.ts";
import { saveReport, type Who } from "./store.ts";

// Scheduled reports through the hourly job (F7), from Bike 1's report/scheduled.test.ts: from 07:00 in the company's
// time zone a saved report runs again as its author, with today's rows; the run is kept with it; one email is queued
// for the author alone, once per date. A missed date is sent late, once. A query that can't run sends the reason; an
// author who is no longer an admin gets nothing and the schedule stops. The email carries the table and its PDF (F13).

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-scheduled";
const S = schemaFor(C);
const ID = { ada: "00000000-0000-4000-8000-0000000007a1", priya: "00000000-0000-4000-8000-0000000007a2" };
const at = (iso: string) => new Date(iso);
const ASKED = at("2026-11-02T16:00:00Z"); // Mon Nov 2, 10:00 in Chicago
const TEAMS = [{ id: "eng", name: "Engineering" }, { id: "sales", name: "Sales" }];

const file: CapabilityFile = {
  name: "Spend",
  icon: "wallet",
  sheets: [
    {
      id: "purchases",
      name: "Purchases",
      kind: "list",
      titleColumn: "what",
      row: { one: "purchase", many: "purchases" },
      columns: [
        { id: "what", name: "What", type: "text", required: true },
        { id: "team", name: "Team", type: "choice", options: TEAMS },
        { id: "amount", name: "Amount", type: "money" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "submitted", name: "Submitted", start: true }, { id: "approved", name: "Approved", end: "final" }],
    },
  ],
  roles: [{ id: "admins", name: "Admins", members: { kind: "people", people: [ID.ada, ID.priya] }, can: ["see", "add", "edit", "move_steps"], scope: "all" }],
  rules: [],
  later: [],
};

const BY_TEAM: ReportQuery = {
  from: [{ capability: "Spend", sheet: "Purchases", as: null }],
  join: [],
  where: null,
  groupBy: [{ column: "Purchases.Team" }],
  measures: [{ fn: "sum", source: "Purchases", column: "Purchases.Amount", where: null, as: "Spent", hidden: false }],
  computed: [],
  orderBy: [{ column: "Spent", dir: "desc" }],
  limit: null,
};

const ctx = (when: Date) => ({ company: C, person: ID.ada, way: "screen" as const, today: when.toISOString().slice(0, 10), now: when });
async function buy(what: string, team: string, dollars: number, when = ASKED) {
  const made = await write(sql, ctx(when), [{ kind: "add", app: "spend", sheet: "purchases", values: { what, team, amount: dollars * 100 } }]);
  await write(sql, ctx(when), [{ kind: "move", app: "spend", sheet: "purchases", row: made.rows[0]!, step: "approved" }]);
}

const w = (who: keyof typeof ID): Who => ({ company: C, person: ID[who], now: ASKED });
async function asked(who: keyof typeof ID, title: string, query: ReportQuery, every: unknown) {
  const result = query === BY_TEAM ? await asPerson(sql, C, ID[who], ASKED, (call) => runReport(call, query, { asOf: ASKED })) : { columns: [], rows: [], sources: [{ capability: "Spend", sheet: "Purchases", name: "Purchases", read: 0, leftOut: 0 }] };
  const first = await sql.begin((tx) => saveReport(tx, w(who), { title, query, chart: "bar", series: [{ column: "Spent", role: "measure" }], how: [], missing: null, sentence: "Done.", result, ranAt: ASKED }));
  await saveForLater(sql, w(who), first.id);
  await setSchedule(sql, w(who), first.id, every);
  return first.id;
}
const queued = () => sql.unsafe(`select person, payload, sent_at from ${S}.outbox where kind = 'report' order by seq`);
const sends = () => sql.unsafe(`select on_date::text as on, refused, report from ${S}.report_sends order by on_date`);
const only = { company: C };

let byTeam: string;

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(
    sql,
    C,
    [
      { id: ID.ada, name: "Ada Admin", email: "ada@scheduled.example", admin: true },
      { id: ID.priya, name: "Priya Nair", email: "priya@scheduled.example", admin: true },
    ],
    { timeZone: "America/Chicago" },
  );
  await installApp(sql, C, { key: "spend", id: "spend", file }, ID.ada);
  await buy("Laptop", "eng", 2000);
  await buy("Ads", "sales", 500);
  byTeam = await asked("ada", "Spend by team", BY_TEAM, { unit: "week", weekday: 1 });
});

describe("a weekly report", () => {
  it("waits for 07:00 on its day, then runs again with today's rows, keeps the run and queues one email", async () => {
    await buy("Monitor", "eng", 300, at("2026-11-05T16:00:00Z")); // after it was asked
    await tick(sql, at("2026-11-09T12:30:00Z"), only); // Monday 06:30
    expect(await queued()).toEqual([]);
    await tick(sql, at("2026-11-09T13:30:00Z"), only); // Monday 07:30
    await tick(sql, at("2026-11-09T14:30:00Z"), only); // again at 08:30: nothing new
    const mails = await queued();
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ person: ID.ada, payload: { kind: "run", every: "Every Monday" } });
    const [run] = await sql.unsafe(`select first_id, sentence, result from ${S}.reports where id = $1`, [mails[0]!.payload.reportId]);
    expect(run).toMatchObject({ first_id: byTeam, sentence: "Emailed to you: as of Mon, Nov 9, 07:30." });
    expect(run!.result.rows).toEqual([["Engineering", 2300], ["Sales", 500]]); // the Monitor bought after it was asked is in
    expect(await sends()).toMatchObject([{ on: "2026-11-09", refused: null }]);
    const emailed = await eventsOf(sql, C, { event: ["report.emailed"] });
    expect(emailed.map((e) => [e.who, e.details])).toEqual([[ID.ada, { report: "“Spend by team”", to: "ada@scheduled.example" }]]);
  });

  it("emails the author the table and its PDF, with today's numbers", async () => {
    const mails: Email[] = [];
    await sendOutbox(sql, async (m) => void mails.push(await renderMail(sql, m)), only);
    const mail = mails.find((e) => e.subject.startsWith("Spend by team"))!;
    expect(mail.to).toBe("ada@scheduled.example");
    expect(mail.subject).toBe("Spend by team · as of Mon, Nov 9");
    expect(mail.text).toContain("$2,300"); // the Monitor bought after it was asked is in
    expect(mail.text).toContain("3 purchases");
    expect(mail.replyTo).toBeUndefined(); // replies aren't taken on a report
    expect(mail.attachments).toHaveLength(1);
    expect(mail.attachments![0]!.name).toBe("Spend by team.pdf");
    expect(Buffer.from(mail.attachments![0]!.content.slice(0, 4)).toString()).toBe("%PDF");
    expect((await queued()).every((q) => q.sent_at)).toBe(true);
  });

  it("sends a missed Monday late, once, and nothing more until the next Monday", async () => {
    await tick(sql, at("2026-11-18T13:30:00Z"), only); // Wednesday: Monday Nov 16 was missed
    await tick(sql, at("2026-11-19T13:30:00Z"), only); // Thursday
    expect((await sends()).map((s) => s.on)).toEqual(["2026-11-09", "2026-11-16"]);
  });
});

describe("a report that can't be emailed", () => {
  it("sends its plain reason when its query no longer runs", async () => {
    const broken: ReportQuery = { ...BY_TEAM, groupBy: [{ column: "Purchases.Region" }] };
    const first = await asked("ada", "Spend by region", broken, { unit: "day" });
    await tick(sql, at("2026-11-20T13:30:00Z"), only);
    const [mine] = await sql.unsafe(`select s.refused from ${S}.report_sends s join ${S}.saved_reports r on r.id = s.saved where r.first_id = $1`, [first]);
    expect(mine!.refused).toBe("Purchases has no column “Region”.");
    const mail = (await queued()).find((m) => m.payload.kind === "refused")!;
    expect(mail.payload).toEqual({ kind: "refused", title: "Spend by region", reportId: first, reason: "Purchases has no column “Region”.", every: "Every day" });
  });

  it("stops, with nothing sent, when its author is no longer an admin", async () => {
    const first = await asked("priya", "Priya's spend", BY_TEAM, { unit: "day" });
    await sql.unsafe(`update ${S}.people set admin = false where id = $1`, [ID.priya]);
    await tick(sql, at("2026-11-21T13:30:00Z"), only);
    expect((await queued()).filter((m) => m.person === ID.priya)).toEqual([]);
    const [saved] = await sql.unsafe(`select stopped_why from ${S}.saved_reports where first_id = $1`, [first]);
    expect(saved!.stopped_why).toBe("Its author is no longer an admin.");
    const stopped = await eventsOf(sql, C, { event: ["report.unscheduled"] });
    expect(stopped.map((e) => [e.who, e.details])).toEqual([[null, { report: "“Priya's spend”", why: "Its author is no longer an admin." }]]);
  });

  it("is never sent from another company's job", async () => {
    const count = (await sends()).length;
    await sql.unsafe(`drop schema if exists ${schemaFor("t-scheduled-2")} cascade`);
    await setupCompany(sql, "t-scheduled-2", [{ id: ID.ada, name: "Ada Admin", email: "ada@other.example", admin: true }]);
    await tick(sql, at("2026-11-23T13:30:00Z"), { company: "t-scheduled-2" });
    expect(await sends()).toHaveLength(count);
  });
});
