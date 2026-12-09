// A Customize change (screens 6c–6j), from Bike 1's server/kernel/customize/apply.ts, over real tables. Previewed
// by running it for real inside a transaction that is rolled back, so the preview meets every check Apply will; then
// applied as one change set: a new version of each app, its tables changed, any data it moves, and an entry that
// says so. Undoing that change set puts the earlier versions back. Admins only; nothing is live until Apply.
import type postgres from "postgres";
import type { CapabilityFile, Sheet } from "../../appfile/file.ts";
import { booksProblems, changedRules } from "../../books/drafts.ts";
import { dayIn } from "../../lib/format.ts";
import { sameJson } from "../../lib/same-json.ts";
import { schemaFor } from "../../tables/apply.ts";
import { compileCompany, tableName, type TableSpec } from "../../tables/compile.ts";
import { ChangeRefused, q } from "../../tables/ddl.ts";
import { notRunning, type Call, type Ctx } from "../call.ts";
import { installAppsIn, KernelError } from "../company.ts";
import { logEvent } from "../events.ts";
import { companyRuleSet } from "../rule-set.ts";
import { loadSetup, tableOf } from "../setup.ts";
import { stepColumn } from "../steps.ts";
import { record, recompute } from "../write.ts";
import { fromColumns } from "../setup.ts";
import { isStored } from "../../tables/compile.ts";
import { building } from "../../tenancy.ts";
import { applyChanges, ChangeError, type Change } from "./changes.ts";
import { checkCustomize, sheetKey, stepKey } from "./check.ts";
import { movesOf, type Move } from "./link-instead.ts";
import { applyMoves, planMove, type MovePlan, type World } from "./move.ts";
import { impactOf, type Impact } from "./impact.ts";
import { accessLines } from "./sheet-access.ts";

export type Edit = { before: CapabilityFile; after: CapabilityFile; changes: string[] };
export type Edits = ReadonlyMap<string, Edit>;
type Tx = postgres.TransactionSql;
type App = { id: string; key: string; version: number; file: CapabilityFile };

const S = (company: string) => q(schemaFor(company));
const count = async (tx: Tx, text: string, params: string[] = []) => Number((await tx.unsafe<{ k: number }[]>(text, params))[0]?.k ?? 0);
const plural = (n: number, s: Sheet) => `${n} ${n === 1 ? (s.row?.one ?? "row") : (s.row?.many ?? "rows")}`;

async function appsOf(tx: Tx, company: string): Promise<App[]> {
  return tx.unsafe<App[]>(`select a.id, a.key, a.version, v.file from ${S(company)}.apps a join ${S(company)}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`);
}

async function mustBeAdmin(tx: Tx, ctx: Ctx) {
  const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${S(ctx.company)}.people where id = $1`, [ctx.person]);
  if (!p?.admin) throw new KernelError("Only an admin can change how an app works.");
}

// One app's change, from the changes the AI (or an admin's own words, read by it) asked for. Plain words when a
// change names something that isn't there.
export async function editsFor(tx: Tx, company: string, appRef: string, changes: readonly Change[], words: string[] = []): Promise<{ app: App; edits: Edits }> {
  const app = (await appsOf(tx, company)).find((a) => a.id === appRef || a.key === appRef);
  if (!app) throw new KernelError("That app doesn't exist.");
  let after: CapabilityFile;
  try {
    after = applyChanges(app.file, changes);
  } catch (e) {
    if (e instanceof ChangeError) throw new KernelError(e.message);
    throw e;
  }
  return { app, edits: new Map([[app.id, { before: app.file, after, changes: words }]]) };
}

// N1: what today's rows say about a change. Sheets with no rows may change anything; on sheets with rows, a choice
// still in use can't go, a question made required can't be empty on any row, one kept unique can't have two rows
// sharing a value.
async function rowFacts(tx: Tx, company: string, apps: App[], edits: Edits): Promise<{ empty: Set<string>; problems: string[] }> {
  const empty = new Set<string>();
  const problems: string[] = [];
  for (const [id, e] of edits) {
    const app = apps.find((a) => a.id === id)!;
    for (const s of e.before.sheets) {
      const a = e.after.sheets.find((x) => x.id === s.id);
      if (!a) continue;
      const table = `${S(company)}.${q(tableName(app.key, s.id))}`;
      const n = await count(tx, `select count(*)::int as k from ${table}`);
      if (!n) {
        empty.add(sheetKey(id, s.id));
        continue;
      }
      for (const c of s.columns) {
        const ac = a.columns.find((x) => x.id === c.id);
        if (!ac || c.type === "money_range" || (c.type === "computed" && !isStored(s, c))) continue;
        const value = `${q(c.id)}::text`;
        for (const o of (c.options ?? []).filter((o) => ac.type === "choice" && !ac.options?.some((x) => x.id === o.id))) {
          const k = await count(tx, `select count(*)::int as k from ${table} where ${value} = $1`, [o.id]);
          if (k) problems.push(`${plural(k, s)} ${k === 1 ? "has" : "have"} “${o.name}” in ${c.name}, so it can't be removed while they do. Change ${k === 1 ? "that one" : "those"} first, or rename the choice.`);
        }
        if (!c.required && ac.required && !ac.default) {
          const k = await count(tx, `select count(*)::int as k from ${table} where coalesce(btrim(${value}), '') = ''`);
          if (k) problems.push(`${plural(k, s)} ${k === 1 ? "has" : "have"} no ${c.name}, so it can't be required yet. Fill ${k === 1 ? "it" : "them"} in first.`);
        }
        if (!c.unique && ac.unique) {
          const twice = await tx.unsafe<{ v: string; k: number }[]>(
            `select (array_agg(btrim(${value}) order by __seq))[1] as v, count(*)::int as k from ${table} where coalesce(btrim(${value}), '') <> '' group by lower(btrim(${value})) having count(*) > 1 order by min(__seq) limit 5`,
          );
          if (twice.length) problems.push(`${c.name} can't be kept unique yet: ${twice.map((t) => `${plural(t.k, s)} share “${t.v}”`).join(", ")}. Change or merge them first.`);
        }
      }
    }
  }
  return { empty, problems };
}

// Rows at each step of the apps being changed, for refusing a step's removal in plain words.
async function stepCounts(tx: Tx, company: string, apps: App[], edits: Edits): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const [id, e] of edits) {
    const app = apps.find((a) => a.id === id)!;
    for (const sheet of e.before.sheets) {
      const col = stepColumn(sheet);
      if (!col) continue;
      const counted = await tx.unsafe<{ step: string; n: number }[]>(`select ${q(col.id)} as step, count(*)::int as n from ${S(company)}.${q(tableName(app.key, sheet.id))} group by 1`);
      for (const c of counted) if (c.step) out.set(stepKey(id, sheet.id, c.step), c.n);
    }
  }
  return out;
}

// The kernel's checks on a change without showing or saving anything (the AI's retry loop asks this too).
// today: for the books' tax rates (a rule that drafts in Accounts); the company's own day when left out.
export async function customizeProblems(tx: Tx, company: string, edits: Edits, today?: string): Promise<string[]> {
  const apps = await appsOf(tx, company);
  const before = new Map(apps.map((a) => [a.id, a.file] as const));
  const after = new Map([...edits].map(([id, e]) => [id, e.after] as const));
  const people = new Set((await tx.unsafe<{ id: string }[]>(`select id from ${S(company)}.people`)).map((p) => p.id));
  const [saved] = await tx.unsafe<{ version: number; rules: never }[]>(`select version, rules from ${S(company)}.company_rules order by version desc limit 1`);
  const facts = await rowFacts(tx, company, apps, edits);
  const problems = [...facts.problems, ...checkCustomize(before, after, people, await stepCounts(tx, company, apps, edits), companyRuleSet(saved ?? null), facts.empty)];
  // A6: a rule new or changed here that drafts in the books, checked against the chart of accounts as it is now.
  const day = today ?? dayIn(new Date(), (await tx.unsafe<{ time_zone: string }[]>(`select time_zone from ${S(company)}.company`))[0]?.time_zone ?? "UTC");
  return [...problems, ...(await booksProblems(tx, company, changedRules(edits.values()), day))];
}

function worldOf(apps: App[], edits: Edits, company: string): World {
  const before = new Map(apps.map((a) => [a.id, a.file] as const));
  const after = new Map(before);
  for (const [id, e] of edits) after.set(id, e.after);
  return { before, after, keys: new Map(apps.map((a) => [a.id, a.key])), company };
}
const movesIn = (edits: Edits) => [...edits].flatMap(([id, e]) => movesOf(id, e.before, e.after));

// impact: what the change does to today's rows, from the kernel (null when the change has problems).
export type Preview = { problems: string[]; version: number; moves: MovePlan[]; access: string[]; impact: Impact | null; before: CapabilityFile; after: CapabilityFile };

class Rollback extends Error {}

// Admins only. The checks, the data it would move, who would see what differently, and the file as it will read.
// The change runs for real (tables, versions, moves) and is rolled back, so what it shows is what Apply will do.
export async function previewCustomize(sql: postgres.Sql, ctx: Ctx, appRef: string, changes: readonly Change[], words: string[] = []): Promise<Preview> {
  let out: Preview | null = null;
  await building(sql)
    .begin(async (tx) => {
      await mustBeAdmin(tx, ctx);
      const { app, edits } = await editsFor(tx, ctx.company, appRef, changes, words);
      const main = edits.get(app.id)!;
      const problems = await customizeProblems(tx, ctx.company, edits, ctx.today);
      const base = { version: app.version + 1, access: accessLines(main.before, main.after), before: main.before, after: main.after };
      if (problems.length) return void (out = { problems, moves: [], impact: null, ...base });
      const apps = await appsOf(tx, ctx.company);
      const setup = await loadSetup(tx, ctx.company, ctx.today);
      const impact = await impactOf({ tx, setup, ctx, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() }, app.id, main.before, main.after);
      const world = worldOf(apps, edits, ctx.company);
      const moves: MovePlan[] = [];
      for (const m of movesIn(edits)) moves.push(await planMove(tx, world, m));
      try {
        await tx.savepoint((sp) => run(sp as unknown as Tx, ctx, app.id, edits, apps, null));
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        if (!moves.some((m) => m.cantMap.length)) problems.push(...e.errors);
      }
      out = { problems, moves, impact, ...base };
      throw new Rollback();
    })
    .catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
  return out!;
}

// Installs the new versions, moves the data, fills new worked-out columns, and records the change set.
async function run(tx: Tx, ctx: Ctx, mainId: string, edits: Edits, apps: App[], chat: string | null, title: string | null = null): Promise<{ changeSet: string; versions: Map<string, number> }> {
  const world = worldOf(apps, edits, ctx.company);
  const order = [mainId, ...[...edits.keys()].filter((id) => id !== mainId)];
  const given = order.map((id) => ({ ...apps.find((a) => a.id === id)!, file: edits.get(id)!.after }));
  const at = ctx.now ?? new Date();
  await clearRetyped(tx, ctx.company, apps, given);
  const numbers = await installAppsIn(tx, ctx.company, given.map((a) => ({ key: a.key, id: a.id, file: a.file })), ctx.person, at).catch((e) => {
    throw e instanceof ChangeRefused ? new KernelError(e.message) : e;
  });
  const setup = await loadSetup(tx, ctx.company, ctx.today);
  const call: Call = { tx, setup, ctx, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
  const moved = await applyMoves(call, world, movesIn(edits) as Move[]);
  await fillNewComputed(call, edits);
  const changeSet = await record(call, null);
  const versions = new Map<string, number>();
  for (const [i, id] of order.entries()) {
    const from = apps.find((a) => a.id === id)!.version;
    versions.set(id, numbers[i]!);
    await tx.unsafe(`insert into ${S(ctx.company)}.app_changes (change_set, app, from_version, to_version) values ($1, $2, $3, $4)`, [changeSet, id, from, numbers[i]!]);
    await logEvent(tx, ctx.company, { at, who: ctx.person, agent: ctx.agent ?? null, app: id, event: "customize.saved", details: { version: numbers[i], changeSet, changes: edits.get(id)!.changes.join("; ") }, chat });
    const e = edits.get(id)!;
    for (const change of ruleChanges(e.before, e.after))
      await logEvent(tx, ctx.company, { at, who: ctx.person, agent: ctx.agent ?? null, app: id, event: "rule.saved", details: { version: numbers[i], ...change }, chat });
  }
  // Its tutorial card comes back for anyone whose steps this changes, named by the change (tutorial.ts).
  await tx.unsafe(`update ${S(ctx.company)}.apps set introduce = true, change_title = $2 where id = $1`, [mainId, title]);
  // Each data move its own entry, as Bike 1's changeset.moved: what became what, and how many rows.
  for (const p of moved) {
    const details =
      p.as === "text"
        ? { sheet: p.sheet, change: `${p.kept} → ${p.column}, as plain text`, written: p.linked.length, ...(p.empty ? { "left empty": p.empty } : {}) }
        : { sheet: p.sheet, change: `${p.kept} → ${p.column}, linked to ${p.target}`, linked: p.linked.length, ...(p.created.length ? { added: p.created.length } : {}), ...(p.empty ? { "left empty": p.empty } : {}) };
    await logEvent(tx, ctx.company, { at, who: ctx.person, agent: ctx.agent ?? null, app: p.capabilityId, event: "changeset.moved", details, chat });
  }
  return { changeSet, versions };
}

// What a new version does to the rules, as Bike 1's capabilities.ts says it: each one added, changed or removed, for
// its own rule.saved entry.
function ruleChanges(before: CapabilityFile, after: CapabilityFile): { rule: string; change: "added" | "changed" | "removed" }[] {
  const was = new Map(before.rules.map((r) => [r.id, r]));
  const now = new Set(after.rules.map((r) => r.id));
  return [
    ...after.rules.filter((r) => !was.has(r.id) || !sameJson(was.get(r.id), r)).map((r) => ({ rule: r.text, change: was.has(r.id) ? ("changed" as const) : ("added" as const) })),
    ...before.rules.filter((r) => !now.has(r.id)).map((r) => ({ rule: r.text, change: "removed" as const })),
  ];
}

// N1: on a sheet with no rows a question may change its type. Its column holds nothing, so it is dropped here and
// made again with its new type; on a sheet with rows the table refuses it (check.ts says why first).
async function clearRetyped(tx: Tx, company: string, apps: App[], given: App[]) {
  const next = compileCompany(apps.map((a) => given.find((g) => g.id === a.id) ?? a));
  const stored = new Map((await tx.unsafe<{ spec: TableSpec }[]>(`select spec from ${S(company)}.__tables`)).map((r) => [r.spec.name, r.spec]));
  for (const tb of next) {
    const was = stored.get(tb.name);
    if (!was) continue;
    const changed = was.columns.filter((c) => {
      const now = tb.columns.find((x) => x.name === c.name);
      return now && (now.sql !== c.sql || (now.references?.table ?? null) !== (c.references?.table ?? null));
    });
    if (!changed.length || (await count(tx, `select count(*)::int as k from ${S(company)}.${q(tb.name)}`))) continue;
    for (const c of changed) await tx.unsafe(`alter table ${S(company)}.${q(tb.name)} drop column ${q(c.name)}`);
    const spec = { ...was, columns: was.columns.filter((c) => !changed.includes(c)) };
    await tx.unsafe(`update ${S(company)}.__tables set spec = $2 where name = $1`, [tb.name, tx.json(spec as never)]);
  }
}

// A worked-out column new in this version is worked out on every row that's already there (Customize's Apply, and
// a plan's Also changes).
export async function fillNewComputed(call: Call, edits: ReadonlyMap<string, { before: CapabilityFile; after: CapabilityFile }>) {
  for (const [id, e] of edits) {
    const app = call.setup.apps.find((a) => a.id === id)!;
    for (const sheet of e.after.sheets) {
      const was = e.before.sheets.find((s) => s.id === sheet.id);
      if (!was) continue;
      const fresh = sheet.columns.filter((c) => isStored(sheet, c) && !(was.columns.some((x) => x.id === c.id && isStored(was, x) && sameJson(x.expr, c.expr))));
      if (!fresh.length) continue;
      for (const r of await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} order by __seq`)) await recompute(call, app, sheet, String(r.__id), fromColumns(sheet, r));
    }
  }
}

// Apply: each app as the preview saw it, checked again, then one change set with a new version of each.
export async function applyCustomize(sql: postgres.Sql, ctx: Ctx, appRef: string, changes: readonly Change[], opts: { basedOn: number; words?: string[]; chat?: string | null; title?: string | null }): Promise<{ changeSet: string; version: number }> {
  return building(sql).begin(async (tx) => {
    await mustBeAdmin(tx, ctx);
    const { app, edits } = await editsFor(tx, ctx.company, appRef, changes, opts.words ?? []);
    if (app.version !== opts.basedOn) throw new KernelError(`${app.file.name} has changed since this preview. Send your message again to see it as it is now.`);
    const problems = await customizeProblems(tx, ctx.company, edits, ctx.today);
    if (problems.length) throw new KernelError(problems[0]!, problems);
    const r = await run(tx, ctx, app.id, edits, await appsOf(tx, ctx.company), opts.chat ?? null, opts.title ?? null);
    return { changeSet: r.changeSet, version: r.versions.get(app.id)! };
  });
}

// When a change set made new app versions, undoing it installs the earlier ones again, as new versions, after its
// rows are put back. Called by undo, inside its transaction.
export async function undoVersions(tx: Tx, ctx: Ctx, changeSet: string, undoneBy: string): Promise<void> {
  const made = await tx.unsafe<{ app: string; from_version: number; to_version: number }[]>(`select app, from_version, to_version from ${S(ctx.company)}.app_changes where change_set = $1`, [changeSet]);
  if (!made.length) return;
  const apps = await appsOf(tx, ctx.company);
  const given: { key: string; id: string; file: CapabilityFile }[] = [];
  for (const m of made) {
    const app = apps.find((a) => a.id === m.app)!;
    if (app.version !== m.to_version) throw new KernelError(`${app.file.name} has changed since, so this can't be undone without undoing that first.`);
    const [v] = await tx.unsafe<{ file: CapabilityFile }[]>(`select file from ${S(ctx.company)}.app_versions where app = $1 and version = $2`, [m.app, m.from_version]);
    given.push({ key: app.key, id: app.id, file: v!.file });
  }
  const numbers = await installAppsIn(tx, ctx.company, given, ctx.person, ctx.now);
  for (const m of made) await dropUnused(tx, ctx.company, apps.find((a) => a.id === m.app)!, given.find((g) => g.id === m.app)!.file);
  for (const [i, g] of given.entries()) {
    const from = apps.find((a) => a.id === g.id)!.version;
    await tx.unsafe(`insert into ${S(ctx.company)}.app_changes (change_set, app, from_version, to_version) values ($1, $2, $3, $4)`, [undoneBy, g.id, from, numbers[i]!]);
  }
}

// After an undo: the tables and columns the undone version added hold nothing now, so they go, and a later change
// may add them again as new. One that still holds a value stays, kept from before.
async function dropUnused(tx: Tx, company: string, undone: App, back: CapabilityFile) {
  const specs = new Map((await tx.unsafe<{ spec: TableSpec }[]>(`select spec from ${S(company)}.__tables`)).map((r) => [r.spec.name, r.spec]));
  const drop = async (table: string, cols: string[]) => {
    const spec = specs.get(table)!;
    await tx.unsafe(`update ${S(company)}.__tables set spec = $2 where name = $1`, [table, tx.json({ ...spec, columns: spec.columns.filter((c) => !cols.includes(c.name)) } as never)]);
    for (const c of cols) await tx.unsafe(`alter table ${S(company)}.${q(table)} drop column ${q(c)}`);
  };
  for (const sheet of undone.file.sheets) {
    const table = tableName(undone.key, sheet.id);
    const spec = specs.get(table);
    if (!spec) continue;
    const was = back.sheets.find((x) => x.id === sheet.id);
    if (!was) {
      if (!(await count(tx, `select count(*)::int as k from ${S(company)}.${q(table)}`))) {
        await tx.unsafe(`drop table ${S(company)}.${q(table)} cascade`);
        await tx.unsafe(`delete from ${S(company)}.__tables where name = $1`, [table]);
      }
      continue;
    }
    const added = sheet.columns.filter((c) => !was.columns.some((x) => x.id === c.id)).map((c) => c.id);
    const cols = spec.columns.filter((c) => added.includes(c.from ?? c.name)).map((c) => c.name);
    const empty: string[] = [];
    for (const c of cols) if (!(await count(tx, `select count(*)::int as k from ${S(company)}.${q(table)} where ${q(c)} is not null`))) empty.push(c);
    if (empty.length) await drop(table, empty);
  }
}

// F16 · the import path: Apply inside a transaction the caller already holds, so a change made from a chat's button (S3's
// "Add “Personal” to Type") and its reply are written together. The same checks as applyCustomize.
export async function applyCustomizeIn(tx: Tx, ctx: Ctx, appRef: string, changes: readonly Change[], opts: { basedOn: number; words?: string[]; chat?: string | null; title?: string | null }): Promise<{ changeSet: string; version: number }> {
  await mustBeAdmin(tx, ctx);
  const { app, edits } = await editsFor(tx, ctx.company, appRef, changes, opts.words ?? []);
  if (app.version !== opts.basedOn) throw new KernelError(`${app.file.name} has changed since this preview. Send your message again to see it as it is now.`);
  const problems = await customizeProblems(tx, ctx.company, edits, ctx.today);
  if (problems.length) throw new KernelError(problems[0]!, problems);
  const r = await run(tx, ctx, app.id, edits, await appsOf(tx, ctx.company), opts.chat ?? null, opts.title ?? null);
  return { changeSet: r.changeSet, version: r.versions.get(app.id)! };
}
