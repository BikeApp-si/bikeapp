// The one door: every write to a company's rows, from a person's click, an agent, an import or (later) a rule, comes
// through write(). A call holds any number of changes and runs them in one transaction, all or nothing: each is
// checked against the app file, checked for access (role and scope), applied to the real tables, its stored computed
// columns and the totals that count it worked out again, and recorded in one change set with who, the way it came
// in, and every row's values before and after. undo() applies a change set's inverse as a new change set.
import { undoVersions } from "./customize/apply.ts";
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { walk, isSumOf } from "../appfile/expr.ts";
import type { Role, Sheet } from "../appfile/file.ts";
import { evaluate } from "../expr/evaluate.ts";
import { computedInOrder } from "../expr/worked-out.ts";
import { LIMITS } from "../appfile/validate.ts";
import { isStored, tableName } from "../tables/compile.ts";
import { q } from "../tables/ddl.ts";
import { allows, rolesOf } from "./access.ts";
import { checkNothingUnder, checkPlace } from "./tree.ts";
import { accountOf, balanceReaders, onlyAdded, post, refuseChange, reversingValues } from "./ledger.ts";
import { envFor, evaluateOn } from "./env.ts";
import { checkFrom, refuseInForce, setUntils, started } from "./dated.ts";
import { mustPass } from "./checks.ts";
import { checkAllocation, checkLimits } from "./allocation.ts";
import { datedOf, ledgerOf } from "../appfile/file.ts";
import { allowedMoves, stepAllows, stepColumn, submitterOf } from "./steps.ts";
import { endWaits, runRules, type Writers } from "./rules.ts";
import { CANT, canAtAll, load, must, notRunning, SYSTEM_ID, titleOf, tryLoad, type Call, type Change, type Ctx, type Stored } from "./call.ts";
import { KernelError } from "./company.ts";
import { asThePerson } from "./asking.ts";
import { building } from "../tenancy.ts";
import { appOf, fromColumns, loadSetup, sheetOf, tableOf, toColumns, type LoadedApp, type Setup } from "./setup.ts";
import { checkValue, checkValues, isEmptyValue, readsOtherRowsDefault, shown } from "./values.ts";
import { mayOpen } from "./uploads.ts";

export type { Ctx, Way, Change } from "./call.ts";
export type Written = { changeSet: string; rows: string[]; changes: Change[] };
export type Op =
  | { kind: "add"; app: string; sheet: string; values: Record<string, unknown>; parent?: string }
  | { kind: "change"; app: string; sheet: string; row: string; values: Record<string, unknown> }
  | { kind: "move"; app: string; sheet: string; row: string; step: string }
  | { kind: "delete"; app: string; sheet: string; row: string }
  | { kind: "reverse"; app: string; sheet: string; row: string }
  | { kind: "decide"; app: string; sheet: string; row: string; choice: "approve" | "decline" };

export async function write(sql: postgres.Sql, ctx: Ctx, ops: Op[]): Promise<Written> {
  return sql.begin((tx) => writeIn(tx, ctx, ops));
}

// The same, inside a transaction already open (an agent's call, which checks the agent first in it). asAdmin: an
// admin's own tidying (a merge, tidy.ts), which moves links in apps where they hold no role, as Bike 1's did.
export async function writeIn(tx: postgres.TransactionSql, ctx: Ctx, ops: Op[], opts: { asAdmin?: boolean } = {}): Promise<Written> {
  {
    const deleting = new Set(ops.flatMap((o) => (o.kind === "delete" ? [o.row] : [])));
    const setup = await loadSetup(tx, ctx.company, ctx.today);
    if (opts.asAdmin && !setup.people.get(ctx.person)?.admin) throw new KernelError("Only admins can do that.");
    const every: Role[] = [{ id: "_admin", name: "", members: { kind: "everyone" }, can: ["see", "add", "edit", "delete", "move_steps"], scope: "all" }];
    const roles = new Map<string, Role[]>(opts.asAdmin ? setup.apps.map((a) => [a.id, every]) : []);
    const call: Call = { tx, setup, ctx, changes: [], roles, deleting, going: new Set(), ...(opts.asAdmin ? { wide: true } : {}), ...notRunning() };
    const rows: string[] = [];
    for (const op of ops) rows.push(await run(call, op, rows));
    const changeSet = await record(call, null);
    return { changeSet, rows, changes: call.changes };
  }
}

// A line's parent may be "$n": the row the call's op n made, so a new document and its lines go in one call. Lines
// of a document made in the same call need no edit permission on it (whoever may add the document adds its lines).
async function run(call: Call, op: Op, made: string[]): Promise<string> {
  const app = appOf(call.setup, op.app);
  const sheet = sheetOf(app, op.sheet);
  if (op.kind === "add") {
    const ref = op.parent?.match(/^\$(\d+)$/);
    const parent = ref ? made[Number(ref[1])] : op.parent;
    if (ref && !parent) throw new KernelError("A line must belong to a document.");
    return add(call, app, sheet, op.values, parent ?? null, { newDocument: !!ref });
  }
  if (op.kind === "delete" && call.changes.some((c) => c.op === "delete" && c.row === op.row)) return op.row;
  const row = await load(call, app, sheet, op.row, true);
  if (op.kind === "reverse") return reverse(call, app, sheet, op.row, row);
  if (op.kind === "decide") return decide(call, app, sheet, op.row, row, op.choice);
  if (op.kind === "change") await change(call, app, sheet, op.row, row, op.values);
  else if (op.kind === "move") await move(call, app, sheet, op.row, row, op.step);
  else await remove(call, app, sheet, op.row, row);
  return op.row;
}

// kernel: the kernel's own values (a reversal's). allowStep and missing: an import, which brings rows in at their step
// and may leave required columns for someone to fill in later. history (F16 build): a build's rows come in as they were
// in the old system, starting no rules (Bike 1's importRows history, 4c).
type AddOpts = { kernel?: boolean; allowStep?: boolean; missing?: string[]; newDocument?: boolean; history?: boolean };

async function add(call: Call, app: LoadedApp, sheet: Sheet, values: Record<string, unknown>, parent: string | null, opts: AddOpts = {}): Promise<string> {
  const kernel = !!opts.kernel;
  if (sheet.kind === "lines" && !parent) throw new KernelError("A line must belong to a document.");
  if (sheet.kind !== "lines" && parent) throw new KernelError("Only lines belong to another row.");
  if (sheet.kind === "lines") {
    const docSheet = sheetOf(app, sheet.parentSheet!);
    const doc = await tryLoad(call, app, docSheet, parent!);
    if (!doc) throw new KernelError("A line must belong to a document.");
    // Adding a line is editing its document.
    if (!opts.newDocument) await must(call, app, docSheet, "edit", doc.data, null);
  } else if (!kernel && !(await canAtAll(call, app, sheet, "add"))) throw new KernelError(CANT);
  const checked = checkValues(sheet, values, { creatorId: call.asRule ? null : call.ctx.person, today: call.setup.today, kernel, allowStep: opts.allowStep, missing: opts.missing });
  if (!checked.ok) throw new KernelError(checked.errors[0]!, checked.errors);
  await checkRefs(call, app, sheet, checked.data, Object.keys(checked.data), null);
  await fillLinkedDefaults(call, app, sheet, checked.data, opts.missing);
  await checkPlace(call, app, sheet, null, checked.data);
  if (sheet.kind !== "lines") await must(call, app, sheet, "add", checked.data, parent, undefined, true);
  // A ledger's entry: its balance after it, with its account locked, never below the lowest.
  const posted = await post(call, app, sheet, checked.data);
  // A dated sheet's row: one per key and From.
  await checkFrom(call, app, sheet, posted, null);
  const id = call.ctx.newId?.() ?? randomUUID();
  const cols = {
    ...toColumns(sheet, posted),
    __id: id,
    __version: app.version,
    __created_by: call.ctx.person === SYSTEM_ID ? null : call.ctx.person,
    ...(call.ctx.now ? { __created_at: call.ctx.now.toISOString() } : {}),
    ...(parent ? { __parent: parent } : {}),
  };
  await asThePerson(call, () => insert(call, app, sheet, cols));
  await setUntils(call, app, sheet, posted);
  const after = await recompute(call, app, sheet, id, datedOf(sheet) ? (await load(call, app, sheet, id)).data : posted);
  await checkAllocation(call, app, sheet, id, after);
  await checkLimits(call, app, sheet, id, after);
  // A person's new row must pass the sheet's checks; imports, rules and the kernel's own rows come as they are.
  if (!kernel && !call.asRule && call.ctx.way !== "import" && call.ctx.way !== "rule") await mustPass(call, app, sheet, id, after);
  call.changes.push({ app: app.key, sheet: sheet.id, row: id, parent, op: "add", before: null, after, ...(call.asRule ? { byRule: true } : {}) });
  await recountTotals(call, app, sheet, null, { data: after, parent });
  await recountBalances(call, app, sheet, after);
  if (!call.restoring && !opts.history) await runRules(call, { kind: "created", app, sheet, row: id }, WRITERS);
  return id;
}

// The columns an import left empty on this row that someone still has to fill in (build-waits.ts).
async function importGaps(call: Call, id: string): Promise<string[]> {
  const gaps = await call.tx.unsafe<{ until_column: string }[]>(`select distinct until_column from ${q(call.setup.schema)}.waits where row_id = $1 and rule = 'import' and cleared_at is null and until_column is not null`, [id]);
  return gaps.map((g) => g.until_column);
}

async function change(call: Call, app: LoadedApp, sheet: Sheet, id: string, before: Stored, values: Record<string, unknown>, allowStep = false, history = false) {
  if (ledgerOf(sheet) || datedOf(sheet)) {
    await must(call, app, sheet, "see", before.data, before.parent);
    refuseChange(sheet);
    refuseInForce(call, sheet, before.data);
  }
  await must(call, app, sheet, "edit", before.data, before.parent);
  // Columns an import left for someone to fill may stay empty through other changes until they're filled (4c).
  const missing = await importGaps(call, id);
  const checked = checkValues(sheet, values, { existing: before.data, creatorId: call.asRule ? null : call.ctx.person, today: call.setup.today, allowStep, missing });
  if (!checked.ok) throw new KernelError(checked.errors[0]!, checked.errors);
  const changed = sheet.columns.filter((c) => c.type !== "computed" && JSON.stringify(before.data[c.id] ?? null) !== JSON.stringify(checked.data[c.id] ?? null));
  if (!changed.length) return;
  await checkRefs(call, app, sheet, checked.data, changed.map((c) => c.id), id);
  await checkPlace(call, app, sheet, id, checked.data);
  await checkFrom(call, app, sheet, checked.data, id);
  // The row must still be theirs after the change.
  await must(call, app, sheet, "edit", checked.data, before.parent, undefined, true);
  await save(call, app, sheet, id, before, checked.data, "change", true, history);
}

// As Bike 1 moves a row: forward to the next step, back one, or to an exit from anywhere (allowedMoves), with the
// step's own say over who moves rows out of it and into it.
async function move(call: Call, app: LoadedApp, sheet: Sheet, id: string, before: Stored, stepId: string) {
  const column = stepColumn(sheet);
  if (!column) throw new KernelError(`${sheet.name} has no steps.`);
  const from = sheet.steps!.find((s) => s.id === before.data[column.id]);
  await must(call, app, sheet, "move_steps", before.data, before.parent, from?.id);
  const target = allowedMoves(sheet, before.data, call.setup.today).find((s) => s.id === stepId);
  const title = async () => (await titleOf(call, app, sheet, before.data)) || "This row";
  // A row waiting on someone else's decision stays where it is until they decide.
  if (!call.asRule) {
    const [deciding] = await call.tx.unsafe<{ person: string }[]>(
      `select person from ${q(call.setup.schema)}.waits where row_id = $1 and cleared_at is null and decision is not null and person <> $2 limit 1`,
      [id, call.ctx.person],
    );
    if (deciding) throw new KernelError(`${await title()} is waiting on ${call.setup.people.get(deciding.person)?.name ?? "someone"} to decide.`);
    // F16 build: a row a build brought in with required columns empty moves on once they are filled (4c's question,
    // build-waits.ts; Bike 1's rows.ts importGaps).
    const empty = (await importGaps(call, id)).map((g) => sheet.columns.find((c) => c.id === g)?.name).filter(Boolean);
    if (empty.length) throw new KernelError(`${await title()} needs ${empty.join(" and ")} filled in before it moves on.`);
    // An AI step's suggestion waits to be confirmed or changed first (8h, proposals.ts).
    const [suggested] = await call.tx.unsafe<{ column_id: string }[]>(`select column_id from ${q(call.setup.schema)}.proposals where row_id = $1 and status = 'waiting' limit 1`, [id]);
    if (suggested) throw new KernelError(`${await title()} has a suggested ${sheet.columns.find((c) => c.id === suggested.column_id)?.name ?? "value"} to confirm or change before it moves on.`);
  }
  const step = target && !call.asRule && stepAllows(from, target, submitterOf(sheet, before.data, before.createdBy), call.ctx.person);
  if (step && !step.ok)
    throw new KernelError(step.side === "in" ? `${await title()} is yours, so someone else moves it to ${target.name}.` : `Only the person who asked can move ${await title()} on from ${from?.name}.`);
  if (!target) {
    const name = sheet.steps!.find((s) => s.id === stepId)?.name;
    throw new KernelError(name ? `${await title()} can't move from ${from?.name} to ${name}.` : `${sheet.name} has no such step.`);
  }
  await save(call, app, sheet, id, before, { ...before.data, [column.id]: stepId }, "move", true);
}

// own: the person's own change of this row, which the database checks as theirs too (not a link emptied by a delete).
async function save(call: Call, app: LoadedApp, sheet: Sheet, id: string, before: Stored, data: Record<string, unknown>, op: "change" | "move", own = false, history = false) {
  const cleared = Object.fromEntries(sheet.columns.filter((c) => c.id in before.data && !(c.id in data)).map((c) => [c.id, null]));
  const put = () => update(call, app, sheet, id, { ...toColumns(sheet, { ...cleared, ...data }), __version: app.version, __updated_at: (call.ctx.now ?? new Date()).toISOString() });
  await (own ? asThePerson(call, put) : put());
  await setUntils(call, app, sheet, before.data, data);
  const after = await recompute(call, app, sheet, id, datedOf(sheet) ? (await load(call, app, sheet, id)).data : data);
  if (same(before.data, after)) return;
  await checkAllocation(call, app, sheet, id, after);
  await checkLimits(call, app, sheet, id, after);
  call.changes.push({ app: app.key, sheet: sheet.id, row: id, op, before: before.data, after, ...(call.asRule ? { byRule: true } : {}) });
  await recountTotals(call, app, sheet, { data: before.data, parent: before.parent }, { data: after, parent: before.parent });
  if (call.restoring || history) return;
  await endWaits(call, sheet, id, before.data, after);
  const col = stepColumn(sheet);
  const changed = sheet.columns.filter((c) => c.type !== "computed" && JSON.stringify(before.data[c.id] ?? null) !== JSON.stringify(after[c.id] ?? null)).map((c) => c.id);
  if (op === "move" && col) await runRules(call, { kind: "moved", app, sheet, row: id, to: after[col.id] as string }, WRITERS);
  // A move changes the step column too, so a rule on its change runs ("when a deal's Stage changes, set Stage date to
  // today" never ran when the deal moved).
  if (changed.length) await runRules(call, { kind: "updated", app, sheet, row: id, changed }, WRITERS);
}

// The writes rules make, through the same steps.
export const WRITERS: Writers = {
  // A rule that starts a row at a step (a deal "at Target") starts it there, as an import does.
  add: (call, app, sheet, values) => add(call, app, sheet, values, null, { allowStep: true }),
  change: async (call, app, sheet, id, values) => change(call, app, sheet, id, await load(call, app, sheet, id, true), values),
  move: async (call, app, sheet, id, to) => move(call, app, sheet, id, await load(call, app, sheet, id, true), to),
};

// A row goes with what can't be without it: its lines, and rows of the same app that link to it (unless they only
// pick it from a list). A pick, or a link from another app, is emptied. Every one of them is in the change set.
async function remove(call: Call, app: LoadedApp, sheet: Sheet, id: string, before: Stored) {
  const going = call.going;
  if (ledgerOf(sheet) || datedOf(sheet)) {
    await must(call, app, sheet, "see", before.data, before.parent);
    if (ledgerOf(sheet)) throw new KernelError(onlyAdded(sheet));
    refuseInForce(call, sheet, before.data);
  }
  // A line goes as an edit of its document.
  await must(call, app, sheet, sheet.kind === "lines" ? "edit" : "delete", before.data, before.parent);
  await checkNothingUnder(call, app, sheet, id, before.data, call.deleting);
  // Rows on their way out in this call (this one included) aren't gone through again: a row linking to itself, or
  // two rows linking to each other, would go round for ever.
  if (going.has(id)) return;
  going.add(id);
  const target = tableName(app.key, sheet.id);
  for (const t of call.setup.tables.values()) {
    for (const c of t.columns) {
      if (c.references?.table !== target) continue;
      const otherApp = appOf(call.setup, t.app);
      const otherSheet = sheetOf(otherApp, t.sheet);
      const hits = await call.tx.unsafe<{ __id: string }[]>(`select __id from ${tableOf(call.setup, otherApp, otherSheet)} where ${q(c.name)} = $1 order by __seq`, [id]);
      if (datedOf(otherSheet) && c.references.onDelete === "cascade") {
        for (const h of hits)
          if (started(otherSheet, (await load(call, otherApp, otherSheet, h.__id)).data, call.setup.today))
            throw new KernelError(`${(await titleOf(call, app, sheet, before.data)) || "This row"} has ${otherSheet.row?.many ?? otherSheet.name.toLowerCase()} already in force, so it can't be deleted.`);
      }
      if (hits.length && ledgerOf(otherSheet) && c.name !== ledgerOf(otherSheet)!.reverses)
        throw new KernelError(`${(await titleOf(call, app, sheet, before.data)) || "This row"} has ${otherSheet.row?.many ?? "entries"}, which are only added, so it can't be deleted.`);
      for (const h of hits) {
        if (going.has(h.__id)) continue;
        const row = await load(call, otherApp, otherSheet, h.__id);
        if (c.references.onDelete === "cascade") await removeQuietly(call, otherApp, otherSheet, h.__id, row);
        else {
          const emptied = { ...row.data };
          delete emptied[c.name];
          await save(call, otherApp, otherSheet, h.__id, row, emptied, "change");
        }
      }
    }
  }
  await asThePerson(call, () => call.tx.unsafe(`delete from ${tableOf(call.setup, app, sheet)} where __id = $1`, [id]));
  await setUntils(call, app, sheet, before.data);
  call.changes.push({ app: app.key, sheet: sheet.id, row: id, parent: before.parent, op: "delete", before: before.data, after: null, ...(call.asRule ? { byRule: true } : {}) });
  await recountTotals(call, app, sheet, { data: before.data, parent: before.parent }, null);
}

// What goes with a deleted row is covered by the permission to delete that row.
async function removeQuietly(call: Call, app: LoadedApp, sheet: Sheet, id: string, before: Stored) {
  const saved = call.roles.get(app.id);
  const wide = call.wide;
  call.roles.set(app.id, [{ id: "_with", name: "", members: { kind: "everyone" }, can: ["delete", "edit"], scope: "all" }]);
  call.wide = true;
  try {
    await remove(call, app, sheet, id, before);
  } finally {
    call.wide = wide;
    if (saved) call.roles.set(app.id, saved);
    else call.roles.delete(app.id);
  }
}

// An import: rows from a file or an agent, in one change set, all or nothing, at their steps. match names a unique
// question: a row whose value is already on a row of the sheet (case and the spaces around it aside), or on a row
// earlier in the same import, changes that row instead of adding a second. A refusal names the row it came from.
// id: a row of this sheet to change instead of adding one (an agent fixing many rows in one call).
export type ImportRow = { values: Record<string, unknown>; missing?: string[]; id?: string };
export type Imported = Written & { added: number; updated: number };

export async function importRows(sql: postgres.Sql, ctx: Ctx, app: string, sheetId: string, input: ImportRow[], opts: { match?: string } = {}): Promise<Imported> {
  return sql.begin((tx) => importIn(tx, ctx, app, sheetId, input, opts));
}

export async function importIn(tx: postgres.TransactionSql, ctx: Ctx, app: string, sheetId: string, input: ImportRow[], opts: { match?: string; history?: boolean } = {}): Promise<Imported> {
  {
    const call: Call = { tx, setup: await loadSetup(tx, ctx.company, ctx.today), ctx: { ...ctx, way: "import" }, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
    const a = appOf(call.setup, app);
    const sheet = sheetOf(a, sheetId);
    const key = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().toLowerCase() : null);
    const matched = new Map<string, string>();
    if (opts.match) {
      const col = sheet.columns.find((c) => c.id === opts.match);
      if (!col?.unique) throw new KernelError(`${col?.name ?? "That question"} isn't kept unique, so rows can't be matched on it. Keep it unique in Customize first.`);
      for (const r of await tx.unsafe<{ __id: string; v: string | null }[]>(`select __id, ${q(col.id)}::text as v from ${tableOf(call.setup, a, sheet)} order by __seq`)) {
        const k = key(r.v);
        if (k && !matched.has(k)) matched.set(k, r.__id);
      }
    }
    const rows: string[] = [];
    let updated = 0;
    for (const [i, r] of input.entries()) {
      try {
        const k = opts.match ? key(r.values[opts.match]) : null;
        const twin = r.id ?? (k ? matched.get(k) : undefined);
        if (twin) {
          await change(call, a, sheet, twin, await load(call, a, sheet, twin, true), r.values, true);
          rows.push(twin);
          updated++;
          continue;
        }
        const id = await add(call, a, sheet, r.values, null, { allowStep: true, missing: r.missing ?? [], history: opts.history });
        rows.push(id);
        if (k) matched.set(k, id);
      } catch (e) {
        if (e instanceof KernelError) throw new KernelError(`Row ${i + 1}: ${e.message}`, e.errors.map((p) => `Row ${i + 1}: ${p}`));
        throw e;
      }
    }
    const changeSet = await record(call, null);
    return { changeSet, rows, changes: call.changes, added: rows.length - updated, updated };
  }
}

// Links a build's rows to each other after they came in (links from an export's ids): each row's empty link questions
// filled, checked and recorded as one change set, starting no rules, as the rows themselves came in (history).
export async function linkIn(tx: postgres.TransactionSql, ctx: Ctx, updates: { app: string; sheet: string; row: string; values: Record<string, unknown> }[]): Promise<{ changeSet: string; rows: number }> {
  const call: Call = { tx, setup: await loadSetup(tx, ctx.company, ctx.today), ctx: { ...ctx, way: "import" }, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
  for (const u of updates) {
    const a = appOf(call.setup, u.app);
    const sheet = sheetOf(a, u.sheet);
    const before = await load(call, a, sheet, u.row, true);
    const empty = Object.fromEntries(Object.entries(u.values).filter(([c]) => isEmptyValue(before.data[c])));
    if (Object.keys(empty).length) await change(call, a, sheet, u.row, before, empty, true, true);
  }
  return { changeSet: await record(call, null), rows: updates.length };
}

// A ledger's entry reversed: an equal and opposite entry pointing back to it, once. Whoever may add an entry may
// reverse one.
async function reverse(call: Call, app: LoadedApp, sheet: Sheet, id: string, entry: Stored): Promise<string> {
  await must(call, app, sheet, "see", entry.data, entry.parent);
  if (!ledgerOf(sheet)) throw new KernelError(`${sheet.name} isn't a ledger, so its rows aren't reversed.`);
  await must(call, app, sheet, "add", entry.data, entry.parent, undefined, true);
  const values = await reversingValues(call, app, sheet, { id, data: entry.data }, await titleOf(call, app, sheet, entry.data));
  return add(call, app, sheet, values, null, { kernel: true });
}

// A decision a rule asked of this person (Waiting on me): the row's decision column is set with the rule's authority,
// whatever the person's role, the wait ends, and the rules that watch the column run.
async function decide(call: Call, app: LoadedApp, sheet: Sheet, id: string, row: Stored, choice: "approve" | "decline"): Promise<string> {
  const s = q(call.setup.schema);
  const [wait] = await call.tx.unsafe<{ id: string; decision: { column: string; approve: string; decline: string } | null }[]>(
    `select id, decision from ${s}.waits where row_id = $1 and person = $2 and cleared_at is null order by decision is null, created_at limit 1 for update`,
    [id, call.ctx.person],
  );
  if (!wait) throw new KernelError("That isn't waiting on you.");
  if (!wait.decision) throw new KernelError("That doesn't ask for a decision.");
  const option = wait.decision[choice];
  await call.tx.unsafe(`update ${s}.waits set cleared_at = now(), decided = $2, decided_by = $3 where id = $1`, [wait.id, option, call.ctx.person]);
  const was = call.asRule;
  call.asRule = true;
  try {
    await change(call, app, sheet, id, row, { [wait.decision.column]: option });
  } finally {
    call.asRule = was;
  }
  return id;
}

// A default that reads a linked row ("the opening's hiring manager"), filled when the row is added, before its
// access is checked, so a manager can add to their own opening. With no linked row it stays empty, and a required one
// is refused in plain words.
async function fillLinkedDefaults(call: Call, app: LoadedApp, sheet: Sheet, data: Record<string, unknown>, missing?: string[]) {
  for (const c of sheet.columns) {
    if (!readsOtherRowsDefault(c) || !isEmptyValue(data[c.id]) || c.default?.kind !== "expr") continue;
    const v = await evaluateOn(call, app, sheet, null, data, c.default.expr);
    const r = isEmptyValue(v) ? null : checkValue(c, v, sheet);
    if (r?.ok && !isEmptyValue(r.value)) data[c.id] = r.value;
    else if (c.required && !missing?.includes(c.id) && shown(c, data, call.setup.today)) throw new KernelError(`${c.name} is needed.`);
  }
}

// What a row points at must be there: a person in People, a file the person may open, a linked row the person can see (in the sheet the link
// names), and a unique question's value not on another row (case and the spaces around it aside).
async function checkRefs(call: Call, app: LoadedApp, sheet: Sheet, data: Record<string, unknown>, changed: string[], self: string | null) {
  const errors: string[] = [];
  for (const id of changed) {
    const c = sheet.columns.find((col) => col.id === id);
    const v = data[id];
    if (!c || typeof v !== "string") continue;
    if (c.unique && v.trim()) {
      const twin = await call.tx.unsafe(`select 1 from ${tableOf(call.setup, app, sheet)} where lower(btrim(${q(c.id)})) = $1${self ? " and __id <> $2" : ""} limit 1`, self ? [v.trim().toLowerCase(), self] : [v.trim().toLowerCase()]);
      if (twin.length) errors.push(`${c.name} must be unique: another ${sheet.row?.one ?? "row"} already has “${v.trim()}”.`);
    }
    if (c.type === "person" && !call.setup.people.has(v)) errors.push(`${c.name} must be someone in People.`);
    // A file must be an upload the person may open: their own, or one a row they can see holds. A rule acts as above.
    if (c.type === "file" && !call.asRule && !(await mayOpen(call, v))) errors.push(`${c.name} must be a file you can open.`);
    if (c.type === "link" && c.link) {
      const targetApp = c.link.capability ? call.setup.apps.find((a) => a.id === c.link!.capability || `@app:${a.key}` === c.link!.capability) : app;
      const targetSheet = targetApp?.file.sheets.find((s) => s.id === c.link!.sheet);
      const row = targetApp && targetSheet ? await tryLoad(call, targetApp, targetSheet, v) : null;
      let ok = !!row;
      // A rule acts with its own authority (as Bike 1's rows.ts): the linked row must be there, seen or not.
      if (row && targetApp && targetSheet && !call.asRule) {
        let roles = call.roles.get(targetApp.id);
        if (!roles) call.roles.set(targetApp.id, (roles = await rolesOf(call.tx, call.setup, targetApp, call.ctx.person)));
        ok = await allows(call.tx, call.setup, targetApp, roles, call.ctx.person, "see", { sheet: targetSheet, data: row.data, parent: row.parent });
      }
      if (!ok) errors.push(`${c.name} must be a row you can see.`);
    }
  }
  if (errors.length) throw new KernelError(errors[0]!, errors);
}

async function insert(call: Call, app: LoadedApp, sheet: Sheet, cols: Record<string, unknown>) {
  const keys = Object.keys(cols);
  await call.tx.unsafe(`insert into ${tableOf(call.setup, app, sheet)} (${keys.map(q).join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")})`, keys.map((k) => cols[k] as never));
}

async function update(call: Call, app: LoadedApp, sheet: Sheet, id: string, cols: Record<string, unknown>) {
  const keys = Object.keys(cols);
  if (!keys.length) return;
  await call.tx.unsafe(`update ${tableOf(call.setup, app, sheet)} set ${keys.map((k, i) => `${q(k)} = $${i + 2}`).join(", ")} where __id = $1`, [id, ...keys.map((k) => cols[k] as never)]);
}

// The row's stored computed columns, worked out from its values and the rows that count toward it.
export async function recompute(call: Call, app: LoadedApp, sheet: Sheet, id: string, data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const computed = computedInOrder(sheet).filter((c) => isStored(sheet, c));
  if (!computed.length) return data;
  const out = { ...data };
  const env = await envFor(call, app, sheet, id, out, computed.map((c) => c.expr!));
  for (const c of computed) {
    const v = evaluate(c.expr!, env);
    if (v === null || v === undefined || (typeof v === "number" && !Number.isFinite(v))) delete out[c.id];
    else out[c.id] = c.result === "money" || c.result === "days" ? Math.round(Number(v)) : v;
  }
  const changed = computed.filter((c) => out[c.id] !== data[c.id]);
  if (changed.length) await update(call, app, sheet, id, toColumns(sheet, Object.fromEntries(changed.map((c) => [c.id, out[c.id] ?? null]))));
  return out;
}

// After an entry is added to a ledger: the rows showing its account's balance are worked out again in the same
// write, then the totals that count them.
async function recountBalances(call: Call, app: LoadedApp, ledger: Sheet, data: Record<string, unknown>) {
  const account = ledgerOf(ledger) ? accountOf(ledger, data) : null;
  if (!account) return;
  for (const { sheet, id } of await balanceReaders(call, app, ledger, account)) {
    const row = await load(call, app, sheet, id, true);
    const now = await recompute(call, app, sheet, id, row.data);
    if (!same(row.data, now)) await checkLimits(call, app, sheet, id, now);
    if (!same(row.data, now)) await recountTotals(call, app, sheet, { data: row.data, parent: row.parent }, { data: now, parent: row.parent });
  }
}

// Totals elsewhere that count this sheet's rows (a document's lines, rows that link to a row): the rows they belong
// to, before and after, are worked out again.
async function recountTotals(call: Call, app: LoadedApp, sheet: Sheet, before: { data: Record<string, unknown>; parent: string | null } | null, after: { data: Record<string, unknown>; parent: string | null } | null, depth = 0) {
  if (depth > LIMITS.treeDepth + 3) return;
  for (const target of call.setup.apps) {
    for (const ts of target.file.sheets) {
      for (const c of ts.columns) {
        if (!isStored(ts, c)) continue;
        for (const n of walk(c.expr!)) {
          if (!isSumOf(n)) continue;
          const s = n.sumOf;
          const fromApp = s.capability ? s.capability.replace(/^@app:/, "") : target.id;
          if (s.sheet !== sheet.id || (fromApp !== app.id && fromApp !== app.key)) continue;
          const ids = new Set<string>();
          for (const side of [before, after]) {
            const v = side ? (s.by ? side.data[s.by] : side.parent) : null;
            if (typeof v === "string") ids.add(v);
          }
          for (const rowId of ids) {
            // A row on its way out in this call isn't worked out again: its lines going first mustn't make it fail.
            if (call.going.has(rowId)) continue;
            const [r] = await call.tx.unsafe(`select * from ${tableOf(call.setup, target, ts)} where __id = $1`, [rowId]);
            if (!r) continue;
            // A total that changes moves the totals that count it in turn (a cost centre's, up its tree).
            const was = fromColumns(ts, r);
            const now = await recompute(call, target, ts, rowId, was);
            const parent = (r.__parent as string | null) ?? null;
            if (!same(was, now) && !call.restoring) await checkLimits(call, target, ts, rowId, now);
            if (!same(was, now)) await recountTotals(call, target, ts, { data: was, parent }, { data: now, parent }, depth + 1);
          }
        }
      }
    }
  }
}

const same = (a: Record<string, unknown> | null, b: Record<string, unknown> | null) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = (o: Record<string, unknown> | null) => (o ? Object.fromEntries(Object.entries(o).sort(([x], [y]) => x.localeCompare(y))) : null);

// Open pages update live (F7): once the change set commits, Postgres tells every service listening which sheets it
// changed (live.ts). Only where, never the values: a page reads them again with its person's access.
async function announce(call: Call, changeSet: string) {
  const sheets = [...new Set(call.changes.map((c) => `${c.app}/${c.sheet}`))];
  if (!sheets.length) return;
  await call.tx.unsafe(`select pg_notify('bike_changes', $1)`, [JSON.stringify({ company: call.ctx.company, changeSet, sheets })]);
}

export async function record(call: Call, undoes: string | null): Promise<string> {
  const id = call.ctx.newId?.() ?? randomUUID();
  const s = q(call.setup.schema);
  await call.tx.unsafe(`insert into ${s}.change_sets (id, at, who, agent, way, undoes) values ($1, $2, $3, $4, $5, $6)`, [id, (call.ctx.now ?? new Date()).toISOString(), call.ctx.person === SYSTEM_ID ? null : call.ctx.person, call.ctx.agent ?? null, call.ctx.way, undoes]);
  let n = 0;
  for (const c of call.changes)
    await call.tx.unsafe(`insert into ${s}.changes (change_set, n, app, sheet, row_id, parent, op, before, after, by_rule) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`, [id, ++n, c.app, c.sheet, c.row, c.parent ?? null, c.op, c.before ? call.tx.json(c.before as never) : null, c.after ? call.tx.json(c.after as never) : null, !!c.byRule]);
  await announce(call, id);
  n = 0;
  for (const r of call.runs)
    await call.tx.unsafe(`insert into ${s}.rule_runs (change_set, n, app, rule, row_id, on_date, did, stopped) values ($1, $2, $3, $4, $5, $6, $7, $8)`, [id, ++n, r.app, r.rule, r.row, r.on ?? null, r.did.join("; ") || (r.on ? "nothing to add" : "nothing to change"), r.stopped]);
  return id;
}

// Puts back what a change set did, newest change first, as a new change set that points at it. Only the person who
// made it, or an admin; and only while every row is as that change set left it, so nothing done since is undone by
// surprise.
export async function undo(sql: postgres.Sql, ctx: Ctx, changeSet: string): Promise<Written> {
  return building(sql).begin(async (tx) => {
    const setup = await loadSetup(tx, ctx.company, ctx.today);
    const s = q(setup.schema);
    const [set] = await tx.unsafe<{ who: string | null }[]>(`select who from ${s}.change_sets where id = $1`, [changeSet]);
    if (!set) throw new KernelError("That change isn't in the record.");
    if (set.who !== ctx.person && !setup.people.get(ctx.person)?.admin) throw new KernelError("Only the person who made a change, or an admin, can undo it.");
    const [done] = await tx.unsafe(`select 1 from ${s}.change_sets where undoes = $1`, [changeSet]);
    if (done) throw new KernelError("That change has already been undone.");
    // Deleting an app can't be undone (delete-app.ts; its dialog says so).
    const [gone] = await tx.unsafe(`select 1 from ${s}.apps where removed_by = $1`, [changeSet]);
    if (gone) throw new KernelError("Deleting an app can't be undone.");
    const changes = await tx.unsafe<{ app: string; sheet: string; row_id: string; parent: string | null; op: Change["op"]; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[]>(
      `select app, sheet, row_id, parent, op, before, after from ${s}.changes where change_set = $1 order by n desc`,
      [changeSet],
    );
    const call: Call = { tx, setup, ctx, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), restoring: true, ...notRunning() };
    for (const c of changes) {
      const app = appOf(setup, c.app);
      const sheet = sheetOf(app, c.sheet);
      const [r] = await tx.unsafe(`select * from ${tableOf(setup, app, sheet)} where __id = $1`, [c.row_id]);
      const now = r ? fromColumns(sheet, r) : null;
      if (!same(now, c.after)) throw new KernelError(`A ${sheet.row?.one ?? "row"} in ${sheet.name} has changed since, so this can't be undone without undoing that first.`);
      if (c.op === "add") {
        await tx.unsafe(`delete from ${tableOf(setup, app, sheet)} where __id = $1`, [c.row_id]);
        call.changes.push({ app: c.app, sheet: c.sheet, row: c.row_id, parent: c.parent, op: "delete", before: c.after, after: null });
        await recountTotals(call, app, sheet, { data: c.after!, parent: c.parent }, null);
      } else if (c.op === "delete") {
        const parent = c.parent;
        await insert(call, app, sheet, { ...toColumns(sheet, c.before!), __id: c.row_id, __version: app.version, ...(parent ? { __parent: parent } : {}) });
        call.changes.push({ app: c.app, sheet: c.sheet, row: c.row_id, parent, op: "add", before: null, after: c.before });
        await recountTotals(call, app, sheet, null, { data: c.before!, parent });
      } else {
        const cleared = Object.fromEntries(sheet.columns.filter((col) => col.id in (c.after ?? {}) && !(col.id in (c.before ?? {}))).map((col) => [col.id, null]));
        await update(call, app, sheet, c.row_id, toColumns(sheet, { ...cleared, ...c.before }));
        call.changes.push({ app: c.app, sheet: c.sheet, row: c.row_id, op: c.op, before: c.after, after: c.before });
        await recountTotals(call, app, sheet, { data: c.after!, parent: (r?.__parent as string) ?? null }, { data: c.before!, parent: (r?.__parent as string) ?? null });
      }
      await setUntils(call, app, sheet, c.before, c.after);
    }
    const id = await record(call, changeSet);
    await undoVersions(tx, ctx, changeSet, id);
    return { changeSet: id, rows: changes.map((c) => c.row_id), changes: call.changes };
  });
}
