import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { eventsOf } from "./events.ts";
import { automatic, NO_READER, ownWords, readReplyAddress, replyAddress, senderChecked, takeReply, type Inbound, type Reader, type ReplyMail } from "./replies.ts";
import { undo, write } from "./write.ts";

// Email replies (plan §9j, F13): a reply in a person's own words becomes changes through the kernel, with their own
// access, and Bike answers in the thread with each change and its Undo, and what it skipped and why. Only on an email
// Bike sent to that one person, only from them, never a delete, Customize, settings or people, at most 20 changes a
// reply and 30 replies a day. The reader (the AI, F16) is a stand-in here: it returns planned changes only.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-replies";
const S = schemaFor(C);
const ID = { ada: "00000000-0000-4000-8000-0000000009a1", priya: "00000000-0000-4000-8000-0000000009a2", maya: "00000000-0000-4000-8000-0000000009a3", omar: "00000000-0000-4000-8000-0000000009a4" };
const EMAIL = (n: keyof typeof ID) => `${n}@replies.example`;
const ENV = { REPLY_SIGNING_KEY: "test-signing-key", REPLY_DOMAIN: "reply.bikeapp.si" };
const NOW = new Date("2026-10-27T14:00:00Z");

const file: CapabilityFile = {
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
  roles: [{ id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit", "move_steps"], scope: "team", scopeColumns: { requests: { column: "who" } } }],
  rules: [],
  later: [],
};

const ctx = (n: keyof typeof ID) => ({ company: C, person: ID[n], way: "screen" as const, today: "2026-10-27", now: NOW });
let maya: string;
let ada: string;

// An email Bike sent, as the outbox keeps it: its number makes its reply address.
async function sentTo(n: keyof typeof ID, kind = "morning"): Promise<string> {
  const [o] = await sql.unsafe<{ seq: string }[]>(`insert into ${S}.outbox (person, kind, payload, sent_at) values ($1, $2, '{}', now()) returning seq::text`, [ID[n], kind]);
  return replyAddress(C, o!.seq, ENV)!;
}

let messages = 0;
const reply = (to: string, text: string, more: Partial<Inbound> = {}): Inbound => ({
  from: EMAIL("priya"),
  to: [to],
  subject: "Re: 1 thing waits on you at Replies",
  messageId: `<m${++messages}@mail.example>`,
  text,
  headers: [{ name: "Received-SPF", value: "Pass (sender SPF authorized) identity=mailfrom" }],
  attachments: [],
  ...more,
});
const reading = (changes: unknown[], skipped: { what: string; why: string }[] = []): Reader => vi.fn(async () => ({ changes, skipped }));
const answers = async () => (await sql.unsafe<{ payload: ReplyMail; person: string }[]>(`select person, payload from ${S}.outbox where kind = 'reply' order by seq`)).map((a) => a);
const row = async (id: string) => (await sql.unsafe(`select days::int as days, status from ${S}.${'"time_off__requests"'} where __id = $1`, [id]))[0];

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
  await installApp(sql, C, { key: "time_off", id: "time_off", file }, ID.ada, new Date("2026-10-20T14:00:00Z"));
  maya = (await write(sql, ctx("maya"), [{ kind: "add", app: "time_off", sheet: "requests", values: { days: 5 } }])).rows[0]!;
  ada = (await write(sql, ctx("ada"), [{ kind: "add", app: "time_off", sheet: "requests", values: { days: 2 } }])).rows[0]!;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("the reply address", () => {
  it("is signed for one company and one email, and a changed one isn't read", () => {
    const a = replyAddress("fernwood", 42, ENV)!;
    expect(a).toMatch(/^fernwood\.42\.[0-9a-f]{16}@reply\.bikeapp\.si$/);
    expect(readReplyAddress(a, ENV)).toEqual({ company: "fernwood", seq: "42" });
    expect(readReplyAddress(a.replace(".42.", ".43."), ENV)).toBeNull();
    expect(readReplyAddress(a.replace("fernwood", "acme"), ENV)).toBeNull();
    expect(readReplyAddress(a, { ...ENV, REPLY_SIGNING_KEY: "another" })).toBeNull();
    expect(replyAddress("fernwood", 42, {})).toBeUndefined(); // replies aren't taken without the key
  });
});

describe("a reply's own words", () => {
  it("leave out the quoted email and the signature", () => {
    const m = reply("x", "Approved, but make it 3 days.\n\n--\nPriya\n\nOn Tue, Oct 27, Bike wrote:\n> 1 thing waits on you");
    expect(ownWords(m)).toBe("Approved, but make it 3 days.");
    expect(ownWords({ ...m, stripped: "Just this." })).toBe("Just this.");
  });

  it("are taken only from a confirmed sender, and never from an automatic reply", () => {
    const m = reply("x", "ok");
    expect(senderChecked(m)).toBe(true);
    expect(senderChecked({ ...m, headers: [{ name: "Received-SPF", value: "Fail" }] })).toBe(false);
    expect(senderChecked({ ...m, headers: [{ name: "Authentication-Results", value: "mx.example; dkim=pass header.d=replies.example" }] })).toBe(true);
    expect(senderChecked({ ...m, headers: [{ name: "Authentication-Results", value: "mx.example; dkim=pass header.d=elsewhere.example" }] })).toBe(false);
    expect(automatic({ ...m, headers: [{ name: "Auto-Submitted", value: "auto-replied" }] })).toBe(true);
    expect(automatic({ ...m, headers: [{ name: "Precedence", value: "bulk" }] })).toBe(true);
    expect(automatic(m)).toBe(false);
  });
});

describe("a reply to a morning email", () => {
  it("becomes changes made as the person, by email, each with its Undo, and the rest skipped with the reason", async () => {
    const to = await sentTo("priya");
    const read = reading(
      [
        { kind: "move", app: "time_off", sheet: "requests", row: maya, step: "approved" },
        { kind: "change", app: "time_off", sheet: "requests", row: maya, values: { days: 3 } },
        { kind: "delete", app: "time_off", sheet: "requests", row: maya },
        { kind: "customize", app: "time_off" },
      ],
      [{ what: "“and tell Omar”", why: "Bike doesn't send messages for you." }],
    );
    const taken = await takeReply(sql, reply(to, "Approved, but make it 3 days. Delete the old one and tell Omar.\n\nOn Tue wrote:\n> quoted"), read, NOW, ENV);
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ person: ID.priya, text: "Approved, but make it 3 days. Delete the old one and tell Omar.", about: expect.objectContaining({ kind: "morning" }) }));
    expect(taken).toMatchObject({
      taken: true,
      done: [{ text: "Moved Maya Chen in Time off to Approved" }, { text: "Changed Days on Maya Chen in Time off" }],
      skipped: [
        { what: "“and tell Omar”", why: "Bike doesn't send messages for you." },
        { what: "A delete", why: "Rows aren't deleted by email. Open Bike to delete it." },
        { what: "A customize", why: "Apps are changed in Customize, not by email." },
      ],
    });
    expect(await row(maya)).toEqual({ days: 3, status: "approved" });
    const sets = await sql.unsafe(`select who, way from ${S}.change_sets where id = any($1::uuid[])`, [taken.taken ? taken.done.map((d) => d.changeSet) : []]);
    expect(sets).toEqual([{ who: ID.priya, way: "email" }, { who: ID.priya, way: "email" }]);

    const [answer] = await answers();
    expect(answer).toMatchObject({ person: ID.priya, payload: { subject: "Re: 1 thing waits on you at Replies", inReplyTo: `<m${messages}@mail.example>` } });
    expect(answer!.payload.done).toHaveLength(2);
    expect((await eventsOf(sql, C, { event: ["email.replied"] })).map((e) => [e.who, e.details])).toEqual([[ID.priya, { changes: 2, skipped: 3 }]]);

    // Each one undone on its own, by the person who made it.
    await undo(sql, ctx("priya"), (taken as { done: { changeSet: string }[] }).done[1]!.changeSet);
    expect(await row(maya)).toEqual({ days: 5, status: "approved" });
  });

  it("can't reach a row the person can't see", async () => {
    const taken = await takeReply(sql, reply(await sentTo("priya"), "Approve Ada's too."), reading([{ kind: "move", app: "time_off", sheet: "requests", row: ada, step: "approved" }]), NOW, ENV);
    expect(taken).toMatchObject({ taken: true, done: [], skipped: [{ what: "A change", why: "That row doesn't exist, or you can't see it." }] });
    expect(await row(ada)).toEqual({ days: 2, status: "submitted" });
  });

  it("takes at most 20 changes", async () => {
    const many = Array.from({ length: 22 }, (_, i) => ({ kind: "change", app: "time_off", sheet: "requests", row: maya, values: { days: i + 1 } }));
    const taken = await takeReply(sql, reply(await sentTo("priya"), "Lots."), reading(many), NOW, ENV);
    expect(taken).toMatchObject({ taken: true, skipped: [{ what: "2 more changes", why: "Bike takes at most 20 changes from one reply." }] });
    expect((taken as { done: unknown[] }).done).toHaveLength(20);
  });

  it("says plainly when there is nothing to read, or no reader yet", async () => {
    expect(await takeReply(sql, reply(await sentTo("priya"), "> only the quote"), reading([]), NOW, ENV)).toMatchObject({ skipped: [{ why: "It had no words of your own above the quoted email." }] });
    expect(await takeReply(sql, reply(await sentTo("priya"), "Approve it."), NO_READER, NOW, ENV)).toMatchObject({ done: [], skipped: [{ what: "Your reply" }] });
  });
});

describe("a reply Bike doesn't read", () => {
  it("is one from anyone but the person it was sent to, or with an unconfirmed sender", async () => {
    const to = await sentTo("priya");
    const read = reading([{ kind: "move", app: "time_off", sheet: "requests", row: maya, step: "taken" }]);
    expect(await takeReply(sql, reply(to, "ok", { from: EMAIL("omar") }), read, NOW, ENV)).toEqual({ taken: false, why: "not from the person it was sent to" });
    expect(await takeReply(sql, reply(to, "ok", { headers: [{ name: "Received-SPF", value: "Softfail" }] }), read, NOW, ENV)).toEqual({ taken: false, why: "the sender's address wasn't confirmed (SPF or DKIM)" });
    expect(await takeReply(sql, reply(to, "ok", { headers: [...reply(to, "").headers, { name: "Auto-Submitted", value: "auto-replied" }] }), read, NOW, ENV)).toEqual({ taken: false, why: "an automatic reply" });
    expect(await takeReply(sql, reply(to.replace(/\.[0-9a-f]{16}@/, ".0000000000000000@"), "ok"), read, NOW, ENV)).toEqual({ taken: false, why: "not sent to a signed reply address" });
    expect(read).not.toHaveBeenCalled();
  });

  it("is one to a report's email, and the same email posted twice", async () => {
    const read = reading([]);
    expect(await takeReply(sql, reply(await sentTo("priya", "report"), "ok"), read, NOW, ENV)).toEqual({ taken: false, why: "replies aren't taken on a report email" });
    const twice = reply(await sentTo("priya"), "ok");
    expect((await takeReply(sql, twice, read, NOW, ENV)).taken).toBe(true);
    expect(await takeReply(sql, twice, read, NOW, ENV)).toEqual({ taken: false, why: "already taken" });
  });

  it("is the 31st of a person's day: answered, not read", async () => {
    const day = "2026-10-28";
    const at = new Date(`${day}T15:00:00Z`);
    for (let i = 0; i < 30; i++) await sql.unsafe(`insert into ${S}.email_replies (message_id, person, outbox_seq, on_date, at) values ($1, $2, 1, $3, $4)`, [`<fill${i}>`, ID.priya, day, at.toISOString()]);
    const read = reading([]);
    expect(await takeReply(sql, reply(await sentTo("priya"), "One more."), read, at, ENV)).toMatchObject({ taken: true, done: [], skipped: [{ why: "Bike takes at most 30 replies from one person a day, and this is one more. Open Bike to carry on." }] });
    expect(read).not.toHaveBeenCalled();
  });
});
