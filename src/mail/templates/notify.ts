// A rule's notify action, from Bike 1: its message about one row, with a link to that row. And the "ready" notice
// (5h: "I'll email you when it's ready"), in the same layout.
import { workspaceUrl } from "../../web/host.ts";
import type { Email } from "../send.ts";
import { button, esc, frame, rowLink } from "./frame.ts";

export type NotifyPayload = { message: string; app: string; appName: string; sheet: string; row: string; title: string };
export type ReadyPayload = { app: string; appName: string };

export function notifyEmail(e: { to: string; address: string; mark: string; payload: NotifyPayload }): Email {
  const p = e.payload;
  const link = rowLink(e.address, p.app, p.sheet, p.row);
  const subject = `${p.appName} · ${p.title}`;
  const body = `<p style="margin:0;font-size:16px;line-height:1.5">${esc(p.message)}</p>
<p style="margin:12px 0 0;font-size:15px;color:#62748E">${esc(p.appName)} · <a href="${esc(link)}" style="color:#0F172B">${esc(p.title)}</a></p>
${button(link, "Open Bike")}`;
  return { to: e.to, subject, text: [p.message, "", subject, link].join("\n"), html: frame({ mark: e.mark, body, width: 560, foot: false }) };
}

export function readyEmail(e: { to: string; address: string; mark: string; payload: ReadyPayload }): Email {
  const link = workspaceUrl(e.address, `/a/${e.payload.app}`);
  const line = `${e.payload.appName} is ready.`;
  const body = `<p style="margin:0;font-size:16px;line-height:1.5">${esc(line)}</p>\n${button(link, "Open Bike")}`;
  return { to: e.to, subject: line, text: [line, link].join("\n"), html: frame({ mark: e.mark, body, width: 560, foot: false }) };
}
