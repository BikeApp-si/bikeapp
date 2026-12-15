import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { installApp, setupCompany } from "../kernel/company.ts";
import type { MorningItem } from "../kernel/morning.ts";
import { write } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { EmailError } from "../mail/send.ts";
import { sendOutbox, tick, type Mail } from "./tick.ts";

// Ported from Bike 1's server/jobs/tick.test.ts and outbox-retry.test.ts: the hourly tick in the company's time zone,
// the morning email once a day to each person something waits on, and the outbox sent after commit, a refused email
// kept and tried again. (How each email reads comes with F13.)

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-tick";
const S = schemaFor(C);
const ID = { ada: "00000000-0000-4000-8000-0000000000c1", priya: "00000000-0000-4000-8000-0000000000c2", maya: "00000000-0000-4000-8000-0000000000c3", omar: "00000000-0000-4000-8000-0000000000c4" };
const EMAIL = (n: keyof typeof ID) => `${n}@tick.example`;

const file = (): CapabilityFile => ({
  name: "Time off",
  icon: "calendar-days",
  sheets: [
    {
      id: "requests",
      name: "Requests",
      kind: "list",
      titleColumn: "who",
      row: { one: "request", many: "requests" },
      columns: [{ id: "who", name: "Who", type: "person", default: { kind: "creator" } }, { id: "status", name: "Status", type: "step" }],
      steps: [{ id: "submitted", name: "Submitted", start: true }, { id: "approved", name: "Approved" }, { id: "taken", name: "Taken", end: "final" }],
    },
  ],
  roles: [{ id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "team", scopeColumns: { requests: { column: "who" } } }],
  rules: [
    {
      id: "to_manager",
      text: "Requests go to the person’s manager.",
      reading: { when: "w", then: "t" },
      trigger: { kind: "enters_step", sheet: "requests", step: "submitted" },
      actions: [{ kind: "ask_person", managerOf: "who", step: "submitted", label: "Approve or decline" }, { kind: "notify", columns: ["who"], message: "Your request is with your manager." }],
      enabled: true,
    },
  ],
  later: [],
});

// Times in Chicago (CDT, UTC−5).
const at = (local: string) => new Date(`${local}-05:00`);
const sent: Mail[] = [];
const refused = new Set<string>();
const gone = new Set<string>();
const send = async (m: Mail) => {
  if (refused.has(m.to)) throw new Error("Postmark refused the email (422, 412)");
  if (gone.has(m.to)) throw new EmailError("Postmark refused the email (422, 406)", true);
  sent.push(m);
};
const only = { company: C };

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(
    sql,
    C,
    [
      { id: ID.ada, name: "Ada Admin", email: EMAIL("ada"), admin: true },
      { id: ID.priya, name: "Priya Shah", email: EMAIL("priya") },
      { id: ID.maya, name: "Maya Chen", email: EMAIL("maya"), manager: ID.priya },
      { id: ID.omar, name: "Omar Haddad", email: EMAIL("omar"), manager: ID.priya },
    ],
    { timeZone: "America/Chicago" },
  );
  await installApp(sql, C, { key: "time_off", id: "time_off", file: file() }, ID.ada, at("2026-10-20T09:00:00"));
  await write(sql, { company: C, person: ID.maya, way: "screen", today: "2026-10-26", now: at("2026-10-26T15:00:00") }, [{ kind: "add", app: "time_off", sheet: "requests", values: {} }]);
});

const to = (n: keyof typeof ID) => sent.filter((m) => m.to === EMAIL(n));

describe("the hourly tick and the outbox", () => {
  it("sends a rule's notify email once the write has committed", async () => {
    await sendOutbox(sql, send, only);
    expect(to("maya").map((m) => [m.kind, (m.payload as { message: string }).message])).toEqual([["notify", "Your request is with your manager."]]);
    await sendOutbox(sql, send, only);
    expect(to("maya")).toHaveLength(1);
  });

  it("queues no morning email before 07:00 in the company's time zone", async () => {
    await tick(sql, at("2026-10-27T06:30:00"), only);
    await sendOutbox(sql, send, only);
    expect(to("priya")).toEqual([]);
  });

  it("runs every company when none is named", async () => {
    await expect(tick(sql, at("2026-10-27T05:00:00"))).resolves.toBeUndefined();
  }, 60_000); // every test company's tables, brought up to the kernel first

  it("from 07:00, emails each person what waits on them, once a day, and nobody with nothing", async () => {
    await tick(sql, at("2026-10-27T07:05:00"), only);
    await tick(sql, at("2026-10-27T08:05:00"), only);
    await sendOutbox(sql, send, only);
    expect(to("priya")).toHaveLength(1);
    const mail = to("priya")[0]!.payload as { date: string; items: MorningItem[] };
    expect(mail.date).toBe("2026-10-27");
    expect(mail.items.map((i) => [i.appName, i.title, i.step, i.label])).toEqual([["Time off", "Maya Chen", "Submitted", "Approve or decline"]]);
    const logged = await sql.unsafe(`select on_date, items from ${S}.morning_emails where person = $1`, [ID.priya]);
    expect(logged.map((l) => [l.on_date, l.items])).toEqual([["2026-10-27", 1]]);
    expect(to("ada")).toEqual([]);
  });
});

describe("the outbox with a refused email", () => {
  it("sends the rest, keeps the refused one, and sends it once it's accepted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await write(sql, { company: C, person: ID.maya, way: "screen", today: "2026-10-28", now: at("2026-10-28T09:00:00") }, [{ kind: "add", app: "time_off", sheet: "requests", values: {} }]);
    await write(sql, { company: C, person: ID.omar, way: "screen", today: "2026-10-28", now: at("2026-10-28T09:05:00") }, [{ kind: "add", app: "time_off", sheet: "requests", values: {} }]);
    sent.length = 0;
    refused.add(EMAIL("maya"));
    await sendOutbox(sql, send, only);
    expect(sent.map((m) => m.to)).toEqual([EMAIL("omar")]);
    const waiting = async () => (await sql.unsafe(`select id from ${S}.outbox where sent_at is null`)).length;
    expect(await waiting()).toBe(1);
    refused.clear();
    await sendOutbox(sql, send, only);
    expect(sent.map((m) => m.to)).toEqual([EMAIL("omar"), EMAIL("maya")]);
    expect(await waiting()).toBe(0);
  });
});

describe("the outbox with an address that can never receive email", () => {
  it("lets the email go instead of trying it every minute", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await sendOutbox(sql, send, only);
    sent.length = 0;
    gone.add(EMAIL("maya"));
    await write(sql, { company: C, person: ID.maya, way: "screen", today: "2026-10-28", now: at("2026-10-28T11:00:00") }, [{ kind: "add", app: "time_off", sheet: "requests", values: {} }]);
    await sendOutbox(sql, send, only);
    gone.clear();
    await sendOutbox(sql, send, only);
    expect(sent).toEqual([]);
    expect((await sql.unsafe(`select id from ${S}.outbox where sent_at is null`)).length).toBe(0);
  });
});

describe("one app's notify messages to one person at once", () => {
  it("go as one email listing each row, not an email a row", async () => {
    await sendOutbox(sql, send, only);
    sent.length = 0;
    for (const t of ["10:00", "10:01"])
      await write(sql, { company: C, person: ID.maya, way: "screen", today: "2026-10-29", now: at(`2026-10-29T${t}:00`) }, [{ kind: "add", app: "time_off", sheet: "requests", values: {} }]);
    await sendOutbox(sql, send, only);
    expect(sent.map((m) => [m.to, m.kind])).toEqual([[EMAIL("maya"), "notify_many"]]);
    const p = sent[0]!.payload as { appName: string; items: { message: string }[] };
    expect([p.appName, p.items.map((i) => i.message)]).toEqual(["Time off", ["Your request is with your manager.", "Your request is with your manager."]]);
    expect((await sql.unsafe(`select id from ${S}.outbox where sent_at is null`)).length).toBe(0);
  });
});
