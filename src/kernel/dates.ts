import type postgres from "postgres";
import type { CompanyRule } from "../appfile/company.ts";
import type { Rule, Sheet } from "../appfile/file.ts";
import { addToDate } from "../expr/evaluate.ts";
import { dayIn } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { notRunning, SYSTEM_ID, type Call, type Data } from "./call.ts";
import { withOtherRows } from "./env.ts";
import { asRun, rulesOf } from "./rule-set.ts";
import { runRule } from "./rules.ts";
import { fromColumns, loadSetup, tableOf, type LoadedApp } from "./setup.ts";
import { record, WRITERS } from "./write.ts";

// Date rules ("60 days before a contract's notice date"), as Bike 1's date-rules.ts runs them each morning. Every
// date that has passed is caught up, so a missed day loses nothing, but only dates on or after the day the rule was
// saved: older ones never fire. A rule runs at most once per row and the date it counts from (date_runs), whatever its
// condition said. A rule changed in Customize keeps its id and its first save, so moving it earlier (60 → 90 days)
// catches up the rows whose new date has passed, and a row already reminded for that date isn't reminded again.
// Everything a morning's rules do is one change set, made by the rules (who: nobody). A company rule's date parts
// run the same way, counted from the company rules' version that added them.

export async function runDateRules(sql: postgres.Sql, company: string, at: Date, opts: { app?: string } = {}): Promise<{ ran: number }> {
  const schema = q(schemaFor(company));
  return sql.begin(async (tx) => {
    const [settings] = await tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${schema}.company`);
    const timeZone = settings?.time_zone ?? "UTC";
    const today = dayIn(at, timeZone);
    const setup = await loadSetup(tx, company, today);
    const call: Call = { tx, setup, ctx: { company, person: SYSTEM_ID, way: "rule", today, now: at }, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
    let ran = 0;
    for (const app of setup.apps) {
      if (opts.app && app.id !== opts.app && app.key !== opts.app) continue;
      for (const e of rulesOf(setup.rules, app.id)) {
        const rule = asRun(e);
        if (!rule.enabled || rule.trigger.kind !== "date_reached") continue;
        const sheet = app.file.sheets.find((s) => s.id === rule.trigger.sheet);
        const since = e.source.kind === "capability" ? await savedOn(call, app, rule.id, timeZone) : await companySavedOn(call, e.source.ruleId, e.rule.id, timeZone);
        if (!sheet || !since) continue;
        const already = new Set(
          (await tx.unsafe<{ row_id: string; base_date: string }[]>(`select row_id, base_date from ${schema}.date_runs where app = $1 and rule = $2`, [app.id, rule.id])).map((r) => `${r.row_id}|${r.base_date}`),
        );
        // A stored date column needs no working out; a computed one may read today or other rows.
        const dateColumn = sheet.columns.find((c) => c.id === rule.trigger.date);
        const stored = rule.trigger.from === "added" || (!!dateColumn && dateColumn.type !== "computed");
        for (const r of await tx.unsafe(`select * from ${tableOf(setup, app, sheet)} order by __seq`)) {
          const id = r.__id as string;
          const own = fromColumns(sheet, r);
          const data = stored ? own : await withOtherRows(call, app, sheet, id, own);
          const base = baseDate(sheet, rule, data, r.__created_at as Date, timeZone);
          const on = base && addToDate(base, rule.trigger.offsetDays ?? 0, "days");
          if (!base || !on || on < since || on > today || already.has(`${id}|${base}`)) continue;
          const done = await tx.unsafe(`insert into ${schema}.date_runs (app, rule, row_id, base_date, on_date, ran_at) values ($1, $2, $3, $4, $5, $6) on conflict do nothing returning 1`, [
            app.id,
            rule.id,
            id,
            base,
            on,
            at.toISOString(),
          ]);
          if (!done.length) continue;
          await runRule(call, app, sheet, rule, id, WRITERS);
          ran++;
        }
      }
    }
    if (call.changes.length || call.runs.length) await record(call, null);
    return { ran };
  });
}

// The day the rule was saved: the day the version that added it was saved, the earliest of the versions, back from
// the current one, that all have it. Null when no saved version has it.
export async function savedOn(call: Call, app: LoadedApp, ruleId: string, timeZone: string): Promise<string | null> {
  const versions = await call.tx.unsafe<{ file: { rules?: Rule[] }; created_at: Date }[]>(`select file, created_at from ${q(call.setup.schema)}.app_versions where app = $1 order by version desc`, [app.id]);
  let since: Date | null = null;
  for (const v of versions) {
    if (!(v.file.rules ?? []).some((r) => r.id === ruleId)) break;
    since = v.created_at;
  }
  return since ? dayIn(since, timeZone) : null;
}

// The same for a part of a company rule: the earliest of the company rules' versions, back from the current one, that
// all have it.
async function companySavedOn(call: Call, ruleId: string, partId: string, timeZone: string): Promise<string | null> {
  const versions = await call.tx.unsafe<{ rules: CompanyRule[]; created_at: Date }[]>(`select rules, created_at from ${q(call.setup.schema)}.company_rules order by version desc`);
  let since: Date | null = null;
  for (const v of versions) {
    if (!v.rules.some((r) => r.id === ruleId && r.applications.some((a) => a.id === partId))) break;
    since = v.created_at;
  }
  return since ? dayIn(since, timeZone) : null;
}

// The date a row's rule counts from: its date column (a date, or the day of a date and time in the company's time
// zone), or the day the row was added.
export function baseDate(sheet: Sheet, rule: Rule, data: Data, addedAt: Date, timeZone: string): string | null {
  if (rule.trigger.from === "added") return dayIn(addedAt, timeZone);
  const v = data[rule.trigger.date ?? ""];
  if (typeof v !== "string") return null;
  const col = sheet.columns.find((c) => c.id === rule.trigger.date);
  return col?.type === "datetime" ? dayIn(new Date(v), timeZone) : v.slice(0, 10);
}
