import type { CapabilityFile, Rule, Sheet } from "../../appfile/file.ts";
import { isCol, isOp } from "../../appfile/expr.ts";
import { addToDate, evaluate } from "../../expr/evaluate.ts";
import { formatMoney } from "../../lib/format.ts";
import { sameJson } from "../../lib/same-json.ts";
import { q } from "../../tables/ddl.ts";
import { titleOf, type Call, type Data } from "../call.ts";
import { baseDate, savedOn } from "../dates.ts";
import { envFor, withOtherRows } from "../env.ts";
import { companyFormats } from "../settings.ts";
import { fromColumns, tableOf, type LoadedApp } from "../setup.ts";
import { stepColumn } from "../steps.ts";
import { accessLines } from "./sheet-access.ts";

// From Bike 1's server/kernel/customize/impact.ts. What a Customize change does to today's rows (6c, 6h), worked out
// by the kernel from the rows and the date rules' run log; the AI never computes it. Read-only: nothing is written.

const words = (s: Sheet) => s.row ?? { one: "row", many: "rows" };
const and_ = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));

export type Impact = {
  // Rows at the step before a new conditional step that meet its condition: they stop there on their next move.
  waits: { step: string; next: string | null; rows: { title: string; value: string | null; now: string }[] }[];
  // Date rules, new or changed, that will act on rows at the next daily run (a changed rule catches up once).
  fires: { ruleId: string; first: Rule["actions"][number]["kind"]; step: string | null; rows: string[] }[];
  // Steps renamed that hold rows: they stay where they are under the new name.
  renamed: { from: string; to: string; count: number; rows: { one: string; many: string } }[];
  // Who sees a sheet differently, or a new sheet, in plain words (C1).
  access: string[];
};

async function liveRows(call: Call, app: LoadedApp, sheet: Sheet) {
  return (await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} order by __seq`)).map((r) => ({ id: r.__id as string, data: fromColumns(sheet, r), createdAt: r.__created_at as Date }));
}

// call: a read of the company as it is before the change (its apps at their current versions).
export async function impactOf(call: Call, appId: string, before: CapabilityFile, after: CapabilityFile): Promise<Impact> {
  const app = call.setup.apps.find((a) => a.id === appId)!;
  const out: Impact = { waits: [], fires: [], renamed: [], access: accessLines(before, after) };
  const formats = await companyFormats(call.tx, call.ctx.company);
  const [settings] = await call.tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${q(call.setup.schema)}.company`);
  const timeZone = settings?.time_zone ?? "UTC";
  const today = call.setup.today;

  for (const sheet of after.sheets) {
    const was = before.sheets.find((s) => s.id === sheet.id);
    const stepCol = stepColumn(sheet);
    if (!was || !stepCol) continue;
    const steps = sheet.steps ?? [];
    const live = await liveRows(call, app, was);
    for (const [i, st] of steps.entries()) {
      const old = was.steps?.find((x) => x.id === st.id);
      if (old && old.name !== st.name) {
        const count = live.filter((r) => r.data[stepCol.id] === st.id).length;
        if (count) out.renamed.push({ from: old.name, to: st.name, count, rows: words(sheet) });
      }
      if (old || !st.onlyWhen || i === 0) continue;
      const prev = steps[i - 1]!;
      // The value the condition reads, shown beside the row ("$57,600").
      const e = st.onlyWhen;
      const col = isOp(e) && isCol(e.args[0]!) ? sheet.columns.find((c) => c.id === (e.args[0] as { col: string }).col) : undefined;
      const waiting = [];
      for (const r of live.filter((x) => x.data[stepCol.id] === prev.id)) {
        const data = await withOtherRows(call, app, was, r.id, r.data);
        if (evaluate(e, await envFor(call, app, was, r.id, data, [e])) !== true) continue;
        const v = col ? data[col.id] : null;
        waiting.push({ title: await titleOf(call, app, was, data), value: col?.type === "money" && typeof v === "number" ? formatMoney(v, formats) : v === null || v === undefined ? null : String(v), now: prev.name });
      }
      if (waiting.length) out.waits.push({ step: st.name, next: steps.slice(i + 1).find((x) => !x.end)?.name ?? null, rows: waiting });
    }
  }

  // Date rules that are new or changed: the rows the next daily run acts on, as runDateRules would.
  for (const rule of after.rules) {
    const old = before.rules.find((r) => r.id === rule.id);
    if (!rule.enabled || rule.trigger.kind !== "date_reached" || (old && sameJson(old, rule))) continue;
    const sheet = after.sheets.find((s) => s.id === rule.trigger.sheet);
    const was = before.sheets.find((s) => s.id === rule.trigger.sheet);
    if (!sheet || !was) continue;
    // A changed rule keeps its first save; a new one is saved today, so only today's date would fire.
    const since = (old && (await savedOn(call, app, rule.id, timeZone))) || today;
    const already = new Set(
      (await call.tx.unsafe<{ row_id: string; base_date: string }[]>(`select row_id, base_date from ${q(call.setup.schema)}.date_runs where app = $1 and rule = $2`, [app.id, rule.id])).map((r) => `${r.row_id}|${r.base_date}`),
    );
    const hit: string[] = [];
    for (const r of await liveRows(call, app, was)) {
      const data = await withOtherRows(call, app, was, r.id, r.data);
      const base = baseDate(sheet, rule, data, r.createdAt, timeZone);
      const on = base && addToDate(base, rule.trigger.offsetDays ?? 0, "days");
      if (!base || !on || on < since || on > today || already.has(`${r.id}|${base}`)) continue;
      if (rule.condition !== undefined && evaluate(rule.condition, await envFor(call, app, was, r.id, data, [rule.condition])) !== true) continue;
      hit.push(await titleOf(call, app, was, data));
    }
    const first = rule.actions[0]!;
    const step = first.kind === "move_to_step" || first.kind === "ask_person" ? (sheet.steps?.find((s) => s.id === first.step)?.name ?? null) : null;
    if (hit.length) out.fires.push({ ruleId: rule.id, first: first.kind, step, rows: hit });
  }
  return out;
}

// The impact in plain words, for the preview reply. Empty when nothing changes for today's rows.
export function impactText(i: Impact): string {
  const out: string[] = [];
  const waiting = i.waits.flatMap((x) => x.rows.map((r) => ({ ...r, step: x.step, next: x.next })));
  if (waiting.length) {
    const who = and_(waiting.map((r) => `**${r.title}** (${[r.value, `now ${r.now}`].filter(Boolean).join(", ")})`));
    const w0 = waiting[0]!;
    out.push(`Today this affects ${who}: ${waiting.length === 1 ? "it" : "they"} will wait in ${w0.step}${w0.next ? ` before ${waiting.length === 1 ? "it becomes" : "they become"} ${w0.next}` : ""}.`);
  }
  for (const f of i.fires) {
    const titles = and_(f.rows);
    const verb = f.first === "notify" || f.first === "ask_person" ? `will get ${f.rows.length === 1 ? "its" : "their"} reminder today` : f.first === "move_to_step" && f.step ? `will move to ${f.step} today` : "will be acted on today";
    out.push(`${titles} ${verb}.`);
  }
  for (const r of i.renamed) out.push(`The ${r.count} ${r.count === 1 ? r.rows.one : r.rows.many} already ${r.from} stay as they are and become ${r.to}.`);
  out.push(...i.access);
  return out.join(" ");
}
