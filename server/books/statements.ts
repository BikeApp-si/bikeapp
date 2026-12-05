import { formatDate, formatMoney, type Formats } from "@/lib/format";
import { workspaces } from "@/db/schema";
import { KernelError, workspaceFormats, type KernelCtx } from "@/server/kernel/context";
import type { Tx } from "@/server/kernel/tx";
import { isDay } from "@/server/kernel/books/dates";
import { trialBalance } from "@/server/kernel/books/reads";
import { balanceSheet, gstr1, gstr3b, profitAndLoss, tdsSummary } from "@/server/kernel/books/statements";
import { balanceSheetTables, gstTables, profitAndLossTables, STATEMENTS, tdsTables, trialBalanceTables, type Statement, type Table } from "@/server/kernel/books/statement-tables";

// A statement's tables for a span (0.7, A5): the trial balance and balance sheet on its last day, the rest over it.
export const NAMES: Record<Statement, string> = { "trial-balance": "Trial balance", "profit-and-loss": "Profit and loss", "balance-sheet": "Balance sheet", gst: "GST returns", tds: "TDS" };
export const ON_A_DAY: Statement[] = ["trial-balance", "balance-sheet"];

export async function statementTables(tx: Tx, ctx: KernelCtx, which: string, span: { from: string; to: string }): Promise<Table[]> {
  if (!STATEMENTS.includes(which as Statement)) throw new KernelError("There's no such statement.");
  if (!isDay(span.to) || !isDay(span.from)) throw new KernelError("Pick a span.");
  switch (which as Statement) {
    case "trial-balance":
      return trialBalanceTables(await trialBalance(tx, ctx, { to: span.to }));
    case "profit-and-loss":
      return profitAndLossTables(await profitAndLoss(tx, ctx, span));
    case "balance-sheet":
      return balanceSheetTables(await balanceSheet(tx, ctx, span.to));
    case "gst":
      return gstTables(await gstr1(tx, ctx, span), await gstr3b(tx, ctx, span));
    case "tds":
      return tdsTables(await tdsSummary(tx, ctx, span));
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The statement printed: the company, the statement and its span, then each table.
export async function statementHtml(tx: Tx, which: Statement, span: { from: string; to: string }, tables: Table[]) {
  const fmt: Formats = await workspaceFormats(tx);
  const [ws] = await tx.select({ name: workspaces.name }).from(workspaces);
  const when = ON_A_DAY.includes(which) ? `On ${formatDate(span.to, fmt)}` : `${formatDate(span.from, fmt)} to ${formatDate(span.to, fmt)}`;
  const cell = (c: string | number | null, kind?: string) => (c === null ? "" : kind === "money" ? esc(formatMoney(Number(c), fmt)) : kind === "rate" ? `${Number(c) / 100}%` : esc(String(c)));
  const body = tables
    .map(
      (t) =>
        `<h2>${esc(t.title)}</h2><table><thead><tr>${t.columns.map((c) => `<th${c.kind ? ' class="n"' : ""}>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${t.rows
          .map((r) => `<tr${r.strong ? ' class="s"' : ""}>${r.cells.map((c, i) => `<td${t.columns[i]!.kind ? ' class="n"' : ""}${i === 0 && r.indent ? ` style="padding-left:${r.indent * 14}px"` : ""}>${cell(c, t.columns[i]!.kind)}</td>`).join("")}</tr>`)
          .join("")}</tbody></table>`,
    )
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4;margin:16mm 14mm}body{font-family:Geist,-apple-system,system-ui,sans-serif;color:#0F172B;font-size:10pt;margin:0}
h1{font-size:16pt;margin:0}.muted{color:#62748E}h2{font-size:11pt;margin:18px 0 4px}
table{width:100%;border-collapse:collapse}th{text-align:left;font-weight:600;border-bottom:1px solid #90A1B9;padding:4px 6px 4px 0;font-size:9pt}
td{border-bottom:1px solid #E3E6EA;padding:4px 6px 4px 0}.n{text-align:right}tr.s td{font-weight:600}
</style></head><body><div class="muted">${esc(ws?.name ?? "")}</div><h1>${esc(NAMES[which])}</h1><div class="muted">${esc(when)}</div>${body}</body></html>`;
}
