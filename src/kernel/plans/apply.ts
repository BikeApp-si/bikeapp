// Create (5h, 5j) and Build all (4c): a checked plan applied, from Bike 1's kernel/changesets.ts applyPlan. All or
// nothing, in one transaction: the new app, a new version of each app its Also changes add to, the rows of any file
// that comes with it, and the typed columns an Also change turns into links (M27). Only an admin applies a plan, and
// only to apps they can see, each as the plan saw it and only added to.
import type postgres from "postgres";
import type { CapabilityFile } from "../../appfile/file.ts";
import { sameJson } from "../../lib/same-json.ts";
import { schemaFor } from "../../tables/apply.ts";
import { isStored } from "../../tables/compile.ts";
import { q } from "../../tables/ddl.ts";
import { notRunning, type Call, type Ctx } from "../call.ts";
import { installAppsIn, KernelError } from "../company.ts";
import { notAdditive } from "../customize/additive.ts";
import { fillNewComputed } from "../customize/apply.ts";
import { movesOf, type Move } from "../customize/link-instead.ts";
import { applyMoves } from "../customize/move.ts";
import { newId as idFrom } from "../customize/names.ts";
import { logEvent } from "../events.ts";
import { appsFor } from "../reads.ts";
import { fromColumns, loadSetup, tableOf } from "../setup.ts";
import { importIn, recompute, record, type ImportRow } from "../write.ts";
import type { CheckedPlan } from "./plan.ts";

export type Apply = {
  plan: CheckedPlan;
  newId: string;
  chatId: string | null;
  // What each Also change says, per app, for its Audit log entry ("Add a Billed step after Received").
  changes: Map<string, string[]>;
  // Files whose rows come in with it, in order (a build brings several, one sheet each).
  imports?: { sheetId: string; rows: ImportRow[]; fileName: string }[];
  source?: "plan" | "build";
  email?: boolean; // "I'll email you when it's ready" (5h); a build has no such email
};

const S = (company: string) => q(schemaFor(company));

// A short key for the new app's address and tables, from its name, unlike any other app's.
async function keyFor(tx: postgres.TransactionSql, company: string, name: string): Promise<string> {
  const taken = new Set((await tx.unsafe<{ key: string }[]>(`select key from ${S(company)}.apps`)).map((a) => a.key));
  const base = idFrom(name, new Set()).slice(0, 24).replace(/_+$/, "") || "app";
  return idFrom(base, taken);
}

export async function applyPlan(tx: postgres.TransactionSql, ctx: Ctx, a: Apply): Promise<{ app: string; key: string; changeSet: string }> {
  const at = ctx.now ?? new Date();
  const setup = await loadSetup(tx, ctx.company, ctx.today);
  const call: Call = { tx, setup, ctx, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
  if (!setup.people.get(ctx.person)?.admin) throw new KernelError("Only admins can do that.");
  const { plan } = a;
  if (plan.problems.length) throw new KernelError(plan.problems[0]!, plan.problems);
  if (plan.restructures.length) throw new KernelError("One change moves data in a way Bike can't do yet.");
  if (setup.apps.some((x) => x.id === a.newId)) throw new KernelError(`${plan.file.name} has already been created.`);

  // Each app it adds to: one the admin can see, as the plan saw it, and only added to.
  const visible = new Set((await appsFor(call)).map((x) => x.id));
  for (const [id, e] of plan.edited) {
    const now = setup.apps.find((x) => x.id === id);
    if (!now || !visible.has(id)) throw new KernelError("The plan changes an app you can't change.");
    if (!sameJson(now.file, e.before)) throw new KernelError(`${now.file.name} has changed since this plan was made. Reply to make the plan again.`);
    const taking = notAdditive(e.before, e.after);
    if (taking.length) throw new KernelError(taking[0]!, taking);
  }

  // Every file is checked against the others as this change leaves them, so one part may read what another adds.
  const key = await keyFor(tx, ctx.company, plan.file.name);
  const given = [
    ...[...plan.edited].map(([id, e]) => ({ key: setup.apps.find((x) => x.id === id)!.key, id, file: e.after })),
    { key, id: a.newId, file: plan.file },
  ];
  const numbers = await installAppsIn(tx, ctx.company, given, ctx.person, at);

  // A typed column an Also change turns into a link (M27): its rows are moved once everything is saved.
  const before = new Map<string, CapabilityFile>(setup.apps.map((x) => [x.id, x.file]));
  const after = new Map(before);
  for (const g of given) after.set(g.id, g.file);
  const moves = [...plan.edited].flatMap(([id, e]) => movesOf(id, e.before, e.after)) as Move[];
  const fresh = await loadSetup(tx, ctx.company, ctx.today);
  const work: Call = { tx, setup: fresh, ctx, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
  if (moves.length) await applyMoves(work, { before, after, keys: new Map([...setup.apps.map((x) => [x.id, x.key] as const), [a.newId, key]]), company: ctx.company }, moves);
  await fillNewComputed(work, plan.edited);
  // Rows a data move adds to the new app (Customers from the names typed on contracts) get their totals too.
  const made = fresh.apps.find((x) => x.id === a.newId)!;
  for (const sheet of made.file.sheets)
    if (moves.length && sheet.columns.some((c) => isStored(sheet, c)))
      for (const r of await tx.unsafe(`select * from ${tableOf(fresh, made, sheet)} order by __seq`)) await recompute(work, made, sheet, String(r.__id), fromColumns(sheet, r));

  // The change set: the rows a file brings come in as the import's own; with none, the change is the apps alone.
  let changeSet: string | null = null;
  // F16 build: a build's rows come in as they were in the old system, starting no rules (history).
  const imported: { fileName: string; rows: number; changeSet: string }[] = [];
  for (const im of a.imports ?? [])
    if (im.rows.length) {
      changeSet = (await importIn(tx, ctx, a.newId, im.sheetId, im.rows, { history: a.source === "build" })).changeSet;
      imported.push({ fileName: im.fileName, rows: im.rows.length, changeSet });
    }
  if (moves.length || !changeSet) changeSet = await record(work, null);

  for (const [i, g] of given.entries()) {
    const edited = plan.edited.get(g.id);
    if (edited) {
      const from = setup.apps.find((x) => x.id === g.id)!.version;
      await tx.unsafe(`insert into ${S(ctx.company)}.app_changes (change_set, app, from_version, to_version) values ($1, $2, $3, $4)`, [changeSet, g.id, from, numbers[i]!]);
      await logEvent(tx, ctx.company, { at, who: ctx.person, app: g.id, event: "changeset.applied", details: { version: numbers[i], changeSet, changes: (a.changes.get(g.id) ?? []).join("; "), source: a.source ?? "plan" }, chat: a.chatId });
    } else {
      await logEvent(tx, ctx.company, { at, who: ctx.person, app: g.id, event: "capability.created", details: { version: numbers[i], changeSet, name: plan.file.name, source: a.source ?? "plan" }, chat: a.chatId });
    }
  }
  // Each file's rows, as the Audit log's own entry pointing to the change set and the chat (Bike 1's import.done).
  for (const im of imported) await logEvent(tx, ctx.company, { at, who: ctx.person, app: a.newId, event: "import.done", details: { file: im.fileName, rows: im.rows, changeSet: im.changeSet }, chat: a.chatId });
  // "I'll email you when it's ready" (5h): sent once this commits.
  if (a.email !== false)
    await tx.unsafe(`insert into ${S(ctx.company)}.outbox (person, kind, payload, created_at) values ($1, 'ready', $2, $3)`, [ctx.person, tx.json({ app: key, appName: plan.file.name } as never), at.toISOString()]);
  return { app: a.newId, key, changeSet };
}
