import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { sendOutbox, tick, type Mail } from "../jobs/tick.ts";
import { dayIn } from "../lib/format.ts";
import { renderMail } from "../mail/render.ts";
import type { Email } from "../mail/send.ts";
import { schemaFor } from "../tables/apply.ts";
import { startChat } from "./chats.ts";
import { installApp, setupCompany } from "./company.ts";
import { logEvent } from "./events.ts";
import { asPerson } from "./reads.ts";
import { addAdmin } from "./settings.ts";
import { addDays, weekRange, weekSummary, type Weekly } from "./weekly.ts";
import { importRows, write, type Op } from "./write.ts";

// Ported from Bike 1's weekly.test.ts (M34) · What changed this week, through the hourly job: on a Monday from 07:00
// in the company's time zone each admin gets one email about last week (Monday to Sunday), counted by the kernel for
// the apps that admin can see, in fixed sentences. A quiet week sends a short one. Nobody else gets it; nothing on
// other days. How the email reads comes with F13: here the queued summary is checked.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-weekly";
const OTHER = "t-weekly-other";
const S = schemaFor(C);
const ID = { ada: "00000000-0000-4000-8000-0000000000e1", priya: "00000000-0000-4000-8000-0000000000e2", maya: "00000000-0000-4000-8000-0000000000e3", omar: "00000000-0000-4000-8000-0000000000e4" };
const EMAIL = (n: keyof typeof ID) => `${n}@weekly.example`;
const TZ = "America/Chicago";
const at = (iso: string) => new Date(iso);
const IN_WEEK = at("2026-11-03T16:00:00Z"); // Tue Nov 3, 10:00 in Chicago
const MONDAY_0630 = at("2026-11-09T12:30:00Z");
const MONDAY_0730 = at("2026-11-09T13:30:00Z");

const spendFile = (): CapabilityFile => ({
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
        { id: "amount", name: "Amount", type: "money" },
        { id: "who", name: "Who", type: "person", default: { kind: "creator" } },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [{ id: "submitted", name: "Submitted", start: true }, { id: "approved", name: "Approved", end: "final" }],
    },
    {
      id: "vendors",
      name: "Vendors",
      kind: "list",
      titleColumn: "name",
      row: { one: "vendor", many: "vendors" },
      columns: [{ id: "name", name: "Name", type: "text", required: true }],
    },
  ],
  roles: [
    { id: "admins", name: "Admins", members: { kind: "people", people: [ID.ada, ID.priya] }, can: ["see", "add", "edit", "move_steps"], scope: "all" },
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], sheets: ["purchases"], scope: "own", scopeColumns: { purchases: { column: "who" } } },
  ],
  rules: [
    { id: "ask_priya", text: "A new purchase waits on Priya.", reading: { when: "w", then: "t" }, trigger: { kind: "row_created", sheet: "purchases" }, actions: [{ kind: "ask_person", person: ID.priya, step: "submitted", label: "Approve it" }], enabled: true },
    // Off, so the tick never runs it; its stop below is recorded as the kernel records one (repeats.ts).
    {
      id: "rent",
      text: "Every month on the 1st, add the rent.",
      reading: { when: "w", then: "t" },
      trigger: { kind: "repeats", sheet: "purchases", every: { unit: "month", day: 1 } },
      actions: [{ kind: "create_row_in", target: { sheet: "purchases" }, map: { what: "Rent", amount: 100000, who: ID.ada } }],
      enabled: false,
    },
  ],
  later: [],
});

// An app only Ada can see.
const boardFile = (): CapabilityFile => ({
  name: "Board",
  icon: "landmark",
  sheets: [{ id: "minutes", name: "Minutes", kind: "list", titleColumn: "title", row: { one: "minute", many: "minutes" }, columns: [{ id: "title", name: "Title", type: "text", required: true }] }],
  roles: [{ id: "ada", name: "Ada", members: { kind: "people", people: [ID.ada] }, can: ["see", "add"], scope: "all" }],
  rules: [],
  later: [],
});

const ctx = (company: string, who: keyof typeof ID, when: Date) => ({ company, person: ID[who], way: "screen" as const, today: dayIn(when, TZ), now: when });
const add = async (who: keyof typeof ID, when: Date, app: string, sheet: string, values: Record<string, unknown>, company = C) =>
  (await write(sql, ctx(company, who, when), [{ kind: "add", app, sheet, values } as Op])).rows[0]!;
const summary = (who: keyof typeof ID, weekOf = "2026-11-02") => asPerson(sql, C, ID[who], MONDAY_0730, (call) => weekSummary(call, weekOf, MONDAY_0730));
const only = { company: C };
const summaries = async () => (await sql.unsafe<{ person: string; payload: Weekly }[]>(`select person, payload from ${S}.outbox where kind = 'weekly' order by seq`)).map((o) => ({ personId: o.person, week: o.payload }));
const sent: Mail[] = [];
const emails: Email[] = [];
const send = async (m: Mail) => {
  sent.push(m);
  emails.push(await renderMail(sql, m));
};

async function company(name: string) {
  await sql.unsafe(`drop schema if exists ${schemaFor(name)} cascade`);
  await setupCompany(
    sql,
    name,
    [
      { id: ID.ada, name: "Ada Admin", email: EMAIL("ada"), admin: true },
      { id: ID.priya, name: "Priya Shah", email: EMAIL("priya") },
      { id: ID.maya, name: "Maya Chen", email: EMAIL("maya"), manager: ID.priya },
      { id: ID.omar, name: "Omar Haddad", email: EMAIL("omar"), manager: ID.priya },
    ],
    { timeZone: TZ },
  );
}

beforeAll(async () => {
  await company(C);
  await company(OTHER);
  const before = at("2026-10-20T15:00:00Z");
  await addAdmin(sql, C, ID.ada, ID.priya, before);
  await installApp(sql, C, { key: "spend", id: "spend", file: spendFile() }, ID.ada, before);
  await installApp(sql, C, { key: "board", id: "board", file: boardFile() }, ID.ada, before);

  // Last week, Monday Nov 2 to Sunday Nov 8 in Chicago.
  const laptop = await add("maya", IN_WEEK, "spend", "purchases", { what: "Laptop", amount: 200000 });
  await add("maya", IN_WEEK, "spend", "purchases", { what: "Monitor", amount: 30000 });
  await add("ada", IN_WEEK, "spend", "vendors", { name: "Dell" });
  await importRows(sql, ctx(C, "ada", IN_WEEK), "spend", "vendors", [{ values: { name: "Apple" } }, { values: { name: "Lenovo" } }]);
  const thu = at("2026-11-04T16:00:00Z");
  await write(sql, ctx(C, "ada", thu), [{ kind: "move", app: "spend", sheet: "purchases", row: laptop, step: "approved" }]);
  await add("ada", IN_WEEK, "board", "minutes", { title: "October board" });
  // A repeating rule that added nothing, as the kernel records it (repeats.ts).
  const run = randomUUID();
  await sql.unsafe(`insert into ${S}.change_sets (id, at, who, way) values ($1, $2, null, 'rule')`, [run, "2026-11-05T12:00:00Z"]);
  await sql.unsafe(`insert into ${S}.rule_runs (change_set, n, app, rule, row_id, on_date, did, stopped) values ($1, 1, 'spend', 'rent', null, '2026-11-01', 'nothing added', 'Amount must be a number.')`, [run]);
  // Outside the week: Sunday Nov 1 at 23:00 in Chicago, and Monday Nov 9.
  await add("ada", at("2026-11-02T05:00:00Z"), "spend", "vendors", { name: "Before" });
  await add("ada", at("2026-11-09T07:00:00Z"), "spend", "vendors", { name: "After" });
  // Another company's busy week.
  await installApp(sql, OTHER, { key: "spend", id: "spend", file: { ...spendFile(), roles: [{ id: "all", name: "All", members: { kind: "everyone" }, can: ["see", "add"], scope: "all" }], rules: [] } }, ID.ada, before);
  await add("ada", IN_WEEK, "spend", "vendors", { name: "Theirs" }, OTHER);
}, 60_000);

describe("the week in words", () => {
  it("names its week as people write it", () => {
    expect(weekRange("2026-11-02")).toBe("Nov 2–8");
    expect(weekRange("2026-10-26")).toBe("Oct 26–Nov 1");
    expect(weekRange("2026-10-26", { dates: "dmy" } as never)).toBe("26 Oct–1 Nov");
    expect(weekRange("2026-11-02", { dates: "dmy" } as never)).toBe("2–8 Nov");
    expect(addDays("2026-11-09", -7)).toBe("2026-11-02");
  });

  it("counts last week for Ada: per app what was added and moved on, the rules, what stopped, what waited longest", async () => {
    expect(await summary("ada")).toMatchObject({
      range: "Nov 2–8",
      days: "Monday Nov 2 to Sunday Nov 8",
      added: [
        { app: "Spend", text: "2 purchases and 3 vendors added, 2 of them from imports · 1 moved on, 1 to Approved" },
        { app: "Board", text: "1 minute added" },
      ],
      rules: "Rules ran 2 times, in Spend.",
      stopped: [{ app: "Spend", text: "“Every month on the 1st, add the rent.” added nothing on Nov 1: Amount must be a number." }],
      waiting: [{ app: "Spend", title: "Monitor", text: "waits on Priya Shah · 5 days in Submitted", appId: "spend", sheetId: "purchases" }],
      quiet: false,
    });
  });

  it("is the same every time it is counted", async () => {
    const once = await summary("ada");
    expect(await summary("ada")).toEqual(once);
  });

  it("leaves out an app the admin can't see; only admins can ask", async () => {
    expect((await summary("priya")).added.map((a) => a.app)).toEqual(["Spend"]);
    await expect(summary("maya")).rejects.toThrow("Only admins");
  });
});

describe("a scheduled report that couldn't run", () => {
  it("is listed for its author only: another admin's report chats aren't theirs to read", async () => {
    const { chatId } = await startChat(sql, { company: C, person: ID.ada, now: IN_WEEK }, "report", { text: "Spend by region?" });
    await logEvent(sql, C, { at: at("2026-11-06T13:30:00Z"), who: ID.ada, app: "spend", event: "report.emailed", details: { report: "“Spend by region”", to: EMAIL("ada"), problem: "Purchases has no Region column." }, chat: chatId });
    expect((await summary("ada")).stopped.map((s) => s.text)).toContain("“Spend by region” was emailed without its numbers: Purchases has no Region column.");
    expect((await summary("priya")).stopped.map((s) => s.text)).toEqual(["“Every month on the 1st, add the rent.” added nothing on Nov 1: Amount must be a number."]);
  });
});

describe("the Monday email", () => {
  it("waits for Monday 07:00, then queues one for each admin and nobody else, once", async () => {
    await tick(sql, at("2026-11-08T13:30:00Z"), only); // Sunday
    await tick(sql, MONDAY_0630, only);
    expect(await summaries()).toEqual([]);
    await tick(sql, MONDAY_0730, only);
    await tick(sql, at("2026-11-09T14:30:00Z"), only); // again at 08:30: nothing new
    await tick(sql, at("2026-11-10T13:30:00Z"), only); // Tuesday: nothing
    const queued = await summaries();
    expect(queued.map((q) => q.personId).sort()).toEqual([ID.ada, ID.priya].sort());
    expect(queued.every((q) => q.week.weekOf === "2026-11-02")).toBe(true);
    const rows = await sql.unsafe(`select week_of, quiet from ${S}.weekly_emails`);
    expect(rows.map((r) => ({ weekOf: r.week_of, quiet: r.quiet }))).toEqual([{ weekOf: "2026-11-02", quiet: false }, { weekOf: "2026-11-02", quiet: false }]);
  });

  it("emails it in fixed words, each line as counted", async () => {
    await sendOutbox(sql, send, only);
    const weekly = sent.filter((m) => m.kind === "weekly");
    const ada = weekly.find((m) => m.to === EMAIL("ada"))!.payload as Weekly;
    expect(ada.range).toBe("Nov 2–8");
    expect(ada.days).toBe("Monday Nov 2 to Sunday Nov 8");
    expect(ada.added).toContainEqual({ app: "Spend", text: "2 purchases and 3 vendors added, 2 of them from imports · 1 moved on, 1 to Approved" });
    expect(ada.added).toContainEqual({ app: "Board", text: "1 minute added" });
    expect(ada.rules).toBe("Rules ran 2 times, in Spend.");
    expect(ada.waiting.map((w) => `${w.app}  ${w.title} · ${w.text}`)).toContain("Spend  Monitor · waits on Priya Shah · 5 days in Submitted");
    const priya = weekly.find((m) => m.to === EMAIL("priya"))!.payload as Weekly;
    expect(JSON.stringify(priya)).not.toContain("Board");
    expect(weekly.filter((m) => [EMAIL("maya"), EMAIL("omar")].includes(m.to))).toEqual([]);
    expect(weekly.some((m) => JSON.stringify(m.payload).includes("Theirs"))).toBe(false);
    const mail = emails.find((e) => e.to === EMAIL("ada") && e.subject.startsWith("What changed"))!;
    expect(mail.subject).toMatch(/^What changed at .+, Nov 2–8$/);
    expect(mail.text).toContain("here is what changed in Bike last week, Monday Nov 2 to Sunday Nov 8.");
    expect(mail.text).toContain("Spend  2 purchases and 3 vendors added, 2 of them from imports · 1 moved on, 1 to Approved");
    expect(mail.text).toContain("Board  1 minute added");
    expect(mail.text).toContain("Rules ran 2 times, in Spend.");
    expect(mail.text).toContain("Spend  Monitor · waits on Priya Shah · 5 days in Submitted");
    expect(mail.html).toContain("Open the Audit log");
  }, 30_000);

  it("sends a short one after a quiet week, still listing what waits", async () => {
    await tick(sql, at("2026-11-16T13:30:00Z"), only); // Monday Nov 16: Nov 9–15 had only "After", early on the 9th
    const week = (await summaries()).find((q) => q.personId === ID.priya && q.week.weekOf === "2026-11-09")!.week;
    expect(week).toMatchObject({ added: [{ app: "Spend", text: "1 vendor added" }], quiet: false });

    await tick(sql, at("2026-11-23T13:30:00Z"), only); // Monday Nov 23: Nov 16–22 had nothing
    sent.length = 0;
    await sendOutbox(sql, send, only);
    const quiet = sent.map((m) => m.payload as Weekly).find((w, i) => sent[i]!.kind === "weekly" && sent[i]!.to === EMAIL("ada") && w.weekOf === "2026-11-16")!;
    expect(quiet).toMatchObject({ range: "Nov 16–22", days: "Monday Nov 16 to Sunday Nov 22", added: [], rules: null, stopped: [], quiet: true });
    expect(quiet.waiting.map((w) => `${w.title} · ${w.text}`)).toContain("Monitor · waits on Priya Shah · 19 days in Submitted");
    const mail = emails.find((e) => e.to === EMAIL("ada") && e.subject.includes("quiet week"))!;
    expect(mail.subject).toMatch(/^A quiet week at .+, Nov 16–22$/);
    expect(mail.text).toContain("nothing changed in Bike last week, Monday Nov 16 to Sunday Nov 22: no rows were added or moved and no rules ran.");
    expect(mail.text).toContain("Waiting longest");
  }, 30_000);
});
