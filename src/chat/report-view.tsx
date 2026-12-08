// A report as chat shows it (11c–11i, 12c–12d, m33-a–c), from Bike 1's components/chat/report-*.tsx, drawn on the
// server: the chart (SVG), the table, the report card whose Open brings up the side panel, and CSV and PDF. The panel
// says where the numbers come from and how they were worked out, says when rows have changed since (with Run again),
// and keeps Save and how often it's emailed. Every number here is the kernel's (kernel/report/view.ts).
import type { Child } from "hono/jsx";
import type postgres from "postgres";
import { companyAt } from "../kernel/directory.ts";
import { loadSetup } from "../kernel/setup.ts";
import type { SavedState } from "../kernel/report/saved.ts";
import { reportsIn, type StoredReport, type Who } from "../kernel/report/store.ts";
import { reportView, type ReportView } from "../kernel/report/view.ts";
import { companyFormats } from "../kernel/settings.ts";
import { currencySign, dayIn, formatMoney, formatNumber, type Formats } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { Icon } from "../web/icons.tsx";
import { cn } from "../web/kit.tsx";

// ── Reading ──

type Db = postgres.TransactionSql;

// Each run's view (the words for its rows, "128 purchases", from the apps as they are now) and whether it has changed.
export async function viewsOf(tx: Db, w: Who, runs: StoredReport[], timeZone: string, formats: Formats): Promise<{ reports: Record<string, ReportView>; changed: Record<string, boolean> }> {
  const setup = await loadSetup(tx, w.company, dayIn(w.now ?? new Date(), timeZone));
  const sheets = setup.apps.flatMap((a) => a.file.sheets.map((s) => ({ app: a, sheet: s })));
  const words = (sheet: string) => sheets.find((x) => x.sheet.name === sheet)?.sheet.row ?? { one: "row", many: "rows" };
  const reports: Record<string, ReportView> = {};
  const changed: Record<string, boolean> = {};
  for (const r of runs) {
    reports[r.id] = reportView(r, words, timeZone, r.firstId ? (runs.find((x) => x.id === r.firstId) ?? undefined) : undefined, formats);
    // 12c: whether anything in the sheets it read was added, changed or deleted after it ran.
    const read = r.result.sources.flatMap((s) => {
      const hit = sheets.find((x) => x.app.file.name === s.capability && x.sheet.name === s.sheet);
      return hit ? [[hit.app.id, hit.sheet.id] as const] : [];
    });
    const [newer] = read.length
      ? await tx.unsafe(
          `select 1 from ${q(schemaFor(w.company))}.changes c join ${q(schemaFor(w.company))}.change_sets s on s.id = c.change_set
           where s.at > $1 and (c.app, c.sheet) in (select * from unnest($2::text[], $3::text[])) limit 1`,
          [r.ranAt.toISOString(), read.map((x) => x[0]), read.map((x) => x[1])],
        )
      : [];
    changed[r.id] = !!newer;
  }
  return { reports, changed };
}

// A report chat's runs as its replies and panel draw them; the chat dispatcher's view (src/chat/view.ts) calls this
// for a chat of kind "report". Only the chat's author reads them.
export async function reportsForChat(sql: postgres.Sql, w: Who, chatId: string) {
  const co = await companyAt(sql, w.company);
  const timeZone = co?.timeZone ?? "UTC";
  const formats = await companyFormats(sql, w.company);
  return sql.begin(async (tx) => viewsOf(tx, w, await reportsIn(tx, w, chatId), timeZone, formats));
}

// ── The chart (11c, 11e) ──

const MEASURE = "#1E90FF";
const COMPARISON = "#BBDDFF";
const INK = "#62748E";
const GRID = "#E3E6EA";
const H = 250;
const PAD = { left: 52, right: 8, top: 10, bottom: 30 };
// About how wide a character of a 12.5px label is, to tell when labels would run into each other.
const CHAR = 6.6;
const DRAWN = 5.8;
const TILT = 35;
const LONGEST = 24;

// Whole steps for counts: 0, 2, 4, 6 jobs, never 1.333.
export function wholeSteps(max: number): number {
  const raw = Math.max(1, max / 3);
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((m) => m * p).find((x) => x >= raw)!;
  return step * 3;
}

function nice(max: number): number {
  if (max <= 0) return 1;
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  for (const m of [1, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * step >= max) return m * step;
  return 10 * step;
}

// The axis in the company's currency: "$12k"; in Indian grouping, lakhs and crores: "₹1.3L", "₹2.5Cr".
const one = (n: number) => String(Math.round(n * 10) / 10);
export function axisMoney(v: number, f: Formats): string {
  const a = Math.abs(v);
  if (f.grouping === "indian") {
    if (a >= 10_000_000) return `${currencySign(f)}${one(v / 10_000_000)}Cr`;
    if (a >= 100_000) return `${currencySign(f)}${one(v / 100_000)}L`;
  }
  return `${currencySign(f)}${a >= 1000 ? `${Math.round(v / 1000)}k` : Math.round(v)}`;
}
const label = (v: number, format: string, f: Formats) => (format === "money" ? axisMoney(v, f) : format === "percent" ? `${Math.round(v)}%` : formatNumber(v, f));
const full = (v: number, format: string, f: Formats) => (format === "money" ? formatMoney(Math.round(v) * 100, f) : label(v, format, f));

function bar(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function ReportChart({ chart, compact }: { chart: ReportView["chart"]; compact?: boolean }) {
  if (chart.kind === "none" || !chart.series.length || !chart.labels.length) return null;
  const W = compact ? 560 : 800;
  const bars = chart.series.filter((s) => s.role !== "target");
  const targets = chart.series.filter((s) => s.role === "target");
  const format = chart.series[0]!.format;
  const values = chart.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const whole = format === "number" && values.every((v) => Number.isInteger(v));
  const top = Math.max(0, ...values);
  const max = whole ? wholeSteps(top) : nice(top);
  const ticks = [0, 1, 2, 3].map((i) => (max * i) / 3);
  const tilted = chart.labels.some((l) => l.length * CHAR > (W - PAD.left - PAD.right) / chart.labels.length - 8);
  const shown = (l: string) => (tilted && l.length > LONGEST ? `${l.slice(0, LONGEST - 1).trimEnd()}…` : l);
  const rad = (TILT * Math.PI) / 180;
  const across = (l: string) => shown(l).length * DRAWN * Math.cos(rad);
  const left = tilted ? Math.max(PAD.left, Math.ceil(across(chart.labels[0]!) - (W - PAD.left - PAD.right) / chart.labels.length / 2) + 20) : PAD.left;
  const plotW = W - left - PAD.right;
  const slot = plotW / chart.labels.length;
  const below = tilted ? Math.ceil(Math.max(...chart.labels.map((l) => shown(l).length)) * DRAWN * Math.sin(rad)) + 20 : PAD.bottom;
  const plotH = H - PAD.top - PAD.bottom;
  const height = PAD.top + plotH + below;
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const barW = Math.min(34, (slot * 0.6) / Math.max(1, bars.length));
  const colour = (role: string) => (role === "comparison" ? COMPARISON : MEASURE);
  const points = (vs: (number | null)[]) => vs.map((v, i) => (v === null ? null : ([left + slot * i + slot / 2, y(v)] as const))).filter((p): p is readonly [number, number] => p !== null);

  return (
    <figure class="m-0 flex flex-col gap-1.5" aria-label={`Chart: ${chart.series.map((s) => s.name).join(" and ")} by ${chart.labels.length} groups`}>
      {chart.series.length > 1 ? (
        <div class="flex items-center gap-4 pl-[50px] text-[13.5px] text-muted">
          {chart.series.map((s) => (
            <span class="inline-flex items-center gap-1.5">
              {s.role === "target" ? <span class="inline-block w-3.5 border-t-2 border-dashed border-ink" /> : <span class="inline-block size-2.5 rounded-[2px]" style={`background:${colour(s.role)}`} />}
              {s.name}
            </span>
          ))}
        </div>
      ) : null}
      <svg viewBox={`0 0 ${W} ${height}`} class={compact ? "w-full" : "w-full max-w-[800px]"} role="img">
        {ticks.map((t) => (
          <g>
            <line x1={left} x2={W - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} stroke-width={1} />
            <text x={left - 10} y={y(t) + 4} text-anchor="end" font-size={12} fill={INK}>
              {label(t, format, chart.formats)}
            </text>
          </g>
        ))}
        {chart.labels.map((name, i) => {
          const centre = left + slot * i + slot / 2;
          const groupW = bars.length * barW + (bars.length - 1) * 4;
          return (
            <g>
              {chart.kind === "bar"
                ? bars.map((s, j) => {
                    const v = s.values[i];
                    if (v === null || v === undefined) return null;
                    const x = centre - groupW / 2 + j * (barW + 4);
                    return (
                      <path d={bar(x, y(v), barW, Math.max(0, y(0) - y(v)))} fill={colour(s.role)}>
                        <title>{`${name} · ${s.name}: ${full(v, s.format, chart.formats)}`}</title>
                      </path>
                    );
                  })
                : null}
              {tilted ? (
                <text x={centre} y={PAD.top + plotH + 14} text-anchor="end" font-size={12.5} fill="#314158" transform={`rotate(-${TILT} ${centre} ${PAD.top + plotH + 14})`}>
                  <title>{name}</title>
                  {shown(name)}
                </text>
              ) : (
                <text x={centre} y={PAD.top + plotH + 20} text-anchor="middle" font-size={12.5} fill="#314158">
                  {name}
                </text>
              )}
            </g>
          );
        })}
        {chart.kind === "line"
          ? bars.map((s) => {
              const pts = points(s.values);
              return (
                <g>
                  <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={colour(s.role)} stroke-width={2} />
                  {pts.map(([px, py], i) => (
                    <circle cx={px} cy={py} r={4} fill={colour(s.role)} stroke="#fff" stroke-width={2}>
                      <title>{`${chart.labels[i]} · ${s.name}: ${full(s.values[i] ?? 0, s.format, chart.formats)}`}</title>
                    </circle>
                  ))}
                </g>
              );
            })
          : null}
        {targets.map((s) => {
          const pts = points(s.values);
          const flat = pts.every((p) => p[1] === pts[0]?.[1]);
          return flat && pts.length ? (
            <line x1={left} x2={W - PAD.right} y1={pts[0]![1]} y2={pts[0]![1]} stroke="#0F172B" stroke-width={1.5} stroke-dasharray="4 4">
              <title>{`${s.name}: ${full(s.values[0] ?? 0, s.format, chart.formats)}`}</title>
            </line>
          ) : (
            <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="#0F172B" stroke-width={1.5} stroke-dasharray="4 4" />
          );
        })}
      </svg>
    </figure>
  );
}

// ── The reply (11c) ──

// **bold** as the sentence writes it.
export function Rich({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/).map((p) => (p.startsWith("**") && p.endsWith("**") ? <b class="font-semibold">{p.slice(2, -2)}</b> : p))}</>;
}

const TH = "border-b border-line px-2.5 py-2 text-[14.5px] font-medium text-muted";
const TD = "border-b border-line px-2.5 py-2 text-[15px]";

export function ReportTable({ table }: { table: ReportView["table"] }) {
  return (
    <table class="my-0.5 w-full border-collapse">
      <thead>
        <tr>
          {table.columns.map((h, i) => (
            <th class={cn(TH, table.numeric[i] ? "text-right" : "text-left")}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((r) => (
          <tr>
            {r.map((c, i) => (
              <td class={cn(TD, table.numeric[i] && "text-right tabular-nums")}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const LINK = "inline-flex h-9 items-center gap-1.5 rounded-[6px] border border-line bg-white px-3.5 text-[15px] font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,.05)] hover:bg-page";

export function Downloads({ id, small }: { id: string; small?: boolean }) {
  return (
    <div class="flex gap-2">
      <a href={`/reports/${id}/csv`} class={cn(LINK, small && "h-8")} download>
        <Icon name="download" size={15} strokeWidth={2} />
        CSV
      </a>
      <a href={`/reports/${id}/pdf`} class={cn(LINK, small && "h-8")} download>
        <Icon name="download" size={15} strokeWidth={2} />
        PDF
      </a>
    </div>
  );
}

// The id of the place on a chat's page the panel opens in; the chat's page holds one: <ReportPanelSlot />.
export const PANEL_SLOT = "report-panel";

// Where Open puts the panel. open: a report to open as the page loads (?report=, from Reports and the email).
export function ReportPanelSlot({ open }: { open?: string | null }) {
  return <div id={PANEL_SLOT} class="contents" {...(open ? { "hx-get": `/reports/${encodeURIComponent(open)}/panel`, "hx-trigger": "load" } : {})} />;
}

// A report reply: the sentence is the message's own text, drawn by the chat; this is what follows it. brief: the card
// and downloads only (a scheduled send's reply, m33-c).
export function ReportReply({ report, brief }: { report: ReportView; brief?: boolean }) {
  const icon = report.chart.kind === "none" && !report.firstId ? "table-2" : "chart-column";
  return (
    <div class="flex flex-col gap-3">
      {brief ? null : <ReportChart chart={report.chart} />}
      {brief ? null : <ReportTable table={report.table} />}
      <div class="flex w-[570px] max-w-full items-center gap-3.5 rounded-[10px] border border-line bg-white px-3.5 py-3">
        <span class="inline-flex size-10 shrink-0 items-center justify-center rounded-[8px] border border-line bg-white text-ink">
          <Icon name={icon} size={18} />
        </span>
        <span class="flex min-w-0 flex-1 flex-col leading-[1.35]">
          <span class="text-base font-semibold">{report.title}</span>
          <span class="truncate text-[14.5px] text-muted">{report.card}</span>
        </span>
        <button type="button" class="inline-flex h-9 cursor-pointer items-center rounded-[6px] border border-line bg-white px-3 text-[15px] text-ink hover:bg-page" hx-get={`/reports/${report.id}/panel`} hx-target={`#${PANEL_SLOT}`} hx-swap="innerHTML">
          Open
        </button>
      </div>
      <Downloads id={report.id} />
    </div>
  );
}

// ── The panel (11d, 12c, m33-a, m33-b) ──

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const nth = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const SELECT = "h-8 cursor-pointer rounded-[6px] border border-line bg-white pr-2 pl-3 text-[15px] font-medium text-ink";

function Select({ label, name, value, options, attrs }: { label: string; name: string; value: string; options: { id: string; label: string }[]; attrs: Record<string, unknown> }) {
  return (
    <select aria-label={label} name={name} class={SELECT} {...attrs}>
      {options.map((o) => (
        <option value={o.id} selected={o.id === value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

// Email it to me: how often, and on which day; once saved.
function ScheduleRow({ id, saved, problem }: { id: string; saved: SavedState; problem?: string | null }) {
  if (!saved.saved) return null;
  const every = saved.every;
  const post = { "hx-post": `/reports/${id}/schedule`, "hx-include": "closest form", "hx-target": `#${PANEL_SLOT}`, "hx-swap": "innerHTML", "hx-trigger": "change" };
  return (
    <form class="m-0 flex flex-col gap-1 border-t border-line px-6 py-3" onsubmit="return false">
      <div class="flex items-center gap-2.5 text-[15px]">
        <Icon name="mail" size={16} color="#62748E" />
        <span class="whitespace-nowrap">Email it to me</span>
        <Select
          label="How often"
          name="unit"
          value={every?.unit ?? "off"}
          options={[
            { id: "off", label: "Off" },
            { id: "day", label: "Every day" },
            { id: "week", label: "Every week" },
            { id: "month", label: "Every month" },
          ]}
          attrs={post}
        />
        {every?.unit === "week" ? (
          <>
            <span>on</span>
            <Select label="Day of the week" name="weekday" value={String(every.weekday)} options={WEEKDAYS.map((d, i) => ({ id: String(i + 1), label: d }))} attrs={post} />
          </>
        ) : every?.unit === "month" ? (
          <>
            <span>on the</span>
            <Select label="Day of the month" name="day" value={String(every.day)} options={Array.from({ length: 31 }, (_, i) => ({ id: String(i + 1), label: nth(i + 1) }))} attrs={post} />
          </>
        ) : null}
      </div>
      {every ? <p class="m-0 text-[14.5px] text-muted">At 07:00 Bike runs it again with that day's numbers and emails you the PDF. Only you get it. Next: {saved.next}.</p> : null}
      {problem ? <p class="m-0 text-[14.5px] text-danger">{problem}</p> : null}
    </form>
  );
}

export function ReportPanel({ report, changed, saved, problem }: { report: ReportView; changed: boolean; saved: SavedState; problem?: string | null }): Child {
  const close = { "@click": `document.getElementById('${PANEL_SLOT}').innerHTML = ''` };
  return (
    <div class="absolute inset-0 z-20" x-data {...{ "@keydown.escape.window": `document.getElementById('${PANEL_SLOT}').innerHTML = ''` }}>
      <div class="absolute inset-0" {...close} />
      <aside role="dialog" aria-label={`Report: ${report.title}`} class="absolute inset-y-0 right-0 flex w-[600px] max-w-full flex-col border-l border-line bg-white">
        <div class="flex shrink-0 flex-col border-b border-line">
          <div class="flex h-12 shrink-0 items-center gap-2 border-b border-line pr-3 pl-6">
            <span class="flex-1 text-[15px] text-muted">Report · {report.ranAt}</span>
            <button
              type="button"
              aria-pressed={saved.saved ? "true" : "false"}
              class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-line bg-white px-3.5 text-[15px] font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,.05)] hover:bg-page"
              hx-post={`/reports/${report.id}/${saved.saved ? "unsave" : "save"}`}
              hx-target={`#${PANEL_SLOT}`}
              hx-swap="innerHTML"
            >
              <Icon name="bookmark" size={15} strokeWidth={2} {...(saved.saved ? { color: "#1E90FF" } : {})} />
              {saved.saved ? "Saved" : "Save"}
            </button>
            <Downloads id={report.id} small />
            <button type="button" aria-label="Close" class="inline-flex size-8 cursor-pointer items-center justify-center rounded-[6px] text-icon hover:bg-fill" {...close}>
              <Icon name="x" size={16} />
            </button>
          </div>
          <div class="flex items-center gap-3 px-6 py-3.5">
            <span class="inline-flex size-9 shrink-0 items-center justify-center rounded-[8px] border border-line bg-white text-ink">
              <Icon name="chart-column" size={17} />
            </span>
            <span class="flex flex-col leading-[1.3]">
              <span class="text-[17px] font-semibold">{report.title}</span>
              <span class="text-[14.5px] text-muted">
                {report.period ? `${report.period} · ` : ""}from {report.sources}
              </span>
            </span>
          </div>
          <ScheduleRow id={report.id} saved={saved} problem={problem ?? null} />
        </div>
        <div class="flex flex-1 flex-col gap-4 overflow-auto px-5 py-4">
          {changed ? (
            <div class="flex items-center gap-3 rounded-[10px] border border-line bg-page px-3.5 py-2.5">
              <span class="flex-1 text-[15.5px]">As of {report.ranAt}. Rows have changed since.</span>
              <button type="button" class="inline-flex h-9 cursor-pointer items-center gap-2 rounded-[6px] bg-primary px-3 text-[15px] font-medium text-white hover:bg-primary-hover" hx-post={`/reports/${report.id}/again`} hx-disabled-elt="this">
                <Icon name="refresh-cw" size={15} strokeWidth={2} />
                Run again
              </button>
            </div>
          ) : null}
          <ReportChart chart={report.chart} compact />
          <ReportTable table={report.table} />
          <div class="flex flex-col gap-0.5 text-[15.5px] leading-[1.55]">
            <span class="font-semibold">How it was worked out</span>
            {report.how.map((line) => (
              <span>{line}</span>
            ))}
          </div>
        </div>
      </aside>
    </div>
  );
}
