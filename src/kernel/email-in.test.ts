import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { auditLog } from "./audit.ts";
import { installApp, setupCompany } from "./company.ts";
import {
  addEmailed,
  declineEmailed,
  emailInAddress,
  emailInFor,
  emailProposal,
  emailProposalsFor,
  NO_EMAIL_READER,
  readEmailInAddress,
  setEmailIn,
  takeEmailIn,
  type EmailInReader,
} from "./email-in.ts";
import { eventsOf } from "./events.ts";
import { asPerson } from "./reads.ts";
import { fromColumns } from "./setup.ts";
import { readReplyAddress, replyAddress, type Inbound, type ReplyMail } from "./replies.ts";

// Email in (plan §9m, H2): each app may have its own address. A person of the company forwards a receipt to it and it
// becomes a proposed row, filled from the attachment as a dropped document fills a form, waiting in their Inbox; only
// their Add saves it, through the kernel, by email. Strangers and failed checks are left unread and unanswered.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-email-in";
const S = schemaFor(C);
const ID = { ada: "00000000-0000-4000-8000-000000000ea1", priya: "00000000-0000-4000-8000-000000000ea2", omar: "00000000-0000-4000-8000-000000000ea3" };
const EMAIL = (n: keyof typeof ID) => `${n}@email-in.example`;
const ENV = { REPLY_SIGNING_KEY: "test-signing-key", REPLY_DOMAIN: "reply.bikeapp.si" };
const NOW = new Date("2026-10-27T14:00:00Z");
const who = (n: keyof typeof ID, now = NOW) => ({ company: C, person: ID[n], now });
const ctx = (n: keyof typeof ID) => ({ company: C, person: ID[n], way: "screen" as const, today: "2026-10-27", now: NOW });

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
      columns: [{ id: "what", name: "What", type: "text", required: true }],
    },
    {
      id: "expenses",
      name: "Expenses",
      kind: "list",
      titleColumn: "what",
      row: { one: "expense", many: "expenses" },
      columns: [
        { id: "what", name: "What", type: "text", required: true },
        { id: "who", name: "Who", type: "person", default: { kind: "creator" } },
        { id: "amount", name: "Amount", type: "money" },
        { id: "date", name: "Date", type: "date" },
        { id: "receipt", name: "Receipt", type: "file" },
      ],
    },
  ],
  roles: [
    { id: "spenders", name: "Spenders", members: { kind: "people", people: [ID.ada, ID.priya] }, can: ["see", "add", "edit"], scope: "all" },
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see"], scope: "all" },
  ],
  rules: [],
  later: [],
};

const PDF = new Uint8Array(readFileSync("test/files/Juniper Health signed contract.pdf"));
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
let address = "";
let messages = 0;
const mail = (more: Partial<Inbound> = {}): Inbound => ({
  from: EMAIL("priya"),
  to: [address],
  subject: "Fwd: Your receipt from Blue Bottle",
  messageId: `<in${++messages}@mail.example>`,
  text: "---------- Forwarded message ---------\nThanks for your order.",
  headers: [{ name: "Received-SPF", value: "Pass (sender SPF authorized) identity=mailfrom" }],
  attachments: [{ name: "receipt.pdf", mime: "application/pdf" }],
  files: [{ name: "receipt.pdf", mime: "application/pdf", body: PDF }],
  ...more,
});
const reading = (values: Record<string, unknown>): EmailInReader => vi.fn(async () => ({ ok: true as const, values, unread: [] }));
const answers = async () => [...(await sql.unsafe<{ payload: ReplyMail; person: string }[]>(`select person, payload from ${S}.outbox where kind = 'reply' order by seq`))];
const expenses = async () =>
  [...(await sql.unsafe(`select * from ${S}."spend__expenses" order by __seq`))].map((r) => {
    const d = fromColumns(file.sheets[1]!, r);
    return { what: d.what, amount: d.amount, receipt: d.receipt ?? null, who: d.who };
  });

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(
    sql,
    C,
    [
      { id: ID.ada, name: "Ada Admin", email: EMAIL("ada"), admin: true },
      { id: ID.priya, name: "Priya Shah", email: EMAIL("priya") },
      { id: ID.omar, name: "Omar Haddad", email: EMAIL("omar") },
    ],
    { timeZone: "America/Chicago" },
  );
  await installApp(sql, C, { key: "spend", id: "spend", file }, ID.ada, new Date("2026-10-20T14:00:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("an app's address", () => {
  it("names the company and a random word, and is never read as a reply address (nor a reply's as this)", () => {
    const a = emailInAddress("fernwood", "k7p2qx3m4rtw6vnb3hcd5fgj", ENV);
    expect(a).toBe("fernwood.in.k7p2qx3m4rtw6vnb3hcd5fgj@reply.bikeapp.si");
    expect(readEmailInAddress(a, ENV)).toEqual({ company: "fernwood", token: "k7p2qx3m4rtw6vnb3hcd5fgj" });
    expect(readEmailInAddress(a.toUpperCase(), ENV)).toEqual({ company: "fernwood", token: "k7p2qx3m4rtw6vnb3hcd5fgj" });
    expect(readEmailInAddress(a.replace("reply.bikeapp.si", "elsewhere.example"), ENV)).toBeNull();
    expect(readEmailInAddress("fernwood.in.short@reply.bikeapp.si", ENV)).toBeNull();
    expect(readReplyAddress(a, ENV)).toBeNull();
    expect(readEmailInAddress(replyAddress("fernwood", 42, ENV)!, ENV)).toBeNull();
  });

  it("is off until an admin turns it on, for the first sheet with a file question; each turn is in the Audit log", async () => {
    expect(await emailInFor(sql, who("ada"), "spend")).toMatchObject({ on: false, address: null, sheetName: "Expenses" });
    await expect(setEmailIn(sql, who("priya"), "spend", true, ENV)).rejects.toThrow("Only admins can turn email in on or off.");
    const on = await setEmailIn(sql, who("ada"), "spend", true, ENV);
    expect(on.address).toMatch(/^t-email-in\.in\.[a-z2-7]{24}@reply\.bikeapp\.si$/);
    expect(await emailInFor(sql, who("ada"), "spend", ENV)).toMatchObject({ on: true, address: on.address });
    // Off retires the address; on again makes a new one.
    await setEmailIn(sql, who("ada"), "spend", false, ENV);
    expect(await emailInFor(sql, who("ada"), "spend", ENV)).toMatchObject({ on: false, address: null });
    address = (await setEmailIn(sql, who("ada"), "spend", true, ENV)).address!;
    expect(address).not.toBe(on.address);
    const turns = (await eventsOf(sql, C, { event: ["email_in.turned_on", "email_in.turned_off"] })).map((e) => [e.event, e.who, e.app, e.details]);
    expect(turns).toEqual([
      ["email_in.turned_on", ID.ada, "spend", { sheet: "Expenses" }],
      ["email_in.turned_off", ID.ada, "spend", { sheet: "Expenses" }],
      ["email_in.turned_on", ID.ada, "spend", { sheet: "Expenses" }],
    ]);
  });
});

describe("an email to an app's address", () => {
  it("becomes a proposed row waiting on its sender, with the attachment kept and read; nothing is written", async () => {
    const read = reading({ what: "Blue Bottle coffee", amount: 4500, date: "2026-10-20" });
    const taken = await takeEmailIn(sql, mail(), read, NOW, ENV);
    expect(taken).toMatchObject({ taken: true });
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ company: C, person: ID.priya, app: "spend", sheet: "expenses", document: expect.objectContaining({ name: "receipt.pdf", text: expect.stringContaining("Juniper Health") }), image: null }));
    expect(await expenses()).toEqual([]);
    const [p, ...more] = await emailProposalsFor(sql, who("priya"));
    expect(more).toEqual([]);
    expect(p).toMatchObject({ appName: "Spend", sheet: "expenses", rowName: "expense", subject: "Fwd: Your receipt from Blue Bottle", couldNotRead: null, files: [{ name: "receipt.pdf" }] });
    expect(p!.values).toEqual({ what: "Blue Bottle coffee", amount: 4500, date: "2026-10-20", receipt: p!.files[0]!.id });
    // Only the sender sees it.
    expect(await emailProposalsFor(sql, who("ada"))).toEqual([]);
    await expect(emailProposal(sql, who("ada"), p!.id)).rejects.toThrow("That isn't waiting on you.");
  });

  it("is added by its sender's click, through the kernel, by email, with what they changed; the Audit log says by email", async () => {
    const [p] = await emailProposalsFor(sql, who("priya"));
    const done = await addEmailed(sql, ctx("priya"), p!.id, { ...p!.values, what: "Coffee with Juniper" });
    expect(await expenses()).toEqual([{ what: "Coffee with Juniper", amount: 4500, receipt: p!.files[0]!.id, who: ID.priya }]);
    const [set] = await sql.unsafe(`select who::text as who, way from ${S}.change_sets where id = $1`, [done.changeSet]);
    expect(set).toEqual({ who: ID.priya, way: "email" });
    expect(await emailProposalsFor(sql, who("priya"))).toEqual([]);
    await expect(addEmailed(sql, ctx("priya"), p!.id, p!.values)).rejects.toThrow("That has already been added or declined.");
    const log = await asPerson(sql, C, ID.ada, NOW, (call) => auditLog(call));
    expect(log.entries.find((e) => e.changeSet === done.changeSet)).toMatchObject({ who: EMAIL("priya"), event: "row.created", details: expect.objectContaining({ via: "by email" }) });
  });

  it("is dropped when its sender declines it", async () => {
    await takeEmailIn(sql, mail(), reading({ what: "Taxi" }), NOW, ENV);
    const [p] = await emailProposalsFor(sql, who("priya"));
    await expect(declineEmailed(sql, who("omar"), p!.id)).rejects.toThrow("That isn't waiting on you.");
    await declineEmailed(sql, who("priya"), p!.id);
    expect(await emailProposalsFor(sql, who("priya"))).toEqual([]);
    expect((await expenses()).map((e) => e.what)).toEqual(["Coffee with Juniper"]);
  });

  it("without a model still proposes the row: the files attached, the subject as its title, saying it couldn't be read", async () => {
    expect((await takeEmailIn(sql, mail({ subject: "Fwd: Hotel invoice" }), NO_EMAIL_READER, NOW, ENV)).taken).toBe(true);
    const [p] = await emailProposalsFor(sql, who("priya"));
    expect(p).toMatchObject({ couldNotRead: "Bike couldn't read this email, so only its files are filled in.", values: { what: "Hotel invoice", receipt: p!.files[0]!.id } });
    await declineEmailed(sql, who("priya"), p!.id);
  });

  it("with no attachment reads the email's own words", async () => {
    const read = reading({ what: "Team lunch", amount: 12000 });
    await takeEmailIn(sql, mail({ subject: "Team lunch", text: "Team lunch at Nopa, $120.\n\nOn Tue, Ada wrote:\n> quoted", attachments: [], files: [] }), read, NOW, ENV);
    expect(read).toHaveBeenCalledWith(expect.objectContaining({ document: { name: "Team lunch", pages: null, text: "Team lunch at Nopa, $120." }, image: null }));
    const [p] = await emailProposalsFor(sql, who("priya"));
    expect(p).toMatchObject({ files: [], values: { what: "Team lunch", amount: 12000 } });
    await declineEmailed(sql, who("priya"), p!.id);
  });

  it("keeps out a file that fails the checks, and says so", async () => {
    await takeEmailIn(sql, mail({ attachments: [{ name: "receipt.png", mime: "image/png" }], files: [{ name: "receipt.png", mime: "image/png", body: PDF }] }), reading({ what: "Parking" }), NOW, ENV);
    const [p] = await emailProposalsFor(sql, who("priya"));
    expect(p).toMatchObject({ files: [], problems: ["receipt.png: That file isn't the kind its name says."], values: { what: "Parking" } });
    await declineEmailed(sql, who("priya"), p!.id);
  });

  it("from someone who can't add rows there proposes nothing and answers why", async () => {
    const read = reading({ what: "x" });
    expect(await takeEmailIn(sql, mail({ from: EMAIL("omar") }), read, NOW, ENV)).toMatchObject({ taken: true, proposal: null });
    expect(read).not.toHaveBeenCalled();
    expect(await emailProposalsFor(sql, who("omar"))).toEqual([]);
    const last = (await answers()).at(-1)!;
    expect(last).toMatchObject({ person: ID.omar, payload: { subject: "Re: Fwd: Your receipt from Blue Bottle", done: [], skipped: [{ what: "Your email to Spend", why: "You can't add expenses in Spend, so nothing was proposed from your email." }] } });
    const [kept] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${S}.uploads where person = $1`, [ID.omar]);
    expect(kept!.n).toBe(0);
  });
});

describe("an email Bike leaves unread, and doesn't answer", () => {
  it("is one from a stranger, an unconfirmed sender, an automatic reply, or to an address turned off or made up", async () => {
    const read = reading({ what: "x" });
    const before = (await answers()).length;
    expect(await takeEmailIn(sql, mail({ from: "mallory@evil.example" }), read, NOW, ENV)).toEqual({ taken: false, why: "not from a person of the company" });
    expect(await takeEmailIn(sql, mail({ headers: [{ name: "Received-SPF", value: "Softfail" }] }), read, NOW, ENV)).toEqual({ taken: false, why: "the sender's address wasn't confirmed (SPF or DKIM)" });
    expect(await takeEmailIn(sql, mail({ headers: [...mail().headers, { name: "Auto-Submitted", value: "auto-replied" }] }), read, NOW, ENV)).toEqual({ taken: false, why: "an automatic reply" });
    expect(await takeEmailIn(sql, mail({ to: [address.replace(/\.in\.[a-z2-7]{4}/, ".in.aaaa")] }), read, NOW, ENV)).toEqual({ taken: false, why: "no app has this address" });
    expect(await takeEmailIn(sql, mail({ to: [emailInAddress("t-nobody", "a".repeat(24), ENV)] }), read, NOW, ENV)).toEqual({ taken: false, why: "no such company" });
    expect(read).not.toHaveBeenCalled();
    expect((await answers()).length).toBe(before);
  });

  it("is the same email posted twice", async () => {
    const twice = mail();
    expect((await takeEmailIn(sql, twice, reading({ what: "x" }), NOW, ENV)).taken).toBe(true);
    expect(await takeEmailIn(sql, twice, reading({ what: "x" }), NOW, ENV)).toEqual({ taken: false, why: "already taken" });
    for (const p of await emailProposalsFor(sql, who("priya"))) await declineEmailed(sql, who("priya"), p.id);
  });

  it("is the 31st of a person's day: answered, nothing proposed", async () => {
    const day = new Date("2026-10-28T15:00:00Z");
    for (let i = 0; i < 30; i++)
      await sql.unsafe(`insert into ${S}.email_in_mail (message_id, person, app, sheet, subject, on_date, status, created_at) values ($1, $2, 'spend', 'expenses', 'x', '2026-10-28', 'declined', $3)`, [`<fill${i}>`, ID.priya, day.toISOString()]);
    const read = reading({ what: "x" });
    expect(await takeEmailIn(sql, mail(), read, day, ENV)).toMatchObject({ taken: true, proposal: null });
    expect(read).not.toHaveBeenCalled();
    expect((await answers()).at(-1)!.payload.skipped).toEqual([{ what: "Your email to Spend", why: "Bike takes at most 30 emails in from one person a day, and this is one more. Add it in Bike instead." }]);
  });

  it("is to an app whose email in was turned off", async () => {
    await setEmailIn(sql, who("ada"), "spend", false, ENV);
    expect(await takeEmailIn(sql, mail(), reading({ what: "x" }), NOW, ENV)).toEqual({ taken: false, why: "no app has this address" });
  });
});
