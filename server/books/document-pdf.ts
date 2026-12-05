import { workspaces } from "@/db/schema";
import { formatDate, formatMoney, type Formats } from "@/lib/format";
import { rateLabel, stateName } from "@/lib/india";
import { tdsSection } from "@/lib/tds";
import { KernelError, workspaceFormats, type KernelCtx } from "@/server/kernel/context";
import type { Tx } from "@/server/kernel/tx";
import { DOC_NAMES, getDocument, type DocKind } from "@/server/kernel/books/documents";
import { getBookSettings } from "@/server/kernel/books/setup";

// A posted document as the PDF a customer gets (0.7, A3): for a tax invoice, what GST rules ask a tax invoice to say
// (CGST Rules, rule 46): the supplier's name, address and GSTIN; a number of at most 16 characters, unique in its
// financial year; the date; the recipient's name, address and GSTIN; the place of supply with its state and code; each
// line's description, HSN or SAC, quantity and unit, rate and taxable value; the GST rate and amount, as CGST and SGST
// or as IGST; the total; whether tax is payable on reverse charge; and a place for the authorised signatory.

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const TITLES: Record<DocKind, string> = { invoice: "Tax invoice", credit_note: "Credit note", bill: "Bill", debit_note: "Debit note" };

export async function documentHtml(tx: Tx, ctx: KernelCtx, id: string) {
  const data = await getDocument(tx, ctx, id);
  const d = data.document;
  if (d.status !== "posted") throw new KernelError("Only a posted document has a PDF.");
  const fmt: Formats = await workspaceFormats(tx);
  const settings = await getBookSettings(tx, ctx);
  const [ws] = await tx.select().from(workspaces);
  const money = (n: number) => esc(formatMoney(n, fmt));
  const same = !d.igst;
  const ours = [ws?.street, ws?.city, stateName(settings.state) ?? ws?.addressRegion].filter(Boolean).join(", ");
  const rows = data.lines
    .map(
      (l, i) =>
        `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td>${esc(l.hsn)}</td><td class="n">${esc(String(Number(l.quantity)))} ${esc(l.unit)}</td><td class="n">${money(l.rate)}</td><td class="n">${money(l.taxable)}</td><td class="n">${rateLabel(l.gstRate)}</td>${
          same ? `<td class="n">${money(l.cgst)}</td><td class="n">${money(l.sgst)}</td>` : `<td class="n">${money(l.igst)}</td>`
        }</tr>`,
    )
    .join("");
  const totals = [
    ["Taxable value", d.taxable],
    ...(same ? [["CGST", d.cgst], ["SGST", d.sgst]] : [["IGST", d.igst]]),
    ...(d.roundOff ? [["Round off", d.roundOff]] : []),
  ] as [string, number][];
  return {
    name: `${d.number!.replace(/\//g, "-")}.pdf`,
    html: `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4;margin:16mm 14mm}
body{font-family:Geist,-apple-system,system-ui,sans-serif;color:#0F172B;font-size:10pt;margin:0}
h1{font-size:16pt;margin:0 0 4px}.muted{color:#62748E}
.top{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid #90A1B9;padding-bottom:10px}
.parties{display:flex;gap:24px;margin:12px 0}.parties div{flex:1;line-height:1.5}.parties b{display:block}
table{width:100%;border-collapse:collapse;margin-top:8px}th{text-align:left;font-weight:600;border-bottom:1px solid #90A1B9;padding:5px 6px 5px 0;font-size:9pt}
td{border-bottom:1px solid #E3E6EA;padding:5px 6px 5px 0;vertical-align:top}.n{text-align:right}
.sum{margin-left:auto;width:260px;margin-top:10px}.sum div{display:flex;justify-content:space-between;padding:3px 0}.sum .total{border-top:1px solid #90A1B9;font-weight:600;font-size:11pt;padding-top:6px}
.foot{display:flex;justify-content:space-between;margin-top:28px;line-height:1.5}.sign{text-align:right;padding-top:36px}
</style></head><body>
<div class="top"><div><h1>${TITLES[d.kind]}</h1><div>${esc(d.number!)}${d.partyRef ? ` · their number ${esc(d.partyRef)}` : ""} · ${esc(formatDate(d.date, fmt))}${d.dueDate ? ` · due ${esc(formatDate(d.dueDate, fmt))}` : ""}</div>${d.againstNumber ? `<div class="muted">Against ${esc(d.againstNumber)}</div>` : ""}</div>
<div style="text-align:right;line-height:1.5"><b>${esc(ws?.name ?? "")}</b><br>${esc(ours)}${settings.gstin ? `<br>GSTIN ${esc(settings.gstin)}` : ""}</div></div>
<div class="parties"><div><span class="muted">${d.kind === "invoice" || d.kind === "credit_note" ? "Bill to" : "From"}</span><b>${esc(data.party.name)}</b>${esc(data.party.address)}${data.party.gstin ? `<br>GSTIN ${esc(data.party.gstin)}` : ""}${data.party.state ? `<br>${esc(stateName(data.party.state) ?? "")} (${esc(data.party.state)})` : ""}</div>
<div><span class="muted">Place of supply</span><b>${esc(stateName(d.placeOfSupply) ?? "")} (${esc(d.placeOfSupply)})</b>Tax payable on reverse charge: No</div></div>
<table><thead><tr><th>#</th><th>Description</th><th>HSN/SAC</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Taxable value</th><th class="n">GST</th>${same ? `<th class="n">CGST</th><th class="n">SGST</th>` : `<th class="n">IGST</th>`}</tr></thead><tbody>${rows}</tbody></table>
<div class="sum">${totals.map(([k, v]) => `<div><span class="muted">${k}</span><span>${money(v)}</span></div>`).join("")}<div class="total"><span>Total</span><span>${money(d.total)}</span></div>${d.tds ? `<div><span class="muted">TDS${d.tdsSection ? ` (${esc(tdsSection(d.tdsSection)?.label ?? "")})` : ""}</span><span>${money(-d.tds)}</span></div><div class="total"><span>Payable</span><span>${money(d.total - d.tds)}</span></div>` : ""}</div>
${d.memo ? `<p>${esc(d.memo)}</p>` : ""}
<div class="foot"><div class="muted">${esc(DOC_NAMES[d.kind])} ${esc(d.number!)}</div><div class="sign">For ${esc(ws?.name ?? "")}<br><br>Authorised signatory</div></div>
</body></html>`,
  };
}
