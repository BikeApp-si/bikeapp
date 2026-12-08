// 11h: the report as a PDF, from the same table as the panel: the company, the title, where it comes from, who made
// it and when, the table with its total, how it was worked out, and the company's address at the foot of each page.
// Printed by lib/pdf.ts, so it needs no browser; the chart stays in Bike (plan §9j, F13).
import type { ReportView } from "../kernel/report/view.ts";
import { A4, fit, pdf, type Op } from "../lib/pdf.ts";

const M = 51; // 18 mm
const GREY = "#62748E";
const LIGHT = "#90A1B9";
const RULE = "#E3E6EA";

export function reportPdf(v: ReportView, made: { by: string; company: string; address: string }): Uint8Array {
  const width = A4.width - 2 * M;
  const t = v.print;
  const colW = width / Math.max(1, t.columns.length);
  const pages: Op[][] = [];
  let ops: Op[] = [];
  let y = 0;
  const newPage = () => {
    ops = [];
    pages.push(ops);
    y = 62;
  };
  const cells = (row: string[], bold: boolean) => {
    row.forEach((c, i) => {
      const right = t.numeric[i];
      const x = M + i * colW + (right ? colW - 8 : 0);
      ops.push({ text: fit(c, colW - 10, 10, bold ? "bold" : "regular"), x, y, size: 10, font: bold ? "bold" : "regular", align: right ? "right" : "left" });
    });
  };
  const head = () => {
    cells(t.columns, true);
    ops.push({ line: [M, y + 6, M + width, y + 6], color: LIGHT });
    y += 20;
  };

  newPage();
  ops.push({ text: made.company, x: M, y, size: 11, font: "bold" });
  y += 34;
  ops.push({ text: v.title, x: M, y, size: 20, font: "bold" });
  y += 18;
  ops.push({ text: `${v.period ? `${v.period} · ` : ""}from ${v.sources} · made by ${made.by} on ${v.ranOn}`, x: M, y, size: 10, color: GREY });
  y += 30;
  head();
  const bottom = A4.height - 70;
  const rows: [string[], boolean][] = [...t.rows.map((r): [string[], boolean] => [r, false]), ...(t.total ? [[t.total, true] as [string[], boolean]] : [])];
  for (const [r, total] of rows) {
    if (y > bottom) {
      newPage();
      head();
    }
    cells(r, total);
    ops.push({ line: [M, y + 6, M + width, y + 6], color: RULE });
    y += 18;
  }
  if (v.how.length) {
    y += 14;
    if (y > bottom - 20) newPage();
    ops.push({ text: "How it was worked out", x: M, y, size: 10, font: "bold" });
    y += 15;
    for (const line of v.how) {
      if (y > bottom) newPage();
      ops.push({ text: fit(line, width, 10), x: M, y, size: 10 });
      y += 15;
    }
  }
  pages.forEach((p, i) => {
    p.push({ text: `${made.company} · ${made.address}`, x: M, y: A4.height - 36, size: 8.5, color: LIGHT });
    p.push({ text: `Page ${i + 1} of ${pages.length}`, x: M + width, y: A4.height - 36, size: 8.5, color: LIGHT, align: "right" });
  });
  return pdf(pages, v.title);
}
