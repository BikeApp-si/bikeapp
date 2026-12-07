import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../../db.ts";
import { schemaFor } from "../../tables/apply.ts";
import { setupCompany } from "../company.ts";
import { eventsOf } from "../events.ts";
import { checkEvery, dueOn, everyWords, listSaved, nextSend, owedOn, savedState, saveForLater, setSchedule, unsave } from "./saved.ts";
import type { ReportResult } from "./schema.ts";
import { getReport, runsOf, saveReport, type Who } from "./store.ts";

// Report runs kept with their author, and saved and scheduled reports (F7), from Bike 1's report/store.test.ts and
// report/saved.test.ts: only the admin who asked reads, saves, lists and schedules a report; each change is an event;
// a schedule is checked before it is kept.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-saved-reports";
const OTHER = "t-saved-reports-2";
const ID = { ada: "00000000-0000-4000-8000-0000000006a1", priya: "00000000-0000-4000-8000-0000000006a2", maya: "00000000-0000-4000-8000-0000000006a3" };
type Person = keyof typeof ID;
const result: ReportResult = { columns: [{ name: "Team", format: "text" }], rows: [["Engineering"]], sources: [{ capability: "Spend", sheet: "Purchases", name: "Purchases", read: 128, leftOut: 6 }] };
const query = { from: [], join: [], where: null, groupBy: [], measures: [], computed: [], orderBy: [], limit: null };
const MON = new Date("2026-11-09T13:30:00Z"); // Mon Nov 9, 07:30 in Chicago
const w = (who: Person, now?: Date, company = C): Who => ({ company, person: ID[who], ...(now ? { now } : {}) });
let chats = 0;
const chatId = () => `00000000-0000-4000-9000-${String(++chats).padStart(12, "0")}`;

async function ask(who: Person, title: string, company = C) {
  const chat = chatId();
  const first = await sql.begin((tx) => saveReport(tx, w(who, undefined, company), { chatId: chat, title, query, chart: "bar", how: [], missing: null, sentence: "Done.", result }));
  const again = await sql.begin((tx) => saveReport(tx, w(who, undefined, company), { chatId: chat, firstId: first.id, title, query, chart: "bar", how: [], missing: null, sentence: "Again.", result }));
  return { chatId: chat, first: first.id, again: again.id };
}
const events = async (chat: string) => (await eventsOf(sql, C, { chat, event: ["report.saved", "report.unsaved", "report.scheduled", "report.unscheduled"] })).map((e) => ({ event: e.event, details: e.details }));

beforeAll(async () => {
  for (const c of [C, OTHER]) await sql.unsafe(`drop schema if exists ${schemaFor(c)} cascade`);
  await setupCompany(
    sql,
    C,
    [
      { id: ID.ada, name: "Ada Admin", email: "ada@saved.example", admin: true },
      { id: ID.priya, name: "Priya Nair", email: "priya@saved.example", admin: true },
      { id: ID.maya, name: "Maya Chen", email: "maya@saved.example" },
    ],
    { timeZone: "America/Chicago" },
  );
  await setupCompany(sql, OTHER, [{ id: ID.ada, name: "Ada Admin", email: "ada@other.example", admin: true }]);
});

describe("report runs", () => {
  it("are kept with their author, logged as report.ran, and Run again adds one", async () => {
    const r = await ask("ada", "Spend by team, Q4");
    const runs = await sql.begin((tx) => runsOf(tx, w("ada"), r.first));
    expect(runs.map((x) => x.firstId)).toEqual([null, r.first]);
    const ran = await eventsOf(sql, C, { event: ["report.ran"], chat: r.chatId });
    expect(ran[0]).toMatchObject({ who: ID.ada, chat: r.chatId, details: { report: "“Spend by team, Q4”", rowsRead: 128 } });
    await expect(sql.begin((tx) => getReport(tx, w("priya"), r.first))).rejects.toThrow("That report doesn't exist.");
    await expect(sql.begin((tx) => getReport(tx, w("maya"), r.first))).rejects.toThrow("Only admins can do that.");
  });
});

describe("schedules", () => {
  it("are every day, every week on a weekday or every month on a day; anything else is refused in plain words", () => {
    expect(checkEvery({ unit: "week", weekday: 1, extra: true })).toEqual({ unit: "week", weekday: 1 });
    expect(() => checkEvery({ unit: "week", weekday: 8 })).toThrow("Choose a day of the week.");
    expect(() => checkEvery({ unit: "month", day: 0 })).toThrow("Choose a day of the month, from the 1st to the 31st.");
    expect(() => checkEvery({ unit: "hour" })).toThrow("Choose every day, every week or every month.");
    expect(() => checkEvery(null)).toThrow("Choose every day, every week or every month.");
    expect([{ unit: "day" as const }, { unit: "week" as const, weekday: 1 }, { unit: "month" as const, day: 1 }].map(everyWords)).toEqual(["Every day", "Every Monday", "Every month on the 1st"]);
  });

  it("send on their dates; the 31st sends on a short month's last day", () => {
    expect(dueOn({ unit: "week", weekday: 1 }, "2026-11-09")).toBe(true);
    expect(dueOn({ unit: "week", weekday: 1 }, "2026-11-10")).toBe(false);
    expect(dueOn({ unit: "month", day: 31 }, "2026-11-30")).toBe(true);
    expect(nextSend({ unit: "week", weekday: 1 }, "2026-11-10")).toBe("2026-11-16");
  });

  it("owe one send for the latest date in the last week, never before the schedule was set", () => {
    const monday = { unit: "week" as const, weekday: 1 };
    expect(owedOn(monday, "2026-11-01", "2026-11-11")).toBe("2026-11-09");
    expect(owedOn(monday, "2026-11-10", "2026-11-11")).toBeNull();
    expect(owedOn({ unit: "day" }, "2026-11-01", "2026-11-11")).toBe("2026-11-11");
  });
});

describe("saving a report", () => {
  it("lists it on Reports by its latest run, logs report.saved once, and unsaving takes it off and stops its emails", async () => {
    const r = await ask("ada", "Spend by team");
    await saveForLater(sql, w("ada"), r.again);
    await saveForLater(sql, w("ada"), r.first); // the same report: nothing new
    expect(await listSaved(sql, w("ada"))).toMatchObject([{ reportId: r.again, title: "Spend by team", apps: "Spend", emailed: "", chatId: r.chatId }]);

    await setSchedule(sql, w("ada", MON), r.first, { unit: "week", weekday: 1 });
    expect((await listSaved(sql, w("ada")))[0]!.emailed).toBe("Every Monday");
    // Set on Monday after 07:00: the next one is the Monday after, and the job agrees nothing is owed that Monday.
    expect(await savedState(sql, w("ada", MON), r.again)).toEqual({ saved: true, every: { unit: "week", weekday: 1 }, next: "Mon, Nov 16" });
    const [row] = await sql.unsafe(`select every_since::text as since from ${schemaFor(C)}.saved_reports where first_id = $1`, [r.first]);
    expect(owedOn({ unit: "week", weekday: 1 }, row!.since, "2026-11-09")).toBeNull();

    await unsave(sql, w("ada"), r.again);
    expect(await listSaved(sql, w("ada"))).toEqual([]);
    expect(await savedState(sql, w("ada"), r.again)).toEqual({ saved: false, every: null, next: null });
    await saveForLater(sql, w("ada"), r.again);
    expect((await listSaved(sql, w("ada")))[0]!.emailed).toBe("");

    expect(await events(r.chatId)).toEqual([
      { event: "report.saved", details: { report: "“Spend by team”" } },
      { event: "report.scheduled", details: { report: "“Spend by team”", every: "Every Monday" } },
      { event: "report.unsaved", details: { report: "“Spend by team”" } },
      { event: "report.saved", details: { report: "“Spend by team”" } },
    ]);
    await unsave(sql, w("ada"), r.again);
  });

  it("must be saved before it is scheduled; a bad schedule is refused; stopping it is logged", async () => {
    const r = await ask("ada", "Cloud spend");
    await expect(setSchedule(sql, w("ada"), r.first, { unit: "day" })).rejects.toThrow("Save the report first.");
    await saveForLater(sql, w("ada"), r.first);
    await expect(setSchedule(sql, w("ada"), r.first, { unit: "week", weekday: 9 })).rejects.toThrow("Choose a day of the week.");
    await setSchedule(sql, w("ada"), r.first, { unit: "month", day: 1 });
    await setSchedule(sql, w("ada"), r.first, null);
    expect((await events(r.chatId)).map((e) => e.event)).toEqual(["report.saved", "report.scheduled", "report.unscheduled"]);
    await unsave(sql, w("ada"), r.first);
  });
});

describe("only the admin who asked", () => {
  it("saves, schedules and sees a saved report: another admin and an employee are refused", async () => {
    const r = await ask("ada", "November starters");
    await saveForLater(sql, w("ada"), r.first);
    for (const who of ["priya", "maya"] as const) {
      await expect(saveForLater(sql, w(who), r.first)).rejects.toThrow();
      await expect(unsave(sql, w(who), r.first)).rejects.toThrow();
      await expect(setSchedule(sql, w(who), r.first, { unit: "day" })).rejects.toThrow();
      await expect(savedState(sql, w(who), r.first)).rejects.toThrow();
    }
    await expect(listSaved(sql, w("maya"))).rejects.toThrow("Only admins can do that.");
    expect(await listSaved(sql, w("priya"))).toEqual([]);
    const mine = await ask("priya", "Hiring this month");
    await saveForLater(sql, w("priya"), mine.first);
    expect((await listSaved(sql, w("priya"))).map((s) => s.title)).toEqual(["Hiring this month"]);
    expect((await listSaved(sql, w("ada"))).map((s) => s.title)).not.toContain("Hiring this month");
  });

  it("never in another company", async () => {
    const r = await ask("ada", "Spend elsewhere");
    await expect(saveForLater(sql, w("ada", undefined, OTHER), r.first)).rejects.toThrow("That report doesn't exist.");
  });
});
