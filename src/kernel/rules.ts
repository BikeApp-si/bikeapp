import { booksExprs, type Action, type Rule, type Sheet } from "../appfile/file.ts";
import type { Expr } from "../appfile/expr.ts";
import { draftFromRule } from "../books/drafts.ts";
import { evaluate } from "../expr/evaluate.ts";
import { enqueue } from "../jobs/queue.ts";
import { q } from "../tables/ddl.ts";
import { titleOf, tryLoad, type Call, type Data } from "./call.ts";
import { isEmptyValue } from "./values.ts";
import { envFor, withOtherRows } from "./env.ts";
import { asRun, rulesOn } from "./rule-set.ts";
import { sheetOf, type LoadedApp } from "./setup.ts";
import { stepColumn } from "./steps.ts";

// Rules, as Bike 1 runs them (server/kernel/rules.ts), in the write that set them off. No model decides anything
// here: the same rows and files give the same result.
// - Rules on a sheet run in file order, then the company rules' parts on it; a rule's actions run in order. A company
//   rule's part runs as "company:<rule>/<part>" (rule-set.ts).
// - A rule acts with the authority the admin gave it by saving it: its writes follow the file (types, the flow of
//   steps) but not the role of the person whose write set it off.
// - At most 3 levels: a rule set off by a rule set off by a rule. One more isn't run, and its run says so.
// - Each run is kept with the change set (rule_runs): the rule, the row, what it did.

export const MAX_LEVELS = 3;

export type Trigger =
  | { kind: "created"; app: LoadedApp; sheet: Sheet; row: string } // row_created, and enters_step for the step it starts at
  | { kind: "updated"; app: LoadedApp; sheet: Sheet; row: string; changed: string[] } // field_changed
  | { kind: "moved"; app: LoadedApp; sheet: Sheet; row: string; to: string }; // enters_step

// The kernel's own writes, passed in so write.ts and this file don't import each other.
export type Writers = {
  add(call: Call, app: LoadedApp, sheet: Sheet, values: Data): Promise<string>;
  change(call: Call, app: LoadedApp, sheet: Sheet, id: string, values: Data): Promise<void>;
  move(call: Call, app: LoadedApp, sheet: Sheet, id: string, to: string): Promise<void>;
};

function matches(rule: Rule, t: Trigger, data: Data): boolean {
  if (!rule.enabled || rule.trigger.sheet !== t.sheet.id) return false;
  const tr = rule.trigger;
  const col = stepColumn(t.sheet);
  const stepNow = col ? (data[col.id] as string | undefined) : undefined;
  switch (tr.kind) {
    case "row_created":
      return t.kind === "created";
    case "enters_step":
      return (t.kind === "created" && stepNow === tr.step) || (t.kind === "moved" && t.to === tr.step);
    case "field_changed":
      return t.kind === "updated" && !!tr.field && t.changed.includes(tr.field);
    default:
      return false; // dates and repeats run from the daily job
  }
}

export async function runRules(call: Call, t: Trigger, writers: Writers): Promise<void> {
  const rules = rulesOn(call.setup.rules, t.app.id, t.sheet.id).map(asRun);
  if (!rules.length) return;
  const row = await tryLoad(call, t.app, t.sheet, t.row);
  if (!row) return;
  for (const rule of rules) if (matches(rule, t, row.data)) await runRule(call, t.app, t.sheet, rule, t.row, writers);
}

export async function runRule(call: Call, app: LoadedApp, sheet: Sheet, rule: Rule, rowId: string, writers: Writers) {
  const row = await tryLoad(call, app, sheet, rowId);
  if (!row) return;
  const data = await withOtherRows(call, app, sheet, rowId, row.data);
  if (rule.condition && evaluate(rule.condition, await envFor(call, app, sheet, rowId, data, [rule.condition])) !== true) return;
  const run = { app: app.id, rule: rule.id, row: rowId, did: [] as string[], stopped: null as string | null };
  call.runs.push(run);
  if (call.level > MAX_LEVELS) {
    run.stopped = `not run: more than ${MAX_LEVELS} rules in a row`;
    return;
  }
  const was = { level: call.level, asRule: call.asRule };
  call.level++;
  call.asRule = true;
  try {
    const made = new Map<string, string>();
    for (const action of rule.actions) {
      const current = await tryLoad(call, app, sheet, rowId);
      if (!current) break;
      const full = await withOtherRows(call, app, sheet, rowId, current.data);
      const did = await act(call, app, sheet, rule, action, rowId, full, writers, made);
      if (did) run.did.push(did);
    }
  } finally {
    call.level = was.level;
    call.asRule = was.asRule;
  }
}

// made: the rows this rule's earlier actions started, by app and sheet ("start a company, then a deal for that
// company": the deal links to the company just started when its own map leaves that link empty), Dec 10.
async function act(call: Call, app: LoadedApp, sheet: Sheet, rule: Rule, a: Action, rowId: string, data: Data, writers: Writers, made = new Map<string, string>()): Promise<string | null> {
  const people = call.setup.people;
  const name = (id: unknown) => (typeof id === "string" ? people.get(id)?.name : undefined);
  const stepCol = stepColumn(sheet);
  const stepName = (id: string) => sheet.steps?.find((s) => s.id === id)?.name ?? id;
  const s = q(call.setup.schema);

  switch (a.kind) {
    case "move_to_step": {
      if (!stepCol || data[stepCol.id] === a.step) return null;
      const from = data[stepCol.id] as string | undefined;
      await writers.move(call, app, sheet, rowId, a.step);
      return `moved ${from ? `${stepName(from)} → ` : ""}${stepName(a.step)}`;
    }

    case "create_row_in":
    case "update_row_in": {
      const target = call.setup.apps.find((x) => x.id === (a.target.capability ?? app.id));
      const targetSheet = target?.file.sheets.find((x) => x.id === a.target.sheet);
      if (!target || !targetSheet) return `skipped: ${a.target.sheet} no longer exists`;
      const env = await envFor(call, app, sheet, rowId, data, Object.values(a.map));
      // A choice or step copied into a text question is written as its name, as a person reads it ("Job post", not
      // "job_post"), Dec 10.
      const named = (col: string, e: Expr, v: unknown) => {
        const to = targetSheet.columns.find((c) => c.id === col);
        const from = e && typeof e === "object" && "col" in e && !("via" in e && e.via) ? sheet.columns.find((c) => c.id === (e as { col: string }).col) : undefined;
        if (!to || (to.type !== "text" && to.type !== "long_text") || typeof v !== "string" || !from) return v;
        const options = from.type === "choice" ? from.options : from.type === "step" ? sheet.steps : undefined;
        return options?.find((o) => o.id === v)?.name ?? v;
      };
      const values = Object.fromEntries(Object.entries(a.map).map(([col, e]) => [col, named(col, e as Expr, evaluate(e, env))]));
      const other = target.id !== app.id;
      if (a.kind === "create_row_in") {
        for (const c of targetSheet.columns) {
          if (c.type !== "link" || !c.link || !isEmptyValue(values[c.id])) continue;
          const ref = c.link.capability;
          const to = ref === undefined ? target : call.setup.apps.find((x) => x.id === ref || `@app:${x.key}` === ref);
          const just = to && made.get(`${to.id}:${c.link.sheet}`);
          if (just) values[c.id] = just;
        }
        const id = await writers.add(call, target, targetSheet, values);
        made.set(`${target.id}:${targetSheet.id}`, id);
        const title = await titleOf(call, target, targetSheet, (await tryLoad(call, target, targetSheet, id))!.data);
        return other ? `started ${targetSheet.name}/${title} in ${target.file.name}` : `added ${targetSheet.name}/${title}`;
      }
      // No link named: the row that ran the rule itself (validate.ts keeps it to the rule's own sheet).
      const targetId = a.via === undefined ? rowId : data[a.via];
      const linked = typeof targetId === "string" ? await tryLoad(call, target, targetSheet, targetId) : null;
      if (!linked) return "skipped: no linked row";
      // A step in the field map is a move along the flow; the rest is an edit.
      const step = stepColumn(targetSheet);
      const { [step?.id ?? ""]: to, ...rest } = values;
      // A value the rule reads from a row that is empty there never blanks one the linked row has (Dec 10: finding a
      // LinkedIn wiped a person's email and phone); a rule that says "empty" in so many words still clears it.
      const saysEmpty = (e: unknown) => e === null || e === "";
      const edits = Object.fromEntries(
        Object.entries(rest).filter(([col, v]) => JSON.stringify(linked.data[col] ?? null) !== JSON.stringify(v ?? null) && !(isEmptyValue(v) && !saysEmpty(a.map[col]))),
      );
      const moves = !!step && typeof to === "string" && linked.data[step.id] !== to;
      if (!Object.keys(edits).length && !moves) return null;
      if (Object.keys(edits).length) await writers.change(call, target, targetSheet, targetId as string, edits);
      if (moves) await writers.move(call, target, targetSheet, targetId as string, to as string);
      if (a.via === undefined) {
        const names = Object.keys(edits).map((c) => targetSheet.columns.find((x) => x.id === c)?.name ?? c);
        return [names.length ? `set ${names.join(", ")}` : "", moves ? `moved it to ${targetSheet.steps?.find((x) => x.id === to)?.name ?? to}` : ""].filter(Boolean).join(" and ");
      }
      return `updated ${targetSheet.name}/${await titleOf(call, target, targetSheet, linked.data)}`;
    }

    case "notify": {
      const ids = [...new Set([...(a.people ?? []), ...(a.columns ?? []).map((c) => data[c])].filter((v): v is string => typeof v === "string" && people.has(v)))];
      if (!ids.length) return "told nobody (no one named)";
      // From an import, nobody is emailed: they see it in Waiting on me and the morning email.
      const quiet = call.ctx.way === "import";
      const row = await titleOf(call, app, sheet, data);
      if (!quiet)
        for (const person of ids)
          await call.tx.unsafe(`insert into ${s}.outbox (person, kind, payload) values ($1, 'notify', $2)`, [
            person,
            call.tx.json({ message: a.message, app: app.id, appName: app.file.name, sheet: sheet.id, row: rowId, title: row }),
          ]);
      return `told ${ids.map(name).join(", ")}${quiet ? " (no email, from an import)" : ""}`;
    }

    case "ask_person": {
      const asked = await whoIsAsked(call, app, sheet, a, data);
      if (!asked) return "asked nobody (no one named)";
      let moved = "";
      if (a.step && stepCol && data[stepCol.id] !== a.step) {
        const from = data[stepCol.id] as string | undefined;
        await writers.move(call, app, sheet, rowId, a.step);
        moved = `moved ${from ? `${stepName(from)} → ` : ""}${stepName(a.step)}; `;
      }
      const at = a.step ?? (a.decision && stepCol ? ((data[stepCol.id] as string | undefined) ?? null) : null);
      const [open] = await call.tx.unsafe(`select 1 from ${s}.waits where row_id = $1 and app = $2 and rule = $3 and person = $4 and cleared_at is null`, [rowId, app.id, rule.id, asked.id]);
      if (!open)
        await call.tx.unsafe(`insert into ${s}.waits (app, sheet, row_id, person, rule, step, until_column, label, why, decision, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`, [
          app.id,
          sheet.id,
          rowId,
          asked.id,
          rule.id,
          at,
          a.until ?? null,
          a.label ?? null,
          asked.why,
          a.decision ? call.tx.json(a.decision as never) : null,
          (call.ctx.now ?? new Date()).toISOString(),
        ]);
      return `${moved}asked ${name(asked.id)}`;
    }

    case "ai_step": {
      // The step suggests; a person confirms (proposals.ts). The worker runs it once this change set commits.
      const [step] = await call.tx.unsafe<{ id: string }[]>(
        `insert into ${s}.ai_steps (app, sheet, rule, row_id, question, column_id, person) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [app.id, sheet.id, rule.id, rowId, a.question, a.column ?? null, a.person ?? null],
      );
      await enqueue(call.tx, call.ctx.company, call.ctx.person, "ai-step", { aiStep: step!.id }, { at: call.ctx.now });
      return "queued an AI step";
    }

    case "draft_in_books": {
      const env = await envFor(call, app, sheet, rowId, data, booksExprs(a));
      const text = (e: Expr) => {
        const v = evaluate(e, env);
        return v === null || v === undefined ? "" : String(v);
      };
      const made = await draftFromRule(
        call.tx,
        call.ctx.company,
        {
          app: app.id,
          appName: app.file.name,
          rowId,
          row: await titleOf(call, app, sheet, data),
          rule: rule.id,
          document: a.document,
          party: text(a.party),
          date: a.date !== undefined ? text(a.date) : call.ctx.today,
          reference: a.reference !== undefined ? text(a.reference) : "",
          lines: a.lines.map((l) => ({ description: text(l.description), amount: evaluate(l.amount, env), account: l.account, hsn: l.hsn, taxRate: l.gstRate })),
        },
        call.ctx.now,
      );
      return made.did;
    }

    default:
      // A digest acts on many rows at once from the daily job.
      return null;
  }
}

// The one person an ask_person names, and why it is them, in words the panel shows.
async function whoIsAsked(call: Call, app: LoadedApp, sheet: Sheet, a: Extract<Action, { kind: "ask_person" }>, data: Data): Promise<{ id: string; why: string | null } | null> {
  const people = call.setup.people;
  const colName = (sh: Sheet | undefined, id: string) => sh?.columns.find((c) => c.id === id)?.name ?? id;
  if (a.person) return people.has(a.person) ? { id: a.person, why: null } : null;
  if (a.managerOf) {
    const ofId = String(data[a.managerOf] ?? "");
    const of = people.get(ofId);
    const manager = of?.manager ? people.get(of.manager) : undefined;
    return manager && of ? { id: of.manager!, why: `you are ${of.name.split(" ")[0]}’s manager` } : null;
  }
  if (!a.column) return null;
  if (!a.via) {
    const id = data[a.column];
    return typeof id === "string" && people.has(id) ? { id, why: `you are its ${colName(sheet, a.column)}` } : null;
  }
  const link = sheet.columns.find((c) => c.id === a.via)?.link;
  const linkedId = data[a.via];
  if (!link || typeof linkedId !== "string") return null;
  const target = call.setup.apps.find((x) => x.id === (link.capability ?? app.id));
  const targetSheet = target ? sheetOf(target, link.sheet) : undefined;
  const linked = target && targetSheet ? await tryLoad(call, target, targetSheet, linkedId) : null;
  const id = linked?.data[a.column];
  return typeof id === "string" && people.has(id) ? { id, why: `you are the ${colName(targetSheet, a.column)} of its ${colName(sheet, a.via)}` } : null;
}

// Waits at the step a row left are over; at an end step, every wait on it is. A wait for a column ends once it is
// filled.
export async function endWaits(call: Call, sheet: Sheet, rowId: string, before: Data, after: Data) {
  const s = q(call.setup.schema);
  const col = stepColumn(sheet);
  if (col && before[col.id] !== after[col.id]) {
    const to = sheet.steps?.find((x) => x.id === after[col.id]);
    if (to?.end) await call.tx.unsafe(`update ${s}.waits set cleared_at = now() where row_id = $1 and cleared_at is null`, [rowId]);
    else if (before[col.id]) await call.tx.unsafe(`update ${s}.waits set cleared_at = now() where row_id = $1 and step = $2 and cleared_at is null`, [rowId, String(before[col.id])]);
  }
  const filled = sheet.columns.filter((c) => JSON.stringify(before[c.id] ?? null) !== JSON.stringify(after[c.id] ?? null) && after[c.id] !== null && after[c.id] !== undefined && after[c.id] !== "").map((c) => c.id);
  if (filled.length) await call.tx.unsafe(`update ${s}.waits set cleared_at = now() where row_id = $1 and cleared_at is null and until_column = any($2)`, [rowId, filled as never]);
}
