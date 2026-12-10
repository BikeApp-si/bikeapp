// Email replies (plan §9j, F13; Bike 1's E1): a person answers a Bike email in their own words and the reply becomes
// changes through the kernel, with their own access, applied straight away. Bike answers in the same thread with each
// change in plain words and an Undo for it, and what it skipped with the reason.
//
// Taken only on an email Bike sent to one person (morning, digest, notify, weekly, and its own answers), never on a
// report or an invitation; only from that person (the signed reply address, their own From, passing SPF or DKIM).
// Quoted text is dropped and attachments are data. Never by email: deleting rows, Customize, data moves, settings,
// people. At most 20 changes a reply and 30 replies a person a day. The reading itself (words to changes) is the AI's
// (F16): it returns planned changes only, and each is checked and written here like any other.
import { createHmac, timingSafeEqual } from "node:crypto";
import type postgres from "postgres";
import { z } from "zod";
import { dayIn } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { titleOf, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { logEvent } from "./events.ts";
import { addNote } from "./notes.ts";
import { asPerson } from "./reads.ts";
import { appOf, fromColumns, sheetOf, tableOf } from "./setup.ts";
import { todayOf } from "./waiting.ts";
import { write, type Op } from "./write.ts";
import { current, inCompany, SYSTEM } from "../tenancy.ts";

export const MAX_CHANGES = 20;
export const MAX_REPLIES = 30;
// The emails a reply is taken on.
export const REPLYABLE = new Set(["morning", "digest", "notify", "weekly", "reply"]);

// ---- The signed reply address: "fernwood.1234.5f0c…@reply.bikeapp.si", one per email sent.

const sign = (key: string, local: string) => createHmac("sha256", key).update(local).digest("hex").slice(0, 16);

export function replyAddress(company: string, seq: number | string, env: Record<string, string | undefined> = process.env): string | undefined {
  const key = env.REPLY_SIGNING_KEY;
  if (!key) return undefined;
  const local = `${company}.${seq}`;
  return `${local}.${sign(key, local)}@${env.REPLY_DOMAIN ?? "reply.bikeapp.si"}`;
}

export function readReplyAddress(address: string, env: Record<string, string | undefined> = process.env): { company: string; seq: string } | null {
  const key = env.REPLY_SIGNING_KEY;
  const m = /^([a-z0-9-]{1,63})\.(\d{1,18})\.([0-9a-f]{16})@(.+)$/i.exec(address.trim());
  if (!key || !m || m[4]!.toLowerCase() !== (env.REPLY_DOMAIN ?? "reply.bikeapp.si")) return null;
  const want = Buffer.from(sign(key, `${m[1]!.toLowerCase()}.${m[2]}`));
  const got = Buffer.from(m[3]!.toLowerCase());
  return want.length === got.length && timingSafeEqual(want, got) ? { company: m[1]!.toLowerCase(), seq: m[2]! } : null;
}

// ---- What came in (Postmark's inbound JSON, the parts used).

export type Inbound = {
  from: string;
  to: string[];
  subject: string;
  messageId: string;
  text: string;
  stripped?: string; // Postmark's reply without the quoted email
  headers: { name: string; value: string }[];
  attachments: { name: string; mime: string }[];
  files?: { name: string; mime: string; body: Uint8Array }[]; // the attachments' bytes, for email in (email-in.ts)
};

export function fromPostmark(b: Record<string, unknown>): Inbound {
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const emails = (v: unknown) => list(v).map((x) => String(x.Email ?? ""));
  const headers = list(b.Headers).map((h) => ({ name: String(h.Name ?? ""), value: String(h.Value ?? "") }));
  const messageId = headers.find((h) => h.name.toLowerCase() === "message-id")?.value ?? String(b.MessageID ?? "");
  return {
    from: String((b.FromFull as { Email?: string } | undefined)?.Email ?? b.From ?? ""),
    to: [...emails(b.ToFull), ...emails(b.CcFull), String(b.OriginalRecipient ?? "")].filter(Boolean),
    subject: String(b.Subject ?? ""),
    messageId,
    text: String(b.TextBody ?? ""),
    stripped: typeof b.StrippedTextReply === "string" ? b.StrippedTextReply : undefined,
    headers,
    attachments: list(b.Attachments).map((a) => ({ name: String(a.Name ?? ""), mime: String(a.ContentType ?? "") })),
    files: list(b.Attachments)
      .filter((a) => typeof a.Content === "string")
      .map((a) => ({ name: String(a.Name ?? ""), mime: String(a.ContentType ?? ""), body: new Uint8Array(Buffer.from(String(a.Content), "base64")) })),
  };
}

const header = (m: Inbound, name: string) => m.headers.filter((h) => h.name.toLowerCase() === name).map((h) => h.value);

// SPF or DKIM passed for the sender's own domain, as the receiving server recorded it.
export function senderChecked(m: Inbound): boolean {
  if (header(m, "received-spf").some((v) => /^\s*pass\b/i.test(v))) return true;
  const domain = m.from.split("@")[1]?.toLowerCase() ?? "";
  return header(m, "authentication-results").some((v) => /\bspf=pass\b/i.test(v) || new RegExp(`\\bdkim=pass\\b[^;]*header\\.d=${domain.replace(/\./g, "\\.")}`, "i").test(v));
}

// An out-of-office or a list's mail is never read: it would answer itself.
export function automatic(m: Inbound): boolean {
  const auto = header(m, "auto-submitted")[0];
  if (auto && auto.trim().toLowerCase() !== "no") return true;
  if (header(m, "x-autoreply").length || header(m, "x-autorespond").length) return true;
  return header(m, "precedence").some((v) => /bulk|junk|list|auto_reply/i.test(v));
}

// The person's own words: the quoted email and the signature left out.
export function ownWords(m: Inbound): string {
  const text = m.stripped?.trim() ? m.stripped : m.text;
  const out: string[] = [];
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*>/.test(line)) break;
    if (/^On .+wrote:\s*$/.test(line.trim()) || /^-{2,}\s*Original Message/i.test(line.trim()) || line.trim() === "--") break;
    out.push(line);
  }
  return out.join("\n").trim();
}

// ---- The reader's answer: planned changes only. Anything else is skipped with its reason.

const id = z.string().min(1);
export const Planned = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("add"), app: id, sheet: id, values: z.record(z.string(), z.unknown()) }),
  z.object({ kind: z.literal("change"), app: id, sheet: id, row: id, values: z.record(z.string(), z.unknown()) }),
  z.object({ kind: z.literal("move"), app: id, sheet: id, row: id, step: id }),
  z.object({ kind: z.literal("decide"), app: id, sheet: id, row: id, choice: z.enum(["approve", "decline"]) }),
  z.object({ kind: z.literal("note"), app: id, sheet: id, row: id, text: z.string() }),
]);
export type Planned = z.infer<typeof Planned>;

export type About = { kind: string; payload: unknown; subject: string };
export type ReaderInput = { company: string; person: string; text: string; about: About; attachments: { name: string; mime: string }[] };
export type ReaderAnswer = { changes: unknown[]; skipped: { what: string; why: string }[] };
export type Reader = (input: ReaderInput) => Promise<ReaderAnswer>;

// Until the AI reads replies (F16), or where it isn't set up.
export const NO_READER: Reader = async () => ({ changes: [], skipped: [{ what: "Your reply", why: "Bike can't read replies here yet: that needs the AI, which isn't set up. Open Bike to do it there." }] });

const NEVER: Record<string, string> = {
  delete: "Rows aren't deleted by email. Open Bike to delete it.",
  customize: "Apps are changed in Customize, not by email.",
  move_data: "Data is moved only in Customize, after its preview.",
  settings: "Settings aren't changed by email.",
  people: "People aren't added or changed by email.",
};

// ---- Taking a reply.

export type Done = { text: string; changeSet: string | null };
export type Skipped = { what: string; why: string };
export type ReplyMail = { subject: string; inReplyTo: string; done: Done[]; skipped: Skipped[]; lead?: string };
export type Taken = { taken: false; why: string } | { taken: true; done: Done[]; skipped: Skipped[] };

type Sent = { person: string; kind: string; payload: unknown; email: string };

// Who a reply is from and what it answers, or why it is left unread (and unanswered: it may not be from them).
async function check(sql: postgres.Sql, m: Inbound, env: Record<string, string | undefined>): Promise<{ company: string; seq: string; sent: Sent } | { why: string }> {
  const to = m.to.map((a) => readReplyAddress(a, env)).find((x) => x);
  if (!to) return { why: "not sent to a signed reply address" };
  const s = q(schemaFor(to.company));
  const [known] = await sql.unsafe(`select 1 from information_schema.tables where table_schema = $1 and table_name = 'outbox'`, [schemaFor(to.company)]);
  if (!known) return { why: "no such company" };
  const [sent] = await sql.unsafe<Sent[]>(`select o.person, o.kind, o.payload, p.email from ${s}.outbox o join ${s}.people p on p.id = o.person where o.seq = $1`, [to.seq]);
  if (!sent) return { why: "no such email" };
  if (!REPLYABLE.has(sent.kind)) return { why: `replies aren't taken on a ${sent.kind} email` };
  if (sent.email.toLowerCase() !== m.from.trim().toLowerCase()) return { why: "not from the person it was sent to" };
  if (!senderChecked(m)) return { why: "the sender's address wasn't confirmed (SPF or DKIM)" };
  if (automatic(m)) return { why: "an automatic reply" };
  return { company: to.company, seq: to.seq, sent };
}

export async function takeReply(sql: postgres.Sql, m: Inbound, read: Reader, now = new Date(), env: Record<string, string | undefined> = process.env): Promise<Taken> {
  // The signed address names the company: everything the reply does is for it (tenancy.ts).
  const to = m.to.map((a) => readReplyAddress(a, env)).find((x) => x);
  if (to && current()?.company !== to.company) return inCompany(to.company, SYSTEM, () => takeReply(sql, m, read, now, env));
  const c = await check(sql, m, env);
  if ("why" in c) {
    console.error(`Email reply left unread: ${c.why}`);
    return { taken: false, why: c.why };
  }
  const { company, sent } = c;
  const s = q(schemaFor(company));
  const [tz] = await sql.unsafe<{ time_zone: string }[]>(`select time_zone from ${s}.company`);
  const day = dayIn(now, tz?.time_zone ?? "UTC");
  // Once per email: Postmark may post the same one twice.
  const fresh = await sql.unsafe(
    `insert into ${s}.email_replies (message_id, person, outbox_seq, on_date, at) values ($1, $2, $3, $4, $5) on conflict (message_id) do nothing returning 1`,
    [m.messageId || `${c.seq}:${now.getTime()}`, sent.person, c.seq, day, now.toISOString()],
  );
  if (!fresh.length) return { taken: false, why: "already taken" };
  const [count] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${s}.email_replies where person = $1 and on_date = $2`, [sent.person, day]);
  const n = count?.n ?? 0;

  const done: Done[] = [];
  const skipped: Skipped[] = [];
  if (n > MAX_REPLIES) skipped.push({ what: "Your reply", why: `Bike takes at most ${MAX_REPLIES} replies from one person a day, and this is one more. Open Bike to carry on.` });
  else {
    const text = ownWords(m);
    if (!text) skipped.push({ what: "Your reply", why: "It had no words of your own above the quoted email." });
    else {
      const answer = await read({ company, person: sent.person, text, about: { kind: sent.kind, payload: sent.payload, subject: m.subject }, attachments: m.attachments });
      skipped.push(...answer.skipped);
      for (const [i, raw] of answer.changes.entries()) {
        if (i >= MAX_CHANGES) {
          skipped.push({ what: `${answer.changes.length - MAX_CHANGES} more changes`, why: `Bike takes at most ${MAX_CHANGES} changes from one reply.` });
          break;
        }
        const kind = String((raw as { kind?: unknown })?.kind ?? "");
        const p = Planned.safeParse(raw);
        if (!p.success) {
          skipped.push({ what: kind ? `A ${kind.replace(/_/g, " ")}` : "A change", why: NEVER[kind] ?? "Bike doesn't do that by email. Open Bike to do it there." });
          continue;
        }
        done.push(...(await apply(sql, company, sent.person, p.data, now).catch((e: Error) => {
          if (!(e instanceof KernelError)) throw e;
          skipped.push({ what: describePlanned(p.data), why: e.message });
          return [];
        })));
      }
    }
  }
  await sql.begin(async (tx) => {
    await tx.unsafe(`update ${s}.email_replies set changes = $2, skipped = $3 where message_id = $1`, [m.messageId || "", done.length, skipped.length]);
    const mail: ReplyMail = { subject: m.subject.startsWith("Re:") ? m.subject : `Re: ${m.subject}`, inReplyTo: m.messageId, done, skipped };
    await tx.unsafe(`insert into ${s}.outbox (person, kind, payload, created_at) values ($1, 'reply', $2, $3)`, [sent.person, tx.json(mail as never), now.toISOString()]);
    await logEvent(tx, company, { at: now, who: sent.person, event: "email.replied", details: { changes: done.length, skipped: skipped.length } });
  });
  return { taken: true, done, skipped };
}

// A change that couldn't be written, named without reading its row (it may be one the person can't see).
const describePlanned = (p: Planned) => (p.kind === "add" ? "A new row" : p.kind === "note" ? "A note" : "A change");

// One planned change, written as the person through the one door; its words come from what was written.
async function apply(sql: postgres.Sql, company: string, person: string, p: Planned, now: Date): Promise<Done[]> {
  const today = await sql.begin((tx) => todayOf(tx, company, now));
  const ctx = { company, person, way: "email" as const, today, now };
  if (p.kind === "note") {
    await asPerson(sql, company, person, now, (call) => addNote({ ...call, ctx: { ...call.ctx, now, way: "email" } }, p.row, p.text));
    const text = await asPerson(sql, company, person, now, async (call) => `Noted on ${await rowWords(call, p.app, p.sheet, p.row)}: “${p.text.trim()}”`);
    return [{ text, changeSet: null }];
  }
  const written = await write(sql, ctx, [p as Op]);
  const row = written.rows[0]!;
  const text = await asPerson(sql, company, person, now, async (call) => {
    const app = appOf(call.setup, p.app);
    const sheet = sheetOf(app, p.sheet);
    const name = await rowWords(call, p.app, p.sheet, row);
    const one = (sheet.row?.one ?? "row").toLowerCase();
    if (p.kind === "add") return `Added ${name}, a ${one} in ${app.file.name}`;
    if (p.kind === "move") return `Moved ${name} in ${app.file.name} to ${sheet.steps?.find((x) => x.id === p.step)?.name ?? p.step}`;
    if (p.kind === "decide") return `${p.choice === "approve" ? "Approved" : "Declined"} ${name} in ${app.file.name}`;
    const cols = Object.keys(p.values).map((k) => sheet.columns.find((col) => col.id === k)?.name ?? k);
    return `Changed ${cols.join(", ")} on ${name} in ${app.file.name}`;
  });
  return [{ text, changeSet: written.changeSet }];
}

async function rowWords(call: Call, appRef: string, sheetId: string, rowId: string): Promise<string> {
  const app = appOf(call.setup, appRef);
  const sheet = sheetOf(app, sheetId);
  const [r] = await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} where __id = $1`, [rowId]);
  if (!r) return sheet.row?.one ?? "a row";
  return titleOf(call, app, sheet, fromColumns(sheet, r));
}
