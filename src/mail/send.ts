// The one way Freewheel sends an email: Postmark in production, memory in tests, and none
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

// A refused or failed send throws EmailError, so callers can say so plainly.
export class EmailError extends Error {}
export const NO_RELAY = "No mail relay is set.";

// EMAIL_PROVIDER: memory, none or postmark; unset, postmark when EMAIL_API_KEY is set, else none.
export function emailProvider(env: Record<string, string | undefined> = process.env): string {
  if (env.EMAIL_PROVIDER) return env.EMAIL_PROVIDER;
  return env.EMAIL_API_KEY ? "postmark" : "none";
}
export const mailRelay = (env: Record<string, string | undefined> = process.env) => emailProvider(env) !== "none";

const FROM = () => process.env.EMAIL_FROM ?? "Bike <bike@bikeapp.si>";

export async function send(email: Email): Promise<void> {
  const provider = emailProvider();
  if (provider === "memory") return void outbox().push(email);
  if (provider === "none") throw new EmailError(NO_RELAY);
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
    throw new EmailError(`Postmark refused the email (${res.status}${body.ErrorCode ? `, ${body.ErrorCode}` : ""}): ${body.Message ?? ""}`);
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
