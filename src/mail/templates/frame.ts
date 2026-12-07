// What every Bike email shares, from Bike 1's templates: the mark at the top (the company's logo once an admin has
// uploaded one, Bike's B until then), the white card, the blue button, and Privacy and Terms at the foot.
import { rootUrl, workspaceUrl } from "../../web/host.ts";

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// Images by address, as email needs; the logo's time in the address makes a new logo a new image.
export function markUrl(company: { address: string; logoAt: Date | null } | null): string {
  return company?.logoAt ? workspaceUrl(company.address, `/logo.png?v=${company.logoAt.getTime()}`) : rootUrl("/email-logo.png");
}

export function markImg(src: string): string {
  return `<img src="${esc(src)}" alt="" height="40" style="display:block;height:40px;width:auto;max-width:160px;border:0;border-radius:10px">`;
}

export const button = (link: string, label: string) =>
  `<a href="${esc(link)}" style="display:inline-block;margin-top:16px;padding:8px 16px;border-radius:6px;background:#1E90FF;color:#FFFFFF;font-size:16px;font-weight:500;text-decoration:none">${esc(label)}</a>`;

const FOOT = `<p style="margin:24px 0 0;text-align:center;font-size:15px"><a href="https://bikeapp.si/privacy" style="color:#62748E;text-decoration:none">Privacy</a>&nbsp;&nbsp;&nbsp;&nbsp;<a href="https://bikeapp.si/terms" style="color:#62748E;text-decoration:none">Terms</a></p>`;

export function frame(o: { mark: string; body: string; width?: number; foot?: boolean }): string {
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#F8FAFC;font-family:Geist,Inter,system-ui,sans-serif;color:#0F172B">
<div style="max-width:${o.width ?? 600}px;margin:0 auto;padding:32px 16px">
<div style="background:#FFFFFF;border:1px solid #E3E6EA;border-radius:12px;padding:28px 32px">
<div style="margin:0 0 20px">${markImg(o.mark)}</div>
${o.body}
</div>${o.foot === false ? "" : `\n${FOOT}`}
</div></body></html>`;
}

// A row on the person's own company address.
export const rowLink = (address: string, app: string, sheet: string, row: string) => workspaceUrl(address, `/a/${app}?sheet=${sheet}&row=${row}`);
