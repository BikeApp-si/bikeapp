import { stateName } from "@/lib/india";
import { tdsSection } from "@/lib/tds";
import type { balanceSheet, gstr1, gstr3b, profitAndLoss, StatementSection, tdsSummary } from "./statements";
import type { trialBalance } from "./reads";

// Each statement as plain tables (0.7, A5): the screen, the CSV and the PDF all draw these, so the three always agree.
// A money cell is paise; a rate cell is hundredths of a per cent.

export type Cell = string | number | null;
export type Column = { label: string; kind?: "money" | "rate" | "number" };
export type Row = { cells: Cell[]; strong?: boolean; indent?: number };
export type Table = { title: string; columns: Column[]; rows: Row[] };

export const STATEMENTS = ["trial-balance", "profit-and-loss", "balance-sheet", "gst", "tds"] as const;
export type Statement = (typeof STATEMENTS)[number];

const M = (label: string): Column => ({ label, kind: "money" });
const place = (code: string) => (code ? `${code} ${stateName(code) ?? ""}`.trim() : "");

export function trialBalanceTables(tb: Awaited<ReturnType<typeof trialBalance>>): Table[] {
  return [
    {
      title: "Trial balance",
      columns: [{ label: "Code" }, { label: "Account" }, M("Debit"), M("Credit")],
      rows: [...tb.rows.map((r) => ({ cells: [r.code, r.name, r.debit || null, r.credit || null] })), { cells: ["", "Total", tb.debit, tb.credit], strong: true }],
    },
  ];
}

function sectionRows(s: StatementSection | null, total: string): Row[] {
  if (!s) return [{ cells: [total, 0], strong: true }];
  return [
    ...s.lines.flatMap((l) => [{ cells: [l.heading, l.amount] as Cell[] }, ...l.accounts.map((a) => ({ cells: [`${a.code ? `${a.code} · ` : ""}${a.name}`, a.amount] as Cell[], indent: 1 }))]),
    { cells: [total, s.amount], strong: true },
  ];
}

export function profitAndLossTables(pl: Awaited<ReturnType<typeof profitAndLoss>>): Table[] {
  return [
    {
      title: "Statement of profit and loss",
      columns: [{ label: "" }, M("Amount")],
      rows: [...sectionRows(pl.income, "Total income"), ...sectionRows(pl.expenses, "Total expenses"), { cells: [pl.profit >= 0 ? "Profit for the period" : "Loss for the period", pl.profit], strong: true }],
    },
  ];
}

export function balanceSheetTables(bs: Awaited<ReturnType<typeof balanceSheet>>): Table[] {
  const side = (title: string, sections: StatementSection[], total: number): Table => ({
    title,
    columns: [{ label: "" }, M("Amount")],
    rows: [...sections.flatMap((s) => [{ cells: [s.title, null] as Cell[], strong: true }, ...sectionRows({ ...s, title: s.title }, `Total ${s.title.toLowerCase()}`).map((r) => (r.strong ? r : { ...r, indent: (r.indent ?? 0) + 1 }))]), { cells: [`Total ${title.toLowerCase()}`, total], strong: true }],
  });
  return [side("Equity and liabilities", bs.equityAndLiabilities, bs.totalEquityAndLiabilities), side("Assets", bs.assets, bs.totalAssets)];
}

export function gstTables(g1: Awaited<ReturnType<typeof gstr1>>, g3: Awaited<ReturnType<typeof gstr3b>>): Table[] {
  const taxes = [M("Taxable value"), M("IGST"), M("CGST"), M("SGST")];
  return [
    {
      title: "GSTR-3B",
      columns: [{ label: "" }, ...taxes],
      rows: [
        { cells: ["3.1(a) Outward taxable supplies", g3.outward.taxable, g3.outward.igst, g3.outward.cgst, g3.outward.sgst] },
        { cells: ["4(A)(5) Input tax credit, all other", null, g3.itc.igst, g3.itc.cgst, g3.itc.sgst] },
        { cells: ["Output tax less input tax credit", null, g3.net.igst, g3.net.cgst, g3.net.sgst], strong: true },
      ],
    },
    {
      title: "GSTR-1 · B2B invoices",
      columns: [{ label: "GSTIN" }, { label: "Customer" }, { label: "Number" }, { label: "Date" }, M("Invoice value"), { label: "Place of supply" }, { label: "Rate", kind: "rate" }, ...taxes],
      rows: g1.b2b.map((r) => ({ cells: [r.gstin, r.party, r.number, r.date, r.value, place(r.placeOfSupply), r.rate, r.taxable, r.igst, r.cgst, r.sgst] })),
    },
    {
      title: "GSTR-1 · B2C",
      columns: [{ label: "Place of supply" }, { label: "Rate", kind: "rate" }, ...taxes],
      rows: g1.b2c.map((r) => ({ cells: [place(r.placeOfSupply), r.rate, r.taxable, r.igst, r.cgst, r.sgst] })),
    },
    {
      title: "GSTR-1 · Credit notes to registered customers",
      columns: [{ label: "GSTIN" }, { label: "Customer" }, { label: "Number" }, { label: "Date" }, { label: "Against" }, M("Note value"), { label: "Rate", kind: "rate" }, ...taxes],
      rows: g1.notes.map((r) => ({ cells: [r.gstin, r.party, r.number, r.date, r.against, r.value, r.rate, r.taxable, r.igst, r.cgst, r.sgst] })),
    },
    {
      title: "GSTR-1 · HSN summary",
      columns: [{ label: "HSN/SAC" }, { label: "Rate", kind: "rate" }, { label: "Quantity", kind: "number" }, ...taxes],
      rows: g1.hsn.map((r) => ({ cells: [r.hsn, r.rate, r.quantity, r.taxable, r.igst, r.cgst, r.sgst] })),
    },
  ];
}

export function tdsTables(t: Awaited<ReturnType<typeof tdsSummary>>): Table[] {
  return [
    {
      title: "TDS deducted",
      columns: [{ label: "Section" }, { label: "Supplier" }, { label: "PAN" }, M("Taxable value"), M("TDS")],
      rows: [
        ...t.rows.map((r) => ({ cells: [tdsSection(r.section)?.label ?? r.section, r.party, r.pan, r.taxable, r.tds] as Cell[] })),
        { cells: ["Total", "", "", t.rows.reduce((n, r) => n + r.taxable, 0), t.rows.reduce((n, r) => n + r.tds, 0)], strong: true },
      ],
    },
  ];
}

// A table as CSV: money in rupees with two decimals, rates as per cent, nothing formatted for a locale.
export function toCsv(tables: Table[]) {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const cell = (c: Cell, col: Column) => (c === null ? "" : col.kind === "money" ? (Number(c) / 100).toFixed(2) : col.kind === "rate" ? String(Number(c) / 100) : String(c));
  return tables
    .map((t) => [t.title, t.columns.map((c) => esc(c.label)).join(","), ...t.rows.map((r) => r.cells.map((c, i) => esc(`${"  ".repeat(i === 0 ? (r.indent ?? 0) : 0)}${cell(c, t.columns[i]!)}`)).join(","))].join("\n"))
    .join("\n\n");
}
