// bikeapp.si/contact (F17): Contact in the site's menu (Nov 22; it replaced the pilot form at /apply, which now leads
// here). A plain form, posted back here: the page comes back with the thank-you in the form's place, or the form again
// with what was typed and what's missing. Emailed to APPLY_TO, the sender as Reply-To. Nothing is kept.
import type { Child } from "hono/jsx";
import { limitApplication } from "../../auth/rate-limit.ts";
import { EmailError, send } from "../../mail/send.ts";
import { requestMeta } from "../../web/request.ts";
import type { Ctx, Deps, RouteDef } from "../../web/routes.ts";
import { contactEmail, type ContactMessage } from "../contact-email.ts";
import { PILOT_EMAIL } from "../pilot.ts";
import { DIM, LINK, PageIntro, PANEL, SECOND, SitePage, TEXT } from "./chrome.tsx";

export type ContactState = { error: string | null; values: ContactMessage; sent?: { firstName: string; email: string } };

const EMPTY: ContactState = { error: null, values: { name: "", email: "", company: "", message: "" } };
// "Book a 30-minute setup" leads here with ?topic=setup: the message says so, ready to send.
export const SETUP_LINE = "I’d like a 30-minute setup call for my company.";
const SETUP: ContactState = { error: null, values: { name: "", email: "", company: "", message: SETUP_LINE, topic: "setup" } };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (form: FormData, name: string, max: number) => String(form.get(name) ?? "").trim().slice(0, max);

export async function sendContact(c: Ctx, d: Deps, form: FormData): Promise<ContactState> {
  const values: ContactMessage = {
    name: text(form, "name", 120),
    email: text(form, "email", 200).toLowerCase(),
    company: text(form, "company", 120),
    message: text(form, "message", 4000),
    ...(form.get("topic") === "setup" ? { topic: "setup" as const } : {}),
  };
  const sent = { firstName: values.name.split(/\s+/)[0] ?? values.name, email: values.email };
  // A field people can't see: only a bot fills it in. It gets the same thank-you, and nothing is sent.
  if (text(form, "website", 200)) return { error: null, values, sent };
  if (!values.name) return { error: "Please enter your name.", values };
  if (!EMAIL.test(values.email)) return { error: "Please enter your email.", values };
  if (!values.message) return { error: "Please write your message.", values };
  const limited = await limitApplication(d.sql, requestMeta(c).ip, d.now());
  if (!limited.ok) return { error: `Too many messages from this network. Try again in ${limited.retryInMinutes} minutes.`, values };
  try {
    await send(contactEmail(values, process.env.APPLY_TO ?? "wade@bikeapp.si"));
  } catch (e) {
    if (!(e instanceof EmailError)) throw e;
    console.error(`Contact message not sent: ${e.message}`);
    return { error: `We couldn’t send that just now. Please try again, or write to ${PILOT_EMAIL}.`, values };
  }
  return { error: null, values, sent };
}

const INPUT = `width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #E3E6EA;border-radius:8px;background:#F1F5F9;color:${TEXT};font:inherit;font-size:15px`;

function Field({ label, children }: { label: string; children?: Child }) {
  return (
    <label style="display:flex;flex-direction:column;gap:6px;font-size:14px;font-weight:500;color:#0F172B">
      <span>{label}</span>
      {children}
    </label>
  );
}

// The form; once sent, a thank-you takes its place.
export function ContactForm({ state }: { state: ContactState }) {
  if (state.sent)
    return (
      <div role="status" style="display:flex;flex-direction:column;align-items:center;gap:12px;padding:24px 0;text-align:center">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={LINK} stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="m9 12 2 2 4-4"></path>
        </svg>
        <h2 style="margin:0;font-size:22px;font-weight:600;letter-spacing:-.01em;color:#0F172B">Thanks, {state.sent.firstName}.</h2>
        <p style={`margin:0;font-size:16px;line-height:1.6;color:${DIM}`}>We’ll reply to {state.sent.email} within a few days.</p>
      </div>
    );
  const v = state.values;
  return (
    <form method="post" action="/contact" style="display:flex;flex-direction:column;gap:16px">
      <Field label="Your name">
        <input name="name" autocomplete="name" required value={v.name} style={INPUT} />
      </Field>
      <Field label="Email">
        <input name="email" type="email" autocomplete="email" required value={v.email} style={INPUT} />
      </Field>
      <Field label="Company (optional)">
        <input name="company" autocomplete="organization" value={v.company} style={INPUT} />
      </Field>
      <Field label="Message">
        <textarea name="message" rows={6} required style={`${INPUT};resize:vertical`}>
          {v.message}
        </textarea>
      </Field>
      {v.topic ? <input type="hidden" name="topic" value={v.topic} /> : null}
      {/* Only bots fill this in. */}
      <input name="website" tabindex={-1} autocomplete="off" aria-hidden="true" style="display:none" />
      {state.error ? <p style="margin:0;text-align:center;font-size:15px;color:#FF8A9B">{state.error}</p> : null}
      <button type="submit" style="height:40px;border:0;border-radius:8px;background:#1E90FF;color:#FFFFFF;font:inherit;font-size:15px;font-weight:600;cursor:pointer">
        Send
      </button>
    </form>
  );
}

export function ContactPage({ state }: { state: ContactState }) {
  return (
    <SitePage title="Contact · Bike">
      <main>
        <PageIntro
          title={
            <>
              Contact <span style={SECOND}>us</span>
            </>
          }
        >
          Questions about Bike, pricing or running your own Bike? Write to us and we’ll reply within a few days.
        </PageIntro>
        <section style={`position:relative;max-width:560px;margin:64px auto 96px;padding:32px;box-sizing:border-box;border:1px solid #E3E6EA;border-radius:14px;background:${PANEL}`}>
          <ContactForm state={state} />
        </section>
      </main>
    </SitePage>
  );
}

export const contactRoutes: RouteDef[] = [
  { method: "get", path: "/contact", access: "root", handle: (c) => c.html(<ContactPage state={c.req.query("topic") === "setup" ? SETUP : EMPTY} />) },
  {
    method: "post",
    path: "/contact",
    access: "root",
    handle: async (c, d) => {
      const state = await sendContact(c, d, await c.req.formData());
      return c.html(<ContactPage state={state} />, state.error ? 400 : 200);
    },
  },
  // The pilot form's old address (until Nov 22): old links and emails lead to the contact form.
  { method: "get", path: "/apply", access: "root", handle: (c) => c.redirect("/contact", 303) },
];
