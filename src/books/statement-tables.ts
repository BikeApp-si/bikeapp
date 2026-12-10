// Each statement as plain tables (Bike 1's server/kernel/books/statement-tables.ts and server/books/statements.ts,
// 0.7 A5): the page and the CSV both draw these, so they always agree. A money cell is in minor units; a rate cell in
// hundredths of a per cent; a date cell is YYYY-MM-DD. The words for the tax, its parts, its numbers and its sections
// come from the company's country pack.
import { KernelError } from "../kernel/company.ts";
import { mustRead, type Tx, type Who } from "./access.ts";
import { isDay } from "./dates.ts";
import { decimalsOf } from "./money.ts";
import type { Pack } from "./packs/format.ts";
import { trialBalance } from "./reads.ts";
import { booksSetup, regionName } from "./setup.ts";
import { balanceSheet, profitAndLoss, salesDetail, taxParts, taxReturn, withholdingSummary, type Span, type StatementSection } from "./statements.ts";
import type { SetOffResult } from "./setoff.ts";
import { withholdingSection } from "./tax.ts";

export type Cell = string | number | null;
export type Column = { label: string; kind?: "money" | "rate" | "number" | "date" };
export type Row = { cells: Cell[]; strong?: boolean; indent?: number };
export type Table = { title: string; columns: Column[]; rows: Row[] };

export const STATEMENTS = ["trial-balance", "profit-and-loss", "balance-sheet", "tax", "withholding"] as const;
export type Statement = (typeof STATEMENTS)[number];
// The statements read on one day (the span's last) rather than over a span.
export const ON_A_DAY: Statement[] = ["trial-balance", "balance-sheet"];

// The statements a company's pack has, with their names: India's "GST returns" and "TDS".
export function statementNames(pack: Pack): { id: Statement; label: string }[] {
  return [
    { id: "trial-balance" as const, label: "Trial balance" },
    { id: "profit-and-loss" as const, label: "Profit and loss" },
    { id: "balance-sheet" as const, label: "Balance sheet" },
    ...(pack.tax.pattern === "none" ? [] : [{ id: "tax" as const, label: `${pack.tax.name} returns` }]),
    ...(pack.withholding ? [{ id: "withholding" as const, label: pack.withholding.name }] : []),
  ];
}

const M = (label: string): Column => ({ label, kind: "money" });
const RATE: Column = { label: "Rate", kind: "rate" };
const DATE: Column = { label: "Date", kind: "date" };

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
    rows: [
      ...sections.flatMap((s) => [{ cells: [s.title, null] as Cell[], strong: true }, ...sectionRows(s, `Total ${s.title.toLowerCase()}`).map((r) => (r.strong ? r : { ...r, indent: (r.indent ?? 0) + 1 }))]),
      { cells: [`Total ${title.toLowerCase()}`, total], strong: true },
    ],
  });
  return [side("Equity and liabilities", bs.equityAndLiabilities, bs.totalEquityAndLiabilities), side("Assets", bs.assets, bs.totalAssets)];
}

// The tax return's figures, then the sales detail. India's tables are titled as GSTR-1's.
export function taxTables(pack: Pack, ret: Awaited<ReturnType<typeof taxReturn>>, sales: Awaited<ReturnType<typeof salesDetail>>): Table[] {
  const parts = taxParts(pack);
  const taxes = [M("Taxable value"), ...parts.map((p) => M(p.name))];
  const figures = (r: Record<string, unknown>, taxable = true): Cell[] => [taxable ? Number(r.taxable ?? 0) : null, ...parts.map((p) => Number(r[p.tag] ?? 0))];
  // A row's words from the pack's first box on that side, without the part ("3.1(a) Outward taxable supplies").
  const boxWords = (side: "sale" | "purchase", or: string) => ret.boxes.find((b) => b.side === side)?.label.split(":")[0]!.trim() ?? or;
  const place = (code: string) => (code ? (regionName(pack, code) ? `${code} ${regionName(pack, code)}` : code) : "");
  const regions = pack.regions.length > 0;
  const placeCol: Column[] = regions ? [{ label: "Place of supply" }] : [];
  const placeCell = (code: string): Cell[] => (regions ? [place(code)] : []);
  const party = pack.numbers.party?.name ?? "Tax number";
  const pre = pack.id === "india" ? "GSTR-1 · " : "";
  // Each tax less its own credit (as the ledger has it, before set-off); then, as GSTR-3B's table 6.1, each credit
  // and the taxes it paid ("IGST credit used": ₹10,000 of IGST and ₹4,896 of CGST), and what is left to pay in cash.
  const setOffRows = (net: Record<string, number>, paid: SetOffResult): Row[] => [
    { cells: ["Output tax less input tax credit, before set-off", ...figures(net, false)] },
    // In the order the credit is used: IGST's first.
    ...Object.entries(paid.used)
      .filter(([, to]) => Object.keys(to).length)
      .map(([from, to]) => ({ cells: [`${parts.find((p) => p.tag === from)?.name ?? from} credit used`, ...figures(to, false)] })),
    { cells: ["Tax payable after set-off", ...figures(paid.cash, false)], strong: true },
    ...(Object.values(paid.carried).some((n) => n) ? [{ cells: ["Input tax credit carried forward", ...figures(paid.carried, false)] }] : []),
  ];
  const tables: Table[] = [
    {
      title: ret.name,
      columns: [{ label: "" }, ...taxes],
      rows: [
        { cells: [boxWords("sale", `${pack.tax.name} on sales`), ...figures(ret.outward)] },
        { cells: [boxWords("purchase", `${pack.tax.name} on purchases`), ...figures(ret.itc, false)] },
        ...(ret.paid ? setOffRows(ret.net, ret.paid) : [{ cells: [pack.tax.pattern === "credit" ? "Output tax less input tax credit" : "Tax to pay", ...figures(ret.net, false)], strong: true }]),
      ],
    },
    {
      title: `${pre}${pre ? "B2B invoices" : "Invoices to registered customers"}`,
      columns: [{ label: party }, { label: "Customer" }, { label: "Number" }, DATE, M("Invoice value"), ...placeCol, RATE, ...taxes],
      rows: sales.b2b.map((r) => ({ cells: [r.taxNumber, r.party, r.number, r.date, r.value, ...placeCell(r.place), r.rate, ...figures(r)] })),
    },
    {
      title: `${pre}${pre ? "B2C" : "Other sales, by place and rate"}`,
      columns: [...placeCol, RATE, ...taxes],
      rows: sales.b2c.map((r) => ({ cells: [...placeCell(r.place), r.rate, ...figures(r)] })),
    },
    {
      title: `${pre}Credit notes to registered customers`,
      columns: [{ label: party }, { label: "Customer" }, { label: "Number" }, DATE, { label: "Against" }, M("Note value"), RATE, ...taxes],
      rows: sales.notes.map((r) => ({ cells: [r.taxNumber, r.party, r.number, r.date, r.against, r.value, r.rate, ...figures(r)] })),
    },
  ];
  const code = pack.tax.itemCode;
  if (code)
    tables.push({
      title: `${pre}${code.name} summary`,
      columns: [{ label: code.name }, RATE, { label: "Quantity", kind: "number" }, ...taxes],
      rows: sales.items.map((r) => ({ cells: [r.itemCode, r.rate, r.quantity, ...figures(r)] })),
    });
  return tables;
}

export function withholdingTables(pack: Pack, t: Awaited<ReturnType<typeof withholdingSummary>>): Table[] {
  const name = pack.withholding?.name ?? "Withheld";
  return [
    {
      title: `${name} deducted`,
      columns: [{ label: "Section" }, { label: "Supplier" }, { label: pack.numbers.partyOwn?.name ?? "Own number" }, M("Taxable value"), M(name)],
      rows: [
        ...t.rows.map((r) => ({ cells: [withholdingSection(pack, r.section)?.label ?? r.section, r.party, r.ownNumber, r.taxable, r.withheld] as Cell[] })),
        { cells: ["Total", "", "", t.rows.reduce((n, r) => n + r.taxable, 0), t.rows.reduce((n, r) => n + r.withheld, 0)], strong: true },
      ],
    },
  ];
}

// A statement's tables for a span: the trial balance and balance sheet on its last day, the rest over it.
export async function statementTables(tx: Tx, w: Who, which: string, span: Span): Promise<Table[]> {
  await mustRead(tx, w);
  const pack = (await booksSetup(tx, w)).packed;
  if (!statementNames(pack).some((s) => s.id === which)) throw new KernelError("There's no such statement.");
  if (!isDay(span.to) || !isDay(span.from)) throw new KernelError("Pick a span.");
  switch (which as Statement) {
    case "trial-balance":
      return trialBalanceTables(await trialBalance(tx, w, { to: span.to }));
    case "profit-and-loss":
      return profitAndLossTables(await profitAndLoss(tx, w, span));
    case "balance-sheet":
      return balanceSheetTables(await balanceSheet(tx, w, span.to));
    case "tax":
      return taxTables(pack, await taxReturn(tx, w, span), await salesDetail(tx, w, span));
    case "withholding":
      return withholdingTables(pack, await withholdingSummary(tx, w, span));
  }
}

// Tables as CSV: money with its decimals (rupees and paise), rates as per cent, dates as YYYY-MM-DD, nothing
// formatted for a locale.
export function toCsv(tables: Table[], currency: string) {
  const d = decimalsOf(currency);
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const cell = (c: Cell, col: Column) => (c === null ? "" : col.kind === "money" ? (Number(c) / 10 ** d).toFixed(d) : col.kind === "rate" ? String(Number(c) / 100) : String(c));
  return tables
    .map((t) => [t.title, t.columns.map((c) => esc(c.label)).join(","), ...t.rows.map((r) => r.cells.map((c, i) => esc(`${"  ".repeat(i === 0 ? (r.indent ?? 0) : 0)}${cell(c, t.columns[i]!)}`)).join(","))].join("\n"))
    .join("\n\n");
}
