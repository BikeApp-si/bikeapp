import nodemailer, { type Transporter } from "nodemailer";

// The one way Freewheel sends an email: Postmark in production, the company's own mail relay (SMTP) on its own
// server, memory in tests, and none
// where no mail relay is set (the open Bike before its IT sets one; development without a key), where an admin's
// sign-in code goes to the log instead (auth/signin.ts). Emails that can wait go through a company's outbox.
export type Attachment = { name: string; mime: string; content: Uint8Array };
// headers: threading an answer (In-Reply-To, References).
export type Email = { to: string; subject: string; text: string; html: string; replyTo?: string; attachments?: Attachment[]; headers?: Record<string, string> };

const memory = globalThis as unknown as { freewheelOutbox?: Email[] };

// Emails sent while EMAIL_PROVIDER=memory (tests).
export function outbox(): Email[] {
  return (memory.freewheelOutbox ??= []);
}

// A refused or failed send throws EmailError, so callers can say so plainly. A permanent one (an address that can
// never receive mail) is not worth trying again: the outbox lets it go.
export class EmailError extends Error {
  constructor(message: string, readonly permanent = false) {
    super(message);
  }
}

// The names set aside for examples and tests (RFC 2606, RFC 6761): sample teams use them, and mail to them only
// bounces, which counts against Bike's sending reputation.
const SET_ASIDE = /(^|[@.])example\.(com|net|org)$|[@.](example|test|invalid|localhost)$/i;
export const undeliverable = (to: string) => SET_ASIDE.test(to.trim());
// Postmark's refusals that won't change by trying again: an invalid address (300), a recipient marked inactive after
// a hard bounce or a spam complaint (406).
const POSTMARK_PERMANENT = new Set([300, 406]);
export const NO_RELAY = "No mail relay is set.";

// EMAIL_PROVIDER: memory, none, smtp or postmark; unset, postmark when EMAIL_API_KEY is set, smtp when SMTP_URL is
// (smtp://user:password@host:587, or smtps://…:465), else none.
export function emailProvider(env: Record<string, string | undefined> = process.env): string {
  if (env.EMAIL_PROVIDER) return env.EMAIL_PROVIDER;
  return env.EMAIL_API_KEY ? "postmark" : env.SMTP_URL ? "smtp" : "none";
}
export const mailRelay = (env: Record<string, string | undefined> = process.env) => emailProvider(env) !== "none";

const FROM = () => process.env.EMAIL_FROM ?? "Bike <bike@bikeapp.si>";

export async function send(email: Email): Promise<void> {
  const provider = emailProvider();
  if (provider === "memory") return void outbox().push(email);
  if (provider === "none") throw new EmailError(NO_RELAY);
  if (undeliverable(email.to)) throw new EmailError(`${email.to} is an example address that can't receive email.`, true);
  if (provider === "smtp") return sendSmtp(email);
  if (provider !== "postmark") throw new Error(`Email provider ${provider} isn't set up`);
  const token = process.env.EMAIL_API_KEY;
  if (!token) throw new Error("Set EMAIL_API_KEY (the Postmark server token)");
  const res = await fetch("https://api.postmarkapp.com/email", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", "X-Postmark-Server-Token": token },
    body: JSON.stringify({
      From: FROM(), ReplyTo: email.replyTo, To: email.to, Subject: email.subject, TextBody: email.text, HtmlBody: email.html, MessageStream: "outbound",
      ...(email.headers ? { Headers: Object.entries(email.headers).map(([Name, Value]) => ({ Name, Value })) } : {}),
      ...(email.attachments ? { Attachments: email.attachments.map((a) => ({ Name: a.name, ContentType: a.mime, Content: Buffer.from(a.content).toString("base64") })) } : {}),
    }),
  }).catch((e: Error) => Promise.reject(new EmailError(`Postmark unreachable: ${e.message}`)));
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { ErrorCode?: number; Message?: string };
    throw new EmailError(
      `Postmark refused the email (${res.status}${body.ErrorCode ? `, ${body.ErrorCode}` : ""}): ${body.Message ?? ""}`,
      POSTMARK_PERMANENT.has(body.ErrorCode ?? 0),
    );
  }
}

let smtp: Transporter | undefined;
async function sendSmtp(email: Email): Promise<void> {
  const url = process.env.SMTP_URL;
  if (!url) throw new Error("Set SMTP_URL (smtp://user:password@host:587)");
  smtp ??= nodemailer.createTransport(url);
  try {
    await smtp.sendMail({
      from: FROM(), to: email.to, subject: email.subject, text: email.text, html: email.html,
      ...(email.replyTo ? { replyTo: email.replyTo } : {}),
      ...(email.headers ? { headers: email.headers } : {}),
      ...(email.attachments ? { attachments: email.attachments.map((a) => ({ filename: a.name, contentType: a.mime, content: Buffer.from(a.content) })) } : {}),
    });
  } catch (e) {
    // 550–553: the relay says the mailbox doesn't exist or isn't allowed.
    const code = (e as { responseCode?: number }).responseCode ?? 0;
    throw new EmailError(`The mail relay refused the email: ${(e as Error).message}`, code >= 550 && code <= 553);
  }
}

// A code-sending action's own reply when the send failed: logged here, worded by the caller.
export async function orUnsent<T>(run: () => Promise<T>, unsent: () => T): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!(e instanceof EmailError)) throw e;
    console.error(`Code email not sent: ${e.message}`);
    return unsent();
  }
}
