// A posted document as the PDF a customer or supplier gets (Bike 1's server/books/document-pdf.ts, A3), printed by
// lib/pdf.ts so it needs no browser. What it says follows what a tax invoice must say where tax has credit (India's CGST
// Rules, rule 46, among others): the company's name, address and tax number; the number and date; the party's name,
// address and tax number; the place of supply, where the pack has regions; each line's description, item code,
// quantity and unit, price and taxable value; the rate and each part of the tax; the total; and a place for the
// authorised signatory. Every name (GSTIN, HSN or SAC, CGST, TDS) is the company's country pack's.
import { KernelError } from "../kernel/company.ts";
import { companyFormats } from "../kernel/settings.ts";
import { formatDate, type Formats } from "../lib/format.ts";
import { A4, fit, pdf, type Op } from "../lib/pdf.ts";
import { S, type Tx, type Who } from "./access.ts";
import { DOC_NAMES, getDocument, type DocKind } from "./documents.ts";
import { decimalsOf } from "./money.ts";
import { booksSetup, regionName } from "./setup.ts";
import { rateLabelFor, withholdingSection } from "./tax.ts";

const M = 42; // 15 mm
const GREY = "#62748E";
const LIGHT = "#90A1B9";
const RULE = "#E3E6EA";

export async function documentPdf(tx: Tx, w: Who, id: string): Promise<{ name: string; bytes: Uint8Array }> {
  const data = await getDocument(tx, w, id);
  const d = data.document;
  if (d.status !== "posted" || !d.number) throw new KernelError("Only a posted document has a PDF.");
  const b = await booksSetup(tx, w);
  const pack = b.packed;
  const f: Formats = await companyFormats(tx, w.company);
  const [co] = await tx.unsafe<{ name: string | null; street: string | null; city: string | null; address_region: string | null }[]>(`select name, street, city, address_region from ${S(w)}.company`);
  const company = co?.name ?? w.company;
  // Amounts as plain numbers with their minor digits (the PDF's font has no ₹), the currency named once in the head.
  const places = decimalsOf(d.currency);
  const amount = new Intl.NumberFormat(f.grouping === "indian" ? "en-IN" : "en-US", { minimumFractionDigits: places, maximumFractionDigits: places });
  const money = (n: number) => amount.format(n / 10 ** places);
  const region = (code: string) => (code ? `${regionName(pack, code) ?? code} (${code})` : "");
  const titles: Record<DocKind, string> = { invoice: pack.tax.pattern === "credit" ? "Tax invoice" : "Invoice", credit_note: "Credit note", bill: "Bill", debit_note: "Debit note" };
  const sales = d.kind === "invoice" || d.kind === "credit_note";
  const width = A4.width - 2 * M;
  const right = M + width;
  let page: Op[] = [];
  const pages: Op[][] = [page];
  const ops = { push: (...o: Op[]) => page.push(...o) };
  let y = 60;

  // The head: the title and number on the left, the company on the right.
  ops.push({ text: titles[d.kind], x: M, y, size: 18, font: "bold" });
  ops.push({ text: company, x: right, y: y - 6, size: 11, font: "bold", align: "right" });
  const ours = [co?.street, co?.city, regionName(pack, b.region) ?? co?.address_region].filter(Boolean).join(", ");
  const usLines = [ours, b.taxNumber && pack.numbers.company ? `${pack.numbers.company.name} ${b.taxNumber}` : ""].filter(Boolean);
  usLines.forEach((t, i) => ops.push({ text: fit(t, 240, 9), x: right, y: y + 8 + i * 12, size: 9, color: GREY, align: "right" }));
  y += 18;
  const head = [d.number, `in ${d.currency}`, d.partyRef ? `their number ${d.partyRef}` : "", formatDate(d.date, f), d.dueDate ? `due ${formatDate(d.dueDate, f)}` : ""].filter(Boolean).join(" · ");
  ops.push({ text: head, x: M, y, size: 10 });
  if (d.againstNumber) ops.push({ text: `Against ${d.againstNumber}`, x: M, y: (y += 13), size: 10, color: GREY });
  y = Math.max(y, 60 + 8 + usLines.length * 12) + 12;
  ops.push({ line: [M, y, right, y], color: LIGHT });
  y += 20;

  // The party, and where it's supplied.
  const half = width / 2;
  const theirs = [data.party.address, data.party.taxNumber ? `${pack.numbers.party?.name ?? "Tax number"} ${data.party.taxNumber}` : "", pack.regions.length ? region(data.party.region) : ""].filter(Boolean);
  ops.push({ text: sales ? "Bill to" : "From", x: M, y, size: 9, color: GREY });
  ops.push({ text: fit(data.party.name, half - 12, 10, "bold"), x: M, y: y + 13, size: 10, font: "bold" });
  theirs.forEach((t, i) => ops.push({ text: fit(t, half - 12, 9), x: M, y: y + 26 + i * 12, size: 9 }));
  if (pack.regions.length && d.place) {
    ops.push({ text: "Place of supply", x: M + half, y, size: 9, color: GREY });
    ops.push({ text: region(d.place), x: M + half, y: y + 13, size: 10, font: "bold" });
  }
  if (d.rate) ops.push({ text: `In ${d.currency}, at ${d.rate} ${b.currency} for one`, x: M + half, y: y + 26, size: 9 });
  y += 26 + theirs.length * 12 + 18;

  // The lines.
  const taxed = pack.tax.pattern !== "none";
  const parts = Object.keys(d.parts);
  const code = pack.tax.itemCode?.name;
  type Col = { label: string; w: number; right?: boolean; cell: (l: (typeof data.lines)[number], i: number) => string };
  const cols: Col[] = [
    { label: "#", w: 18, cell: (_, i) => String(i + 1) },
    { label: "Description", w: 0, cell: (l) => l.description },
    ...(code ? [{ label: code, w: 72, cell: (l: (typeof data.lines)[number]) => l.itemCode }] : []),
    { label: "Quantity", w: 54, right: true, cell: (l) => `${Number(l.quantity)}${l.unit ? ` ${l.unit}` : ""}` },
    { label: "Price", w: 64, right: true, cell: (l) => money(l.price) },
    { label: "Taxable value", w: 72, right: true, cell: (l) => money(l.taxable) },
    ...(taxed ? [{ label: pack.tax.name, w: 36, right: true, cell: (l: (typeof data.lines)[number]) => rateLabelFor(pack)(l.taxRate) }] : []),
    ...parts.map((p) => ({ label: p, w: 60, right: true, cell: (l: (typeof data.lines)[number]) => money(l.parts[p] ?? 0) })),
  ];
  cols[1]!.w = width - cols.reduce((n, c) => n + c.w, 0);
  const row = (cells: string[], bold: boolean) => {
    let x = M;
    cols.forEach((c, i) => {
      const t = fit(cells[i]!, c.w - 6, 9, bold ? "bold" : "regular");
      ops.push({ text: t, x: c.right ? x + c.w - 4 : x, y, size: 9, font: bold ? "bold" : "regular", align: c.right ? "right" : "left" });
      x += c.w;
    });
  };
  row(cols.map((c) => c.label), true);
  ops.push({ line: [M, y + 6, right, y + 6], color: LIGHT });
  y += 19;
  data.lines.forEach((l, i) => {
    if (y > A4.height - 120) {
      page = [];
      pages.push(page);
      y = 60;
    }
    row(cols.map((c) => c.cell(l, i)), false);
    page.push({ line: [M, y + 6, right, y + 6], color: RULE });
    y += 18;
  });

  // The totals, at the right.
  const W = pack.withholding;
  const totals: [string, number, boolean][] = [
    ["Taxable value", d.taxable, false],
    ...parts.map((p): [string, number, boolean] => [p, d.parts[p] ?? 0, false]),
    ...(d.roundOff ? [["Round off", d.roundOff, false] as [string, number, boolean]] : []),
    ["Total", d.total, true],
    ...(d.withheld ? [[`${W?.name ?? "Withheld"}${d.withholdingSection ? ` (${withholdingSection(pack, d.withholdingSection)?.label ?? d.withholdingSection})` : ""}`, -d.withheld, false] as [string, number, boolean], ["Payable", d.total - d.withheld, true] as [string, number, boolean]] : []),
  ];
  if (y > A4.height - 60 - totals.length * 16 - 80) {
    page = [];
    pages.push(page);
    y = 60;
  }
  y += 8;
  const left = right - 250;
  for (const [label, n, strong] of totals) {
    if (strong) page.push({ line: [left, y - 11, right, y - 11], color: LIGHT });
    page.push({ text: fit(label, 170, 10), x: left, y, size: strong ? 11 : 10, font: strong ? "bold" : "regular", color: strong ? undefined : GREY });
    page.push({ text: money(n), x: right, y, size: strong ? 11 : 10, font: strong ? "bold" : "regular", align: "right" });
    y += strong ? 20 : 16;
  }
  if (d.memo) {
    y += 8;
    page.push({ text: fit(d.memo, width, 10), x: M, y, size: 10 });
    y += 14;
  }

  // What the law asks for on an invoice.
  if (d.kind === "invoice")
    for (const line of pack.tax.invoiceLines) {
      y += 14;
      page.push({ text: fit(line, width, 9.5), x: M, y, size: 9.5, color: GREY });
    }

  // The foot: the document's name and number, and the signatory.
  y += 30;
  page.push({ text: `${DOC_NAMES[d.kind]} ${d.number}`, x: M, y: y + 36, size: 9, color: GREY });
  page.push({ text: `For ${company}`, x: right, y, size: 10, align: "right" });
  page.push({ text: "Authorised signatory", x: right, y: y + 36, size: 10, align: "right" });
  pages.forEach((p, i) => {
    if (pages.length > 1) p.push({ text: `Page ${i + 1} of ${pages.length}`, x: right, y: A4.height - 30, size: 8.5, color: LIGHT, align: "right" });
  });
  return { name: `${d.number.replace(/\//g, "-")}.pdf`, bytes: pdf(pages, `${titles[d.kind]} ${d.number}`) };
}
