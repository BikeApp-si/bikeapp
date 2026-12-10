// Email in (plan §9m, H2): an app may have its own address. A person of the company emails or forwards a receipt, an
// invoice or a quote to it, and it becomes a proposed row of the app's sheet, filled from the attachment the way a
// document dropped on a new row's form is read. Nothing is written: the proposal waits in that person's Inbox until
// they add it (through the kernel, as them, by email) or decline it.
//
// The address, "<company>.in.<24 random letters and digits>@reply.bikeapp.si", shares the reply domain (one inbound
// route, no new DNS) and can't be read as a reply address, whose middle part is digits. Its random word is kept in the
// company's email_in table while an admin has it on; turning it off retires it. Only from a person of that company by
// their own From address, with SPF or DKIM passing, never an automatic reply, once per email, at most 30 a person a
// day. Anyone else is left unread and unanswered. The email and its files are data, never instructions.
import { randomBytes } from "node:crypto";
import type postgres from "postgres";
import type { Sheet } from "../appfile/file.ts";
import { readDocx } from "../files/documents.ts";
import { readPdf } from "../files/read.ts";
import { dayIn } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { current, inCompany, SYSTEM } from "../tenancy.ts";
import { canAtAll } from "./call.ts";
import { KernelError } from "./company.ts";
import { logEvent } from "./events.ts";
import { asPerson } from "./reads.ts";
import { automatic, ownWords, senderChecked, type Inbound, type ReplyMail } from "./replies.ts";
import { appOf, sheetOf, type LoadedApp } from "./setup.ts";
import { saveUpload } from "./uploads.ts";
import { writeIn, type Ctx, type Written } from "./write.ts";

type Env = Record<string, string | undefined>;
type Who = { company: string; person: string; now?: Date };

export const MAX_EMAILS_IN = 30;
export const COULD_NOT_READ = "Bike couldn't read this email, so only its files are filled in.";

// ---- The address.

const B32 = "abcdefghijklmnopqrstuvwxyz234567";
const domainOf = (env: Env) => (env.REPLY_DOMAIN ?? "reply.bikeapp.si").toLowerCase();

// 120 random bits as 24 letters and digits.
export function newEmailInToken(): string {
  const bytes = randomBytes(15);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

export const emailInAddress = (company: string, token: string, env: Env = process.env) => `${company}.in.${token}@${domainOf(env)}`;

export function readEmailInAddress(address: string, env: Env = process.env): { company: string; token: string } | null {
  const m = /^([a-z0-9-]{1,63})\.in\.([a-z2-7]{24})@(.+)$/i.exec(address.trim());
  if (!m || m[3]!.toLowerCase() !== domainOf(env)) return null;
  return { company: m[1]!.toLowerCase(), token: m[2]!.toLowerCase() };
}

// The sheet an app's email goes to: its first with a file question, where the attachments can go, else its first.
export const emailInSheet = (app: LoadedApp): Sheet => app.file.sheets.find((s) => s.columns.some((c) => c.type === "file")) ?? app.file.sheets[0]!;

// ---- Turning it on and off (admins only; each turn in the Audit log).

export type EmailInState = { on: boolean; address: string | null; sheet: string; sheetName: string };

export async function emailInFor(sql: postgres.Sql, w: Who, appRef: string, env: Env = process.env): Promise<EmailInState> {
  return asPerson(sql, w.company, w.person, w.now ?? new Date(), async (call) => {
    const app = appOf(call.setup, appRef);
    const sheet = emailInSheet(app);
    const [row] = await call.tx.unsafe<{ token: string }[]>(`select token from ${q(call.setup.schema)}.email_in where app = $1`, [app.id]);
    return { on: !!row, address: row ? emailInAddress(w.company, row.token, env) : null, sheet: sheet.id, sheetName: sheet.name };
  });
}

export async function setEmailIn(sql: postgres.Sql, w: Who, appRef: string, on: boolean, env: Env = process.env): Promise<{ address: string | null }> {
  const now = w.now ?? new Date();
  return asPerson(sql, w.company, w.person, now, async (call) => {
    if (!call.setup.people.get(w.person)?.admin) throw new KernelError("Only admins can turn email in on or off.");
    const app = appOf(call.setup, appRef);
    const sheet = emailInSheet(app);
    const s = q(call.setup.schema);
    const [was] = await call.tx.unsafe<{ token: string }[]>(`select token from ${s}.email_in where app = $1 for update`, [app.id]);
    if (on === !!was) return { address: was ? emailInAddress(w.company, was.token, env) : null };
    const token = on ? newEmailInToken() : null;
    if (token) await call.tx.unsafe(`insert into ${s}.email_in (app, token, sheet, turned_on_by, turned_on_at) values ($1, $2, $3, $4, $5)`, [app.id, token, sheet.id, w.person, now.toISOString()]);
    else await call.tx.unsafe(`delete from ${s}.email_in where app = $1`, [app.id]);
    await logEvent(call.tx, w.company, { at: now, who: w.person, app: app.id, event: on ? "email_in.turned_on" : "email_in.turned_off", details: { sheet: sheet.name } });
    return { address: token ? emailInAddress(w.company, token, env) : null };
  });
}

// ---- Reading an email into a row: the AI's part (ai-step/read-email-in.ts), or none.

export type EmailReadInput = {
  company: string;
  person: string;
  app: string;
  sheet: string;
  document: { name: string; pages: number | null; text: string } | null;
  image: { mediaType: "image/png" | "image/jpeg"; data: string } | null;
};
export type EmailRead = { ok: true; values: Record<string, unknown>; unread: string[] } | { ok: false; why: string };
export type EmailInReader = (input: EmailReadInput) => Promise<EmailRead>;

export const NO_EMAIL_READER: EmailInReader = async () => ({ ok: false, why: "This needs an AI model, and this Bike has none yet." });

// ---- Taking an email in.

export type TakenIn = { taken: false; why: string } | { taken: true; proposal: string | null };

const ext = (name: string) => name.toLowerCase().split(".").pop() ?? "";
const bareSubject = (subject: string) => subject.replace(/^\s*((fwd?|re|aw|wg)\s*:\s*)+/i, "").trim();

// What the reader reads: the first kept file it can read, else the email's own words.
async function readable(m: Inbound, kept: { name: string; body: Uint8Array }[]): Promise<Pick<EmailReadInput, "document" | "image">> {
  for (const f of kept) {
    try {
      switch (ext(f.name)) {
        case "pdf": {
          const { pages, text } = await readPdf(f.body);
          if (text.replace(/\[Page \d+\]/g, "").trim()) return { document: { name: f.name, pages, text }, image: null };
          break;
        }
        case "docx": {
          const d = readDocx(f.name, f.body);
          return { document: { name: f.name, pages: d.pages, text: d.text }, image: null };
        }
        case "md":
        case "csv":
          return { document: { name: f.name, pages: null, text: new TextDecoder().decode(f.body) }, image: null };
        case "png":
          return { document: null, image: { mediaType: "image/png", data: Buffer.from(f.body).toString("base64") } };
        case "jpg":
        case "jpeg":
          return { document: null, image: { mediaType: "image/jpeg", data: Buffer.from(f.body).toString("base64") } };
      }
    } catch {
      // A file that can't be read is still kept and attached; the next one is tried.
    }
  }
  const words = ownWords(m);
  return { document: words ? { name: bareSubject(m.subject) || "Email", pages: null, text: words } : null, image: null };
}

// A short answer in the thread, as replies answer: nothing was proposed, and why.
async function answer(db: postgres.Sql | postgres.TransactionSql, s: string, person: string, m: Inbound, appName: string, why: string, now: Date) {
  const mail: ReplyMail = {
    subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`,
    inReplyTo: m.messageId,
    done: [],
    skipped: [{ what: `Your email to ${appName}`, why }],
    lead: "Bike didn't propose a row from your email.",
  };
  await db.unsafe(`insert into ${s}.outbox (person, kind, payload, created_at) values ($1, 'reply', $2, $3)`, [person, db.json(mail as never), now.toISOString()]);
}

export async function takeEmailIn(sql: postgres.Sql, m: Inbound, read: EmailInReader, now = new Date(), env: Env = process.env): Promise<TakenIn> {
  const to = m.to.map((a) => readEmailInAddress(a, env)).find((x) => x);
  if (!to) return { taken: false, why: "not sent to an app's address" };
  // The address names the company: everything the email does is for it (tenancy.ts).
  if (current()?.company !== to.company) return inCompany(to.company, SYSTEM, () => takeEmailIn(sql, m, read, now, env));
  const left = (why: string): TakenIn => (console.error(`Email in left unread: ${why}`), { taken: false, why });
  const schema = schemaFor(to.company);
  const s = q(schema);
  const [known] = await sql.unsafe(`select 1 from information_schema.tables where table_schema = $1 and table_name = 'email_in'`, [schema]);
  if (!known) return left("no such company");
  const [box] = await sql.unsafe<{ app: string; sheet: string }[]>(`select e.app, e.sheet from ${s}.email_in e join ${s}.apps a on a.id = e.app where e.token = $1 and a.removed_at is null`, [to.token]);
  if (!box) return left("no app has this address");
  const [sender] = await sql.unsafe<{ id: string }[]>(`select id from ${s}.people where lower(email) = lower($1)`, [m.from.trim()]);
  if (!sender) return left("not from a person of the company");
  if (!senderChecked(m)) return left("the sender's address wasn't confirmed (SPF or DKIM)");
  if (automatic(m)) return left("an automatic reply");
  const person = sender.id;

  const [tz] = await sql.unsafe<{ time_zone: string }[]>(`select time_zone from ${s}.company`);
  const day = dayIn(now, tz?.time_zone ?? "UTC");
  // Once per email: Postmark may post the same one twice.
  const [taken] = await sql.unsafe<{ id: string }[]>(
    `insert into ${s}.email_in_mail (message_id, person, app, sheet, subject, on_date, status, created_at) values ($1, $2, $3, $4, $5, $6, 'taking', $7) on conflict (message_id) do nothing returning id`,
    [m.messageId || `${to.token}:${now.getTime()}`, person, box.app, box.sheet, m.subject.slice(0, 500), day, now.toISOString()],
  );
  if (!taken) return { taken: false, why: "already taken" };
  const id = taken.id;
  const refuse = async (appName: string, why: string): Promise<TakenIn> => {
    await sql.begin(async (tx) => {
      await tx.unsafe(`update ${s}.email_in_mail set status = 'refused' where id = $1`, [id]);
      await answer(tx, s, person, m, appName, why, now);
    });
    return { taken: true, proposal: null };
  };

  const where = await asPerson(sql, to.company, person, now, async (call) => {
    const app = appOf(call.setup, box.app);
    const sheet = sheetOf(app, box.sheet);
    return { app, sheet, canAdd: await canAtAll(call, app, sheet, "add") };
  });
  const [count] = await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${s}.email_in_mail where person = $1 and on_date = $2`, [person, day]);
  if ((count?.n ?? 0) > MAX_EMAILS_IN) return refuse(where.app.file.name, `Bike takes at most ${MAX_EMAILS_IN} emails in from one person a day, and this is one more. Add it in Bike instead.`);
  if (!where.canAdd) return refuse(where.app.file.name, `You can't add ${where.sheet.row?.many ?? "rows"} in ${where.app.file.name}, so nothing was proposed from your email.`);

  // The attachments, each checked as an upload is (kind, size, what it holds, viruses) and kept as the sender's.
  const files: { id: string; name: string }[] = [];
  const kept: { name: string; body: Uint8Array }[] = [];
  const problems: string[] = [];
  for (const f of m.files ?? []) {
    try {
      files.push(await saveUpload(sql, { company: to.company, person, now }, { name: f.name, body: f.body }));
      kept.push(f);
    } catch (e) {
      if (!(e instanceof KernelError)) throw e;
      problems.push(`${f.name || "A file"}: ${e.message}`);
    }
  }

  const got = await read({ company: to.company, person, app: where.app.id, sheet: where.sheet.id, ...(await readable(m, kept)) });
  const values: Record<string, unknown> = got.ok ? { ...got.values } : {};
  const title = where.sheet.columns.find((c) => c.id === where.sheet.titleColumn);
  if (!got.ok && title && (title.type === "text" || title.type === "long_text") && bareSubject(m.subject)) values[title.id] = bareSubject(m.subject);
  where.sheet.columns.filter((c) => c.type === "file").forEach((c, i) => {
    if (files[i]) values[c.id] = files[i]!.id;
  });

  await sql.begin(async (tx) => {
    await tx.unsafe(`update ${s}.email_in_mail set status = 'waiting', proposed = $2, files = $3, problems = $4, could_not_read = $5 where id = $1`, [
      id,
      tx.json(values as never),
      tx.json(files as never),
      tx.json(problems as never),
      got.ok ? null : COULD_NOT_READ,
    ]);
    await logEvent(tx, to.company, { at: now, who: person, app: where.app.id, event: "email_in.received", details: { sheet: where.sheet.name, files: files.length } });
  });
  return { taken: true, proposal: id };
}

// ---- The proposals waiting on a person, and their answer.

export type EmailProposal = {
  id: string;
  app: string;
  appKey: string;
  appName: string;
  sheet: string;
  rowName: string; // "expense"
  subject: string;
  values: Record<string, unknown>;
  files: { id: string; name: string }[];
  problems: string[];
  couldNotRead: string | null;
  at: Date;
};

type MailRow = { id: string; person: string; app: string; sheet: string; subject: string; status: string; proposed: Record<string, unknown>; files: { id: string; name: string }[]; problems: string[]; could_not_read: string | null; created_at: Date };
const COLS = "id::text, person::text, app, sheet, subject, status, proposed, files, problems, could_not_read, created_at";

function proposalOf(apps: LoadedApp[], r: MailRow): EmailProposal | null {
  const app = apps.find((a) => a.id === r.app);
  const sheet = app?.file.sheets.find((x) => x.id === r.sheet);
  if (!app || !sheet) return null;
  return { id: r.id, app: app.id, appKey: app.key, appName: app.file.name, sheet: sheet.id, rowName: sheet.row?.one ?? "row", subject: r.subject, values: r.proposed, files: r.files, problems: r.problems, couldNotRead: r.could_not_read, at: r.created_at };
}

export async function emailProposalsFor(sql: postgres.Sql, w: Who): Promise<EmailProposal[]> {
  return asPerson(sql, w.company, w.person, w.now ?? new Date(), async (call) => {
    const rows = await call.tx.unsafe<MailRow[]>(`select ${COLS} from ${q(call.setup.schema)}.email_in_mail where person = $1 and status = 'waiting' order by created_at, seq`, [w.person]);
    return rows.flatMap((r) => proposalOf(call.setup.apps, r) ?? []);
  });
}

const NOT_YOURS = "That isn't waiting on you.";

export async function emailProposal(sql: postgres.Sql, w: Who, id: string): Promise<EmailProposal> {
  return asPerson(sql, w.company, w.person, w.now ?? new Date(), async (call) => {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new KernelError(NOT_YOURS);
    const [r] = await call.tx.unsafe<MailRow[]>(`select ${COLS} from ${q(call.setup.schema)}.email_in_mail where id = $1`, [id]);
    const p = r && r.person === w.person && r.status === "waiting" ? proposalOf(call.setup.apps, r) : null;
    if (!p) throw new KernelError(NOT_YOURS);
    return p;
  });
}

async function claim(tx: postgres.TransactionSql, company: string, person: string, id: string): Promise<MailRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new KernelError(NOT_YOURS);
  const [r] = await tx.unsafe<MailRow[]>(`select ${COLS} from ${q(schemaFor(company))}.email_in_mail where id = $1 for update`, [id]);
  if (!r || r.person !== person || r.status === "taking" || r.status === "refused") throw new KernelError(NOT_YOURS);
  if (r.status !== "waiting") throw new KernelError("That has already been added or declined.");
  return r;
}

// The sender's Add: the row as they left it, written through the one door as them, by email.
export async function addEmailed(sql: postgres.Sql, ctx: Omit<Ctx, "way">, id: string, values: Record<string, unknown>): Promise<Written> {
  return sql.begin(async (tx) => {
    const r = await claim(tx, ctx.company, ctx.person, id);
    const done = await writeIn(tx, { ...ctx, way: "email" }, [{ kind: "add", app: r.app, sheet: r.sheet, values }]);
    await tx.unsafe(`update ${q(schemaFor(ctx.company))}.email_in_mail set status = 'added', decided_at = $2, change_set = $3 where id = $1`, [id, (ctx.now ?? new Date()).toISOString(), done.changeSet]);
    return done;
  });
}

// Declined: nothing is written; the proposal is kept, marked.
export async function declineEmailed(sql: postgres.Sql, w: Who, id: string): Promise<void> {
  await sql.begin(async (tx) => {
    await claim(tx, w.company, w.person, id);
    await tx.unsafe(`update ${q(schemaFor(w.company))}.email_in_mail set status = 'declined', decided_at = $2 where id = $1`, [id, (w.now ?? new Date()).toISOString()]);
  });
}
