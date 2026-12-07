// N3, from Bike 1: a rule's digest, one email listing its rows as a table, each row opening in Bike.
import type { DigestMail } from "../../kernel/digest.ts";
import { formatDate, type Formats } from "../../lib/format.ts";
import { workspaceUrl } from "../../web/host.ts";
import type { Email } from "../send.ts";
import { button, esc, frame, rowLink } from "./frame.ts";

export function digestEmail(e: { to: string; firstName: string; address: string; mark: string; mail: DigestMail; formats: Formats }): Email {
  const m = e.mail;
  const n = m.rows.length;
  const subject = `${m.title} · ${n}`;
  const link = (rowId: string) => rowLink(e.address, m.appId, m.sheetId, rowId);
  const lead = `Hello ${e.firstName}, ${n === 1 ? "one row" : `${n} rows`} in ${m.app} for ${formatDate(m.on, e.formats)}.`;
  const footer = `A rule in ${m.app} sends this on days it has rows to list; on other days there is none. An admin can change it or turn it off in Customize.`;
  const text = [lead, "", m.columns.join("  ·  "), ...m.rows.map((r) => `${r.cells.join("  ·  ")}\n${link(r.rowId)}`), "", footer].join("\n");
  const cell = "padding:8px 16px 8px 0;border-bottom:1px solid #E3E6EA;vertical-align:top";
  const head = m.columns.map((c) => `<th style="${cell};text-align:left;font-weight:600;color:#62748E;white-space:nowrap">${esc(c)}</th>`).join("");
  const rows = m.rows
    .map((r) => `<tr>${r.cells.map((c, i) => `<td style="${cell}">${i === 0 ? `<a href="${esc(link(r.rowId))}" style="color:#0F172B;font-weight:500">${esc(c)}</a>` : esc(c)}</td>`).join("")}</tr>`)
    .join("");
  const body = `<p style="margin:0 0 6px;font-size:18px;font-weight:600">${esc(m.title)}</p>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${esc(lead)}</p>
<table style="width:100%;border-collapse:collapse;font-size:15px;line-height:1.4"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>
${button(workspaceUrl(e.address, `/a/${m.appId}?sheet=${m.sheetId}`), `Open ${m.app}`)}
<p style="margin:20px 0 0;font-size:15px;line-height:1.6;color:#62748E">${esc(footer)}</p>`;
  return { to: e.to, subject, text, html: frame({ mark: e.mark, body, width: 720 }) };
}
