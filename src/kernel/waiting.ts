import type postgres from "postgres";
import type { Role, Sheet } from "../appfile/file.ts";
import { dayIn, displayValue } from "../lib/format.ts";
import { callFormats } from "./settings.ts";
import { q } from "../tables/ddl.ts";
import { allows, rolesOf } from "./access.ts";
import { notRunning, titleOf, tryLoad, type Call, type Data } from "./call.ts";
import { runKey, rulesOn } from "./rule-set.ts";
import { fromColumns, loadSetup, tableOf, type LoadedApp } from "./setup.ts";
import { stepColumn, submitterOf } from "./steps.ts";
import { schemaFor } from "../tables/apply.ts";

// Waiting on me, from Bike 1's waiting.ts: a row waits on a person only when something names them (brief › Waiting
// on me):
// - a rule asked them (ask_person), until the row leaves the step, the column is filled, or they decide;
// - or the row is at a step only its submitter may move it out of, and it is theirs (Needs a receipt).
// Being allowed to move a row is not enough. This one read gives the list, the sidebar's counts and the morning
// email, and it only ever lists rows the person can see now.

export type WaitingItem = {
  waitId: string | null; // null for a step only the submitter moves on
  app: string;
  appName: string;
  sheetId: string;
  rowId: string;
  title: string;
  rowName: string; // what a row of the sheet is called ("Interview")
  step: string | null;
  label: string | null; // "Your scorecard"; null for a step wait
  why: string | null;
  rule: string | null; // the rule's sentence
  decision: boolean;
  due: string | null; // the date the rule counted to, when it is a date rule
  at: Date;
};

type Wait = { id: string; app: string; sheet: string; row_id: string; rule: string; label: string | null; why: string | null; decision: unknown; created_at: Date };

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const heldSteps = (sheet: Sheet) => (sheet.steps ?? []).filter((s) => !s.end && s.moveOut === "submitter").map((s) => s.id);

// A row's title as the list shows it: an amount or a date as the company writes it, a person's name, a linked row's.
async function titleFor(call: Call, app: LoadedApp, sheet: Sheet, data: Data): Promise<string> {
  const col = sheet.columns.find((c) => c.id === sheet.titleColumn);
  if (col && ["money", "money_range", "number", "date", "datetime"].includes(col.type)) return displayValue(col, data[col.id], {}, await callFormats(call));
  return titleOf(call, app, sheet, data);
}

export async function readCall(tx: postgres.TransactionSql, company: string, person: string, today: string): Promise<Call> {
  return { tx, setup: await loadSetup(tx, company, today), ctx: { company, person, way: "screen", today }, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
}

export async function itemsFor(call: Call, person: string, appRef?: string): Promise<WaitingItem[]> {
  const s = q(call.setup.schema);
  const roles = new Map<string, Role[]>();
  const rolesIn = async (app: LoadedApp) => {
    if (!roles.has(app.id)) roles.set(app.id, await rolesOf(call.tx, call.setup, app, person));
    return roles.get(app.id)!;
  };
  const sees = async (app: LoadedApp, sheet: Sheet, data: Data, parent: string | null) => allows(call.tx, call.setup, app, await rolesIn(app), person, "see", { sheet, data, parent });
  const items: WaitingItem[] = [];

  // Rows a rule asked them about.
  const asked = await call.tx.unsafe<Wait[]>(
    `select id, app, sheet, row_id, rule, label, why, decision, created_at from ${s}.waits where person = $1 and cleared_at is null${appRef ? " and app = $2" : ""} order by created_at, seq`,
    appRef ? [person, appRef] : [person],
  );
  for (const w of asked) {
    const app = call.setup.apps.find((a) => a.id === w.app);
    const sheet = app?.file.sheets.find((x) => x.id === w.sheet);
    const row = app && sheet ? await tryLoad(call, app, sheet, w.row_id) : null;
    if (!app || !sheet || !row || !(await sees(app, sheet, row.data, row.parent))) continue;
    const rule = call.setup.rules.find((e) => e.capabilityId === app.id && runKey(e) === w.rule)?.rule;
    const dateValue = rule?.trigger.kind === "date_reached" && rule.trigger.date ? row.data[rule.trigger.date] : undefined;
    const col = stepColumn(sheet);
    items.push({
      waitId: w.id,
      app: app.id,
      appName: app.file.name,
      sheetId: sheet.id,
      rowId: w.row_id,
      title: await titleFor(call, app, sheet, row.data),
      rowName: capitalise(sheet.row?.one ?? "row"),
      step: (col && sheet.steps?.find((x) => x.id === row.data[col.id])?.name) ?? null,
      label: w.label,
      why: w.why,
      rule: rule?.text ?? null,
      decision: !!w.decision,
      due: typeof dateValue === "string" ? dateValue.slice(0, 10) : null,
      at: w.created_at,
    });
  }

  // Rows at a step only their submitter moves on, when the row is theirs.
  for (const app of call.setup.apps) {
    if (appRef && app.id !== appRef) continue;
    for (const sheet of app.file.sheets) {
      const held = heldSteps(sheet);
      const col = stepColumn(sheet);
      if (!held.length || !col) continue;
      if (!(await rolesIn(app)).some((r) => r.can.includes("see") && (!r.sheets || r.sheets.includes(sheet.id)))) continue;
      for (const r of await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} where ${q(col.id)} = any($1) order by __seq`, [held as never])) {
        const data = fromColumns(sheet, r);
        if (submitterOf(sheet, data, (r.__created_by as string | null) ?? null) !== person || !(await sees(app, sheet, data, null))) continue;
        items.push({
          waitId: null,
          app: app.id,
          appName: app.file.name,
          sheetId: sheet.id,
          rowId: r.__id as string,
          title: await titleFor(call, app, sheet, data),
          rowName: capitalise(sheet.row?.one ?? "row"),
          step: sheet.steps?.find((x) => x.id === data[col.id])?.name ?? null,
          label: null,
          why: null,
          rule: null,
          decision: false,
          due: null,
          at: (r.__updated_at as Date | null) ?? (r.__created_at as Date),
        });
      }
    }
  }
  return items;
}

export const todayOf = async (tx: postgres.TransactionSql, company: string, at: Date) => {
  const [c] = await tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${q(schemaFor(company))}.company`);
  return dayIn(at, c?.time_zone ?? "UTC");
};

// What waits on this person, in one app or all of them.
export async function waitingFor(sql: postgres.Sql, company: string, person: string, opts: { app?: string; at?: Date } = {}): Promise<WaitingItem[]> {
  return sql.begin(async (tx) => itemsFor(await readCall(tx, company, person, await todayOf(tx, company, opts.at ?? new Date())), person, opts.app));
}

// The sidebar's counts: how many rows wait on this person in each app.
export async function waitingCounts(sql: postgres.Sql, company: string, person: string): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const i of await waitingFor(sql, company, person)) counts[i.app] = (counts[i.app] ?? 0) + 1;
  return counts;
}

// Why a row waits on this person, as the record panel says it (X1), or null when it doesn't: the reason, the rule,
// and who the rules email once it leaves this step.
export async function reasonFor(sql: postgres.Sql, company: string, person: string, app: string, rowId: string): Promise<string | null> {
  return sql.begin(async (tx) => {
    const call = await readCall(tx, company, person, await todayOf(tx, company, new Date()));
    const item = (await itemsFor(call, person, app)).find((i) => i.rowId === rowId);
    if (!item) return null;
    if (!item.waitId) return `Waiting on you because only the person who asked moves it on from ${item.step}.`;
    const loaded = call.setup.apps.find((a) => a.id === app)!;
    const sheet = loaded.file.sheets.find((x) => x.id === item.sheetId)!;
    const row = (await tryLoad(call, loaded, sheet, rowId))!;
    const step = stepColumn(sheet) ? row.data[stepColumn(sheet)!.id] : undefined;
    const told = new Set<string>();
    for (const { rule: r } of rulesOn(call.setup.rules, app, sheet.id)) {
      if (!r.enabled || r.trigger.kind !== "enters_step" || r.trigger.step === step) continue;
      for (const a of r.actions) {
        if (a.kind !== "notify") continue;
        for (const id of [...(a.columns ?? []).map((c) => row.data[c]), ...(a.people ?? [])]) if (typeof id === "string" && id !== person) told.add(id);
      }
    }
    const names = [...told].map((id) => call.setup.people.get(id)?.name.split(" ")[0]).filter(Boolean) as string[];
    const because = item.why ? ` because ${item.why}` : "";
    const ruleText = item.rule ? ` Rule: “${item.rule.replace(/\.$/, "")}.”` : "";
    const emailed = names.length ? ` ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)} are` : `${names[0]} is`} emailed when you decide.` : "";
    return `Waiting on you${because}.${ruleText}${emailed}`;
  });
}

// The rows of one sheet that wait on this person, as the table's Waiting on me shows them: its own rows, and the row
// a wait on another sheet of the app links to (Tom, through his interview).
export async function waitingRowIds(sql: postgres.Sql, company: string, person: string, app: string, sheetId: string, at = new Date()): Promise<string[]> {
  return sql.begin(async (tx) => {
    const call = await readCall(tx, company, person, await todayOf(tx, company, at));
    const loaded = call.setup.apps.find((a) => a.id === app || a.key === app);
    if (!loaded) return [];
    const ids = new Set<string>();
    for (const item of await itemsFor(call, person, loaded.id)) {
      if (item.sheetId === sheetId) {
        ids.add(item.rowId);
        continue;
      }
      const sheet = loaded.file.sheets.find((s) => s.id === item.sheetId);
      const link = sheet?.columns.find((c) => c.type === "link" && c.link && !c.link.capability && c.link.sheet === sheetId);
      if (!sheet || !link) continue;
      const to = (await tryLoad(call, loaded, sheet, item.rowId))?.data[link.id];
      if (typeof to === "string") ids.add(to);
    }
    return [...ids];
  });
}
