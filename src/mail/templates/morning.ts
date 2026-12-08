// Screen 8i, from Bike 1's morning email: what waits on a person today, each item opening its row.
import type { MorningItem } from "../../kernel/morning.ts";
import { workspaceUrl } from "../../web/host.ts";
import type { Email } from "../send.ts";
import { button, esc, frame, rowLink } from "./frame.ts";

// What an item asks, as 8i writes it: "Interview · your scorecard, due today", "Submitted · approve or decline".
export function itemLine(i: MorningItem, today: string): string {
  const where = i.step ?? i.rowName;
  const ask = i.label ? i.label.charAt(0).toLowerCase() + i.label.slice(1) : "";
  const due = i.due === today ? ", due today" : "";
  return ask ? `${where} · ${ask}${due}` : `${where}${due}`;
}

export function morningEmail(e: { to: string; firstName: string; company: string; address: string; mark: string; date: string; items: MorningItem[]; replies?: boolean }): Email {
  const n = e.items.length;
  const subject = `${n} ${n === 1 ? "thing waits" : "things wait"} on you at ${e.company}`;
  const link = (i: MorningItem) => rowLink(e.address, i.app, i.sheetId, i.rowId);
  const home = workspaceUrl(e.address, "/home");
  const footer = `You get this email on mornings when something waits on you; on other days there is none. Each item opens the row in Bike.${e.replies ? " Reply to this email to act on it in your own words." : ""}`;
  const text = [
    `Good morning ${e.firstName}, here is what waits on you in Bike today.`,
    "",
    ...e.items.map((i) => `${i.appName}  ${i.title}  ${itemLine(i, e.date)}\n${link(i)}`),
    "",
    `Open Bike: ${home}`,
    "",
    footer,
  ].join("\n");
  const td = "padding:10px 0;border-bottom:1px solid #E3E6EA";
  const rows = e.items
    .map(
      (i) => `<tr>
<td style="${td};color:#62748E;white-space:nowrap;padding-right:24px">${esc(i.appName)}</td>
<td style="${td};white-space:nowrap;padding-right:24px"><a href="${esc(link(i))}" style="color:#0F172B;text-decoration:none">${esc(i.title)}</a></td>
<td style="${td}"><a href="${esc(link(i))}" style="color:#0F172B;text-decoration:none">${esc(itemLine(i, e.date))}</a></td>
</tr>`,
    )
    .join("");
  const body = `<p style="margin:0 0 16px;font-size:15px;line-height:1.5">Good morning ${esc(e.firstName)}, here is what waits on you in Bike today.</p>
<table style="width:100%;border-collapse:collapse;font-size:16px;line-height:1.4">${rows}</table>
${button(home, "Open Bike")}
<p style="margin:20px 0 0;font-size:15px;line-height:1.6;color:#62748E">${esc(footer)}</p>`;
  return { to: e.to, subject, text, html: frame({ mark: e.mark, body }) };
}
