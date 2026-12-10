import type { Email } from "../mail/send.ts";

import { esc } from "../mail/templates/frame.ts";

// topic "setup": from "Book a 30-minute setup" (home page and Pricing), so the email says Setup call.
export type ContactMessage = { name: string; email: string; company: string; message: string; topic?: "setup" };

const FIELDS: [Exclude<keyof ContactMessage, "topic">, string][] = [
  ["name", "Name"],
  ["email", "Email"],
  ["company", "Company"],
  ["message", "Message"],
];

// The contact form on bikeapp.si (/contact), sent to whoever reads it (APPLY_TO); a reply goes to the sender.
export function contactEmail(m: ContactMessage, to: string): Email {
  const rows = FIELDS.filter(([k]) => m[k]);
  const intro = m.topic === "setup" ? "A setup call request from bikeapp.si’s contact form." : "A new message from bikeapp.si’s contact form.";
  const text = [intro, "", ...rows.map(([k, label]) => `${label}: ${m[k]}`), "", "Reply to this email to answer them."].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#F8FAFC;font-family:Geist,Inter,system-ui,sans-serif;color:#0F172B">
<div style="max-width:560px;margin:0 auto;padding:32px 16px">
<div style="background:#FFFFFF;border:1px solid #E3E6EA;border-radius:12px;padding:28px 32px">
<p style="margin:0 0 16px;font-size:16px">${intro}</p>
<table style="width:100%;border-collapse:collapse;font-size:15px;line-height:1.5">${rows
    .map(([k, label]) => `<tr><td style="padding:8px 16px 8px 0;border-bottom:1px solid #E3E6EA;color:#62748E;white-space:nowrap;vertical-align:top">${label}</td><td style="padding:8px 0;border-bottom:1px solid #E3E6EA;white-space:pre-wrap">${esc(m[k])}</td></tr>`)
    .join("")}</table>
<p style="margin:16px 0 0;font-size:15px;color:#62748E">Reply to this email to answer them.</p>
</div></div></body></html>`;
  return { to, subject: `${m.topic === "setup" ? "Setup call" : "Contact"}: ${m.name}${m.company ? `, ${m.company}` : ""}`, text, html, replyTo: m.email };
}
