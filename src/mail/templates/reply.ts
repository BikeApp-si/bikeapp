// Bike's answer to an email reply, in the same thread: each change it made in plain words with an Undo for it, then
// what it skipped and why. No screen of its own; the notify email's layout.
import type { ReplyMail } from "../../kernel/replies.ts";
import { workspaceUrl } from "../../web/host.ts";
import type { Email } from "../send.ts";
import { esc, frame } from "./frame.ts";

export function replyEmail(e: { to: string; firstName: string; address: string; mark: string; mail: ReplyMail }): Email {
  const m = e.mail;
  const undo = (set: string) => workspaceUrl(e.address, `/undo?set=${set}`);
  const lead = m.lead
    ? `${e.firstName}, ${m.lead}`
    : m.done.length
    ? `Done, ${e.firstName}. Bike made ${m.done.length === 1 ? "this change" : `these ${m.done.length} changes`} from your reply:`
    : `${e.firstName}, Bike made no changes from your reply.`;
  const text = [
    lead,
    "",
    ...m.done.map((d) => (d.changeSet ? `${d.text}\nUndo: ${undo(d.changeSet)}` : d.text)),
    ...(m.skipped.length ? ["", "Skipped:", ...m.skipped.map((s) => `${s.what}: ${s.why}`)] : []),
    "",
    `Open Bike: ${workspaceUrl(e.address, "/home")}`,
  ].join("\n");
  const td = "padding:10px 0;border-bottom:1px solid #E3E6EA;vertical-align:top";
  const done = m.done
    .map((d) => `<tr><td style="${td}">${esc(d.text)}</td><td style="${td};text-align:right;white-space:nowrap;padding-left:16px">${d.changeSet ? `<a href="${esc(undo(d.changeSet))}" style="color:#1E90FF;text-decoration:none">Undo</a>` : ""}</td></tr>`)
    .join("");
  const skipped = m.skipped.map((s) => `<tr><td style="${td}"><b style="font-weight:500">${esc(s.what)}</b> · <span style="color:#62748E">${esc(s.why)}</span></td></tr>`).join("");
  const body = `<p style="margin:0;font-size:16px;line-height:1.5">${esc(lead)}</p>
${done ? `<table style="width:100%;border-collapse:collapse;font-size:15.5px;line-height:1.45;margin-top:8px">${done}</table>` : ""}
${skipped ? `<p style="margin:22px 0 4px;font-size:15px;font-weight:600">Skipped</p><table style="width:100%;border-collapse:collapse;font-size:15.5px;line-height:1.45">${skipped}</table>` : ""}`;
  return {
    to: e.to,
    subject: m.subject,
    text,
    html: frame({ mark: e.mark, body, width: 600, foot: false }),
    ...(m.inReplyTo ? { headers: { "In-Reply-To": m.inReplyTo, References: m.inReplyTo } } : {}),
  };
}
