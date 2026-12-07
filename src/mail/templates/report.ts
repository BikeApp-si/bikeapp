// m33-e, from Bike 1: a scheduled report's email, its title and when it ran, the table, the PDF attached, a link to
// the report in Bike. And the one sent when its query can't run any more, with the plain reason.
import type { ReportView } from "../../kernel/report/view.ts";
import { workspaceUrl } from "../../web/host.ts";
import type { Attachment, Email } from "../send.ts";
import { button, esc, frame } from "./frame.ts";

const foot = (every: string) => `You get this ${every.replace(/^Every/, "every")} because you scheduled it. Stop it from the report in Bike.`;
const small = (s: string) => `<p style="margin:20px 0 0;font-size:13.5px;color:#90A1B9">${esc(s)}</p>`;

export function reportEmail(e: { to: string; address: string; mark: string; view: ReportView; asOf: string; read: string; every: string; pdf: Uint8Array; chatId: string }): Email {
  const v = e.view;
  const link = workspaceUrl(e.address, `/home?chat=${e.chatId}&report=${v.id}`);
  const line = `As of ${e.asOf} · from ${v.sources}${e.read ? ` · ${e.read}` : ""}`;
  const cell = "padding:9px 14px 9px 0;text-align:left;border-bottom:1px solid #E3E6EA;font-size:15px";
  const table = `<table style="width:100%;border-collapse:collapse;margin-top:16px"><tr>${v.table.columns.map((c) => `<th style="${cell};font-weight:600">${esc(c)}</th>`).join("")}</tr>${v.table.rows
    .map((r) => `<tr>${r.map((c) => `<td style="${cell}">${esc(c)}</td>`).join("")}</tr>`)
    .join("")}</table>`;
  const said = "How it was worked out is in the PDF.";
  const body = `<p style="margin:0;font-size:18px;font-weight:600">${esc(v.title)}</p>
<p style="margin:4px 0 0;font-size:15px;color:#62748E">${esc(line)}</p>
${table}
<p style="margin:16px 0 0;font-size:15px;color:#62748E">${said}</p>
${button(link, "Open in Bike")}
${small(foot(e.every))}`;
  const text = [v.title, line, "", v.table.columns.join(" · "), ...v.table.rows.map((r) => r.join(" · ")), "", said, link, "", foot(e.every)].join("\n");
  const pdf: Attachment = { name: `${v.title}.pdf`, mime: "application/pdf", content: e.pdf };
  return { to: e.to, subject: `${v.title} · as of ${e.asOf.split(",").slice(0, 2).join(",")}`, text, html: frame({ mark: e.mark, body, width: 560, foot: false }), attachments: [pdf] };
}

export function reportRefusedEmail(e: { to: string; address: string; mark: string; title: string; chatId: string; reason: string; every: string }): Email {
  const link = workspaceUrl(e.address, `/home?chat=${e.chatId}`);
  const say = `Bike couldn't run “${e.title}” today: ${e.reason}`;
  const body = `<p style="margin:0;font-size:16px;line-height:1.5">${esc(say)}</p>${button(link, "Open in Bike")}${small(foot(e.every))}`;
  return { to: e.to, subject: `${e.title} · couldn't run`, text: [say, "", link, "", foot(e.every)].join("\n"), html: frame({ mark: e.mark, body, width: 560, foot: false }) };
}
