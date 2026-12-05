"use client";

import Link from "next/link";
import { useFormats } from "@/components/formats";
import { CHECK, Grid, Head, ROW, TOOLBAR, UNDER_TOOLBAR } from "@/components/table/table";
import { OUTLINED } from "@/components/buttons";
import { formatMoney, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Statement, Table } from "@/server/kernel/books/statement-tables";
import { SpanPicker } from "./span";

const TABS: { id: Statement; label: string }[] = [
  { id: "trial-balance", label: "Trial balance" },
  { id: "profit-and-loss", label: "Profit and loss" },
  { id: "balance-sheet", label: "Balance sheet" },
  { id: "gst", label: "GST returns" },
  { id: "tds", label: "TDS" },
];

// Statements (A5): the trial balance, profit and loss, balance sheet, GST returns' figures and TDS, each as the same
// tables the CSV and PDF hold, for a span (or on a day), with both downloads.
export function StatementView({ which, tables, from, to, onADay }: { which: Statement; tables: Table[]; from: string; to: string; onADay: boolean }) {
  const fmt = useFormats();
  const q = `from=${from}&to=${to}`;
  const cell = (c: string | number | null, kind?: string) => (c === null ? "" : kind === "money" ? formatMoney(Number(c), fmt) : kind === "rate" ? `${Number(c) / 100}%` : kind === "number" ? formatNumber(Number(c), fmt) : String(c));
  return (
    <div className="flex-1 overflow-auto">
      <div className={cn(TOOLBAR, "gap-2")}>
        <nav aria-label="Statements" className="flex items-center gap-0.5 pl-[27px]">
          {TABS.map((t) => (
            <Link key={t.id} href={`/accounts/statements/${t.id}?${q}`} aria-current={t.id === which ? "page" : undefined} className={cn("rounded-[6px] px-2 py-1 text-[14.5px] hover:bg-active-nav", t.id === which ? "font-medium text-ink" : "text-muted hover:text-ink")}>
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <SpanPicker from={onADay ? undefined : from} to={to} />
          <a href={`/accounts/statements/${which}/csv?${q}`} className={cn(OUTLINED, "h-7 px-2.5")}>
            CSV
          </a>
          <a href={`/accounts/statements/${which}/pdf?${q}`} className={cn(OUTLINED, "h-7 px-2.5")}>
            PDF
          </a>
        </div>
      </div>
      <div style={UNDER_TOOLBAR} className="flex flex-col gap-6 pb-8">
        {tables.map((t) => (
          <div key={t.title}>
            {tables.length > 1 ? <h2 className="m-0 px-10 pt-4 pb-2 text-[15px] font-semibold">{t.title}</h2> : null}
            <Grid label={t.title}>
              <thead>
                <tr>
                  <th className={CHECK} />
                  {t.columns.map((c, i) => (
                    <Head key={i} right={!!c.kind}>
                      {c.label}
                    </Head>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.length ? (
                  t.rows.map((r, i) => (
                    <tr key={i} className={cn(ROW, r.strong && "font-semibold")}>
                      <td className={CHECK} />
                      {r.cells.map((c, j) => (
                        <td key={j} className={cn(t.columns[j]!.kind && "text-right tabular-nums", j === 0 && r.indent && "text-nav")} style={j === 0 && r.indent ? { paddingLeft: r.indent * 20 } : undefined}>
                          {cell(c, t.columns[j]!.kind)}
                        </td>
                      ))}
                    </tr>
                  ))
                ) : (
                  <tr className={ROW}>
                    <td className={CHECK} />
                    <td colSpan={t.columns.length} className="text-muted">
                      Nothing in this span.
                    </td>
                  </tr>
                )}
              </tbody>
            </Grid>
          </div>
        ))}
      </div>
    </div>
  );
}
