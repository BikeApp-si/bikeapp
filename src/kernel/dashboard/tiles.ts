import { formatNumber, type Formats } from "../../lib/format.ts";
import type { Call } from "../call.ts";
import { KernelError } from "../company.ts";
import { runQuery } from "../report/run.ts";
import type { ColumnFormat, ReportResult } from "../report/schema.ts";
import { allowedNumbers, formatCell, reportView, type ReportView } from "../report/view.ts";
import { LAST_MONTH, TABLE_ROWS, type DashboardSpec, type Tile } from "./spec.ts";

// Every number on a dashboard, worked out by the kernel for the person looking at it (G3): each tile's query runs with
// their own access (runQuery reads through listRows), so someone who sees only their own rows gets numbers over only
// those, and a tile over an app they can't see says so and shows nothing. No AI here: a dashboard shows every tile when
// the AI is down. The chart and table are the report's own (reportView, ReportChart).

export type TileView = { kind: Tile["kind"]; title: string; size: Tile["size"] } & (
  | { state: "shown"; kpi: Kpi | null; chart: ReportView["chart"] | null; table: ReportView["table"] | null; rowsRead: string }
  | { state: "summary" }
  | { state: "hidden"; why: string }
);
export type Kpi = { value: string; compare: { label: string; value: string; change: string | null } | null };

// What the summary prompt reads: each tile's numbers as the kernel worked them out, and the numbers it may use.
export type TileNumbers = { title: string; kind: Tile["kind"]; columns: string[]; rows: (string | number | null)[][]; number: { value: string; beside: string | null; besideValue: string | null; change: string | null } | null };

export const NOT_YOURS = "Nothing here you can see.";

const lower = (s: string) => s.trim().toLowerCase();
const monthBefore = (ym: string) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
};

// "up 20%", "down 5%", "the same"; none when there is nothing to set it against.
export function changeWords(now: number | null, before: number | null): string | null {
  if (now === null || before === null || before === 0) return null;
  const pct = Math.round(((now - before) / Math.abs(before)) * 100);
  return pct === 0 ? "the same" : pct > 0 ? `up ${pct}%` : `down ${-pct}%`;
}

const num = (v: unknown) => (typeof v === "number" ? v : null);

function kpiOf(t: Tile, r: ReportResult, today: string, fmt: Formats): { kpi: Kpi; raw: (number | null)[] } {
  const at = (name: string) => r.columns.findIndex((c) => lower(c.name) === lower(name));
  const v = at(t.value ?? "");
  const format: ColumnFormat = r.columns[v]?.format ?? "number";
  const cell = (x: string | number | null) => formatCell(x, format, new Set(), fmt);
  const byMonth = t.query!.groupBy.length === 1 && "month" in t.query!.groupBy[0]!;
  if (byMonth) {
    // This month's row, and last month's beside it. A month with no rows counts and adds up to 0.
    const empty = t.query!.measures.find((m) => lower(m.as) === lower(t.value ?? ""))?.fn;
    const zero = empty === "count" || empty === "sum" ? 0 : null;
    const row = (ym: string) => r.rows.find((x) => x[0] === ym);
    const month = today.slice(0, 7);
    const now = row(month)?.[v] ?? zero;
    const before = row(monthBefore(month))?.[v] ?? zero;
    const compare = t.compare === LAST_MONTH ? { label: LAST_MONTH, value: cell(before), change: changeWords(num(now), num(before)) } : null;
    return { kpi: { value: cell(now), compare }, raw: [num(now), num(before)] };
  }
  const first = r.rows[0] ?? [];
  const now = first[v] ?? null;
  const c = t.compare ? at(t.compare) : -1;
  const before = c >= 0 ? (first[c] ?? null) : null;
  const compare = c >= 0 ? { label: r.columns[c]!.name, value: formatCell(before, r.columns[c]!.format, new Set(), fmt), change: changeWords(num(now), num(before)) } : null;
  return { kpi: { value: cell(now), compare }, raw: [num(now), num(before)] };
}

// Each tile as this person sees it, with the numbers the summary may use. asOf: rows written by then.
export async function computeTiles(call: Call, spec: DashboardSpec, fmt: Formats, asOf: Date): Promise<{ tiles: TileView[]; numbers: TileNumbers[]; allowed: Set<number> }> {
  const sheets = call.setup.apps.flatMap((a) => a.file.sheets);
  const words = (sheet: string) => sheets.find((s) => s.name === sheet)?.row ?? { one: "row", many: "rows" };
  const tiles: TileView[] = [];
  const numbers: TileNumbers[] = [];
  const allowed = new Set<number>();
  for (const t of spec.tiles) {
    const base = { kind: t.kind, title: t.title, size: t.size };
    if (t.kind === "summary" || !t.query) {
      tiles.push({ ...base, state: "summary" });
      continue;
    }
    let result: ReportResult;
    try {
      result = await runQuery(call, t.query, { asOf });
    } catch (e) {
      if (!(e instanceof KernelError)) throw e;
      tiles.push({ ...base, state: "hidden", why: NOT_YOURS });
      continue;
    }
    allowedNumbers(result, [t.title]).forEach((n) => allowed.add(n));
    const view = reportView(
      { id: "", chatId: null, messageId: null, firstId: null, title: t.title, query: t.query, chart: t.kind === "bar" || t.kind === "line" ? t.kind : "none", series: t.series, how: [], missing: null, sentence: "", result, ranAt: asOf, ranAs: call.ctx.person },
      words,
      "UTC",
      undefined,
      fmt,
    );
    const src = result.sources[0];
    const w = src ? words(src.sheet) : { one: "row", many: "rows" };
    const rowsRead = src ? `${formatNumber(src.read, fmt)} ${src.read === 1 ? w.one : w.many}` : "";
    let kpi: Kpi | null = null;
    if (t.kind === "kpi") {
      const k = kpiOf(t, result, call.setup.today, fmt);
      kpi = k.kpi;
      k.raw.forEach((n) => n !== null && allowed.add(Math.round(n)));
      for (const pct of [kpi.compare?.change].flatMap((c) => c?.match(/\d+/g) ?? [])) allowed.add(Number(pct));
    }
    tiles.push({
      ...base,
      state: "shown",
      kpi,
      chart: t.kind === "bar" || t.kind === "line" ? view.chart : null,
      table: t.kind === "table" ? { ...view.table, rows: view.table.rows.slice(0, TABLE_ROWS) } : null,
      rowsRead,
    });
    const cells = Math.max(1, Math.floor(50 / Math.max(1, result.columns.length)));
    numbers.push({
      title: t.title,
      kind: t.kind,
      columns: t.kind === "kpi" ? [] : result.columns.map((c) => c.name),
      rows: t.kind === "kpi" ? [] : view.table.rows.slice(0, cells),
      number: kpi ? { value: kpi.value, beside: kpi.compare?.label ?? null, besideValue: kpi.compare?.value ?? null, change: kpi.compare?.change ?? null } : null,
    });
  }
  return { tiles, numbers, allowed };
}
