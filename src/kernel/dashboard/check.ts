import { checkQuery, outputNames, type Visible } from "../report/run.ts";
import { LAST_MONTH, TABLE_ROWS, type DashboardSpec, type Tile } from "./spec.ts";

// The kernel's check of a dashboard the AI proposed (G3), in plain words, sent back to it once like every prompt's
// problems: each tile's query against the apps the admin can see (the report checker, as it is), and each tile's own
// shape. The same check runs again when the dashboard is saved.

const lower = (s: string) => s.trim().toLowerCase();
const has = (names: string[], n: string) => names.some((x) => lower(x) === lower(n));
const byMonth = (t: Tile) => !!t.query && t.query.groupBy.length === 1 && "month" in t.query.groupBy[0]!;

function tileProblems(t: Tile, visible: Visible): string[] {
  if (t.kind === "summary") return t.query ? ["A summary has no query: it is written from the other tiles' numbers."] : [];
  if (!t.query) return ["Give it a query."];
  const out = checkQuery(t.query, visible);
  const names = outputNames(t.query);
  const q = t.query;
  if (t.kind === "kpi") {
    if (q.groupBy.length && !byMonth(t)) out.push("A number has no groups, or groups by one month column only.");
    if (!t.value || !has(names, t.value)) out.push(`Show one of its columns (${names.join(", ")}) as the number.`);
    if (t.compare && t.compare !== LAST_MONTH && !has(names, t.compare)) out.push(`Set it beside one of its columns (${names.join(", ")}) or “${LAST_MONTH}”, not “${t.compare}”.`);
    if (t.compare === LAST_MONTH && !byMonth(t)) out.push(`“${LAST_MONTH}” needs the query grouped by month.`);
    if (t.compare && t.value && lower(t.compare) === lower(t.value)) out.push("Set the number beside a different column.");
  }
  if (t.kind === "bar" || t.kind === "line") {
    if (!q.groupBy.length) out.push("A chart needs groups.");
    if (t.kind === "line" && !q.groupBy.some((g) => "month" in g)) out.push("A line shows time: group by month, or draw bars.");
    if (!t.series.some((s) => s.role === "measure")) out.push("Draw at least one column as the measure.");
    for (const s of t.series) if (!has(names, s.column)) out.push(`The chart draws “${s.column}”, which isn't one of its columns.`);
  }
  if (t.kind === "table" && (q.limit === null || q.limit > TABLE_ROWS)) out.push(`A small table shows at most ${TABLE_ROWS} rows: set its limit.`);
  return out;
}

export function checkSpec(spec: DashboardSpec, visible: Visible): string[] {
  const problems = spec.tiles.flatMap((t) => tileProblems(t, visible).map((p) => `“${t.title}”: ${p}`));
  if (spec.tiles.filter((t) => t.kind === "summary").length > 1) problems.push("Give a dashboard one summary at most.");
  return problems;
}
