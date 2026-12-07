// Add one for every row of … (Bike 1's for-each.ts, 0.7 S2): "a fee card for every student of 6 A". An admin picks
// rows in a sheet and a sheet to add to; each new row is worked out from its row, the same way every time:
//   - a link to the picked rows' sheet holds the row itself (the fee card's Student);
//   - a question of the same name and kind on the picked row is copied (Class, Section);
//   - every other question takes the one answer the admin gives for all of them, or its default, or stays empty.
// Previewed first: the rows to be added and each one that can't be, with why (added for real and rolled back). Apply
// adds them all, or none, through the one door, as one change set.
import type postgres from "postgres";
import { keptByKernel, type Column, type Sheet } from "../appfile/file.ts";
import { canAtAll, linkTarget, may, titleOf, type Call, type Ctx, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { fromColumns, tableOf, type LoadedApp } from "./setup.ts";
import { readCall } from "./waiting.ts";
import { writeIn, type Op } from "./write.ts";

export type ForEachInput = { rowIds: string[]; app: string; sheet: string; values: Data };
// column: an asked question, for the form that asks it once for all.
export type ForEachColumn = { id: string; name: string; how: "row" | "copied" | "asked"; from?: string; column?: Column };
type Picked = { app: LoadedApp; sheet: Sheet; rows: { id: string; data: Data }[] };

const askable = (sheet: Sheet, c: Column) => c.type !== "computed" && c.type !== "step" && !c.hintFor && !c.replacedBy && !keptByKernel(sheet, c.id);
const linksTo = (call: Call, app: LoadedApp, c: Column, to: { app: LoadedApp; sheet: Sheet }) => {
  const t = c.type === "link" ? linkTarget(call, app, c) : null;
  return !!t && t.app.id === to.app.id && t.sheet.id === to.sheet.id;
};
const sameKind = (call: Call, a: { app: LoadedApp; c: Column }, b: { app: LoadedApp; c: Column }) => {
  if (a.c.type !== b.c.type) return false;
  if (a.c.type !== "link") return true;
  const ta = linkTarget(call, a.app, a.c);
  const tb = linkTarget(call, b.app, b.c);
  return !!ta && !!tb && ta.app.id === tb.app.id && ta.sheet.id === tb.sheet.id;
};

// How each question of the sheet added to is answered, for rows of the source sheet.
export function forEachColumns(call: Call, target: { app: LoadedApp; sheet: Sheet }, source: { app: LoadedApp; sheet: Sheet }): ForEachColumn[] {
  return target.sheet.columns
    .filter((c) => askable(target.sheet, c))
    .map((c): ForEachColumn => {
      if (linksTo(call, target.app, c, source)) return { id: c.id, name: c.name, how: "row" };
      const same = source.sheet.columns.find((s) => s.name.trim().toLowerCase() === c.name.trim().toLowerCase() && sameKind(call, { app: source.app, c: s }, { app: target.app, c }));
      return same ? { id: c.id, name: c.name, how: "copied", from: same.name } : { id: c.id, name: c.name, how: "asked", column: c };
    });
}

const mustBeAdmin = (call: Call) => {
  if (!call.setup.people.get(call.ctx.person)?.admin) throw new KernelError("Only admins can do that.");
};

// The picked rows, as this admin may see them, all from one sheet, in the order they were picked.
async function picked(call: Call, rowIds: string[]): Promise<Picked> {
  if (!rowIds.length) throw new KernelError("Pick at least one row.");
  const found = new Map<string, { app: LoadedApp; sheet: Sheet; data: Data; parent: string | null }>();
  for (const app of call.setup.apps)
    for (const sheet of app.file.sheets)
      for (const r of await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} where __id = any($1::uuid[])`, [rowIds]))
        found.set(r.__id as string, { app, sheet, data: fromColumns(sheet, r), parent: (r.__parent as string | null) ?? null });
  if (found.size !== new Set(rowIds).size) throw new KernelError("One of those rows doesn't exist, or you can't see it.");
  const first = found.values().next().value!;
  if ([...found.values()].some((r) => r.app.id !== first.app.id || r.sheet.id !== first.sheet.id)) throw new KernelError("The rows picked must all be in one sheet.");
  for (const r of found.values()) if (!(await may(call, r.app, r.sheet, "see", r))) throw new KernelError("One of those rows doesn't exist, or you can't see it.");
  return { app: first.app, sheet: first.sheet, rows: rowIds.map((id) => ({ id, data: found.get(id)!.data })) };
}

async function setUp(call: Call, input: ForEachInput) {
  mustBeAdmin(call);
  const source = await picked(call, input.rowIds);
  const app = call.setup.apps.find((a) => a.id === input.app || a.key === input.app);
  const sheet = app?.file.sheets.find((s) => s.id === input.sheet);
  if (!app || !sheet || !(await canAtAll(call, app, sheet, "see"))) throw new KernelError("That app doesn't exist, or you can't see it.");
  if (sheet.kind === "lines") throw new KernelError(`${sheet.name} are added with their document.`);
  if (!(await canAtAll(call, app, sheet, "add"))) throw new KernelError(`You can't add to ${sheet.name}.`);
  const columns = forEachColumns(call, { app, sheet }, source);
  const opFor = (r: { id: string; data: Data }): Op => {
    const values: Data = {};
    for (const c of columns) {
      if (c.how === "row") values[c.id] = r.id;
      else if (c.how === "copied") values[c.id] = r.data[source.sheet.columns.find((s) => s.name === c.from)!.id] ?? null;
      else if (input.values[c.id] !== undefined && input.values[c.id] !== null && input.values[c.id] !== "") values[c.id] = input.values[c.id];
    }
    return { kind: "add", app: app.key, sheet: sheet.id, values };
  };
  return { source, app, sheet, columns, opFor };
}

type Setting = Awaited<ReturnType<typeof setUp>>;
const ROLLBACK = new Error("rolled back");

// Each row added in turn, kept while the others are tried (so a second of something unique shows), then all rolled
// back: the problem each one meets, or null.
async function tryEach(tx: postgres.TransactionSql, ctx: Ctx, s: Setting, call: Call) {
  const out: { id: string; title: string; problem: string | null }[] = [];
  await tx
    .savepoint(async (sp) => {
      for (const r of s.source.rows) {
        const title = await titleOf(call, s.source.app, s.source.sheet, r.data);
        try {
          await sp.savepoint((one) => writeIn(one, ctx, [s.opFor(r)]));
          out.push({ id: r.id, title, problem: null });
        } catch (e) {
          if (!(e instanceof KernelError)) throw e;
          out.push({ id: r.id, title, problem: e.errors[0] ?? e.message });
        }
      }
      throw ROLLBACK;
    })
    .catch((e) => (e === ROLLBACK ? undefined : Promise.reject(e)));
  return out;
}

export async function previewForEach(sql: postgres.Sql, ctx: Ctx, input: ForEachInput) {
  return sql.begin(async (tx) => {
    const call = await readCall(tx, ctx.company, ctx.person, ctx.today);
    const s = await setUp(call, input);
    const rows = await tryEach(tx, ctx, s, call);
    return { sheet: s.sheet.name, row: s.sheet.row ?? { one: "row", many: "rows" }, columns: s.columns, rows };
  });
}

// Adds one row for every picked row, all or none, as one change set.
export async function addForEach(sql: postgres.Sql, ctx: Ctx, input: ForEachInput) {
  return sql.begin(async (tx) => {
    const call = await readCall(tx, ctx.company, ctx.person, ctx.today);
    const s = await setUp(call, input);
    const bad = (await tryEach(tx, ctx, s, call)).find((r) => r.problem);
    if (bad) throw new KernelError(`Nothing was added: ${bad.title}: ${bad.problem}`);
    const w = await writeIn(tx, ctx, s.source.rows.map(s.opFor));
    return { ids: w.rows, changeSet: w.changeSet };
  });
}

// The sheets an admin may add one for every picked row to: those that link to the picked rows' sheet first.
export async function forEachTargets(sql: postgres.Sql, ctx: Ctx, rowIds: string[]) {
  return sql.begin(async (tx) => {
    const call = await readCall(tx, ctx.company, ctx.person, ctx.today);
    mustBeAdmin(call);
    const source = await picked(call, rowIds);
    const out: { app: string; appName: string; sheet: string; sheetName: string; links: boolean }[] = [];
    for (const app of call.setup.apps)
      for (const s of app.file.sheets) {
        if (s.kind === "lines" || (app.id === source.app.id && s.id === source.sheet.id) || !(await canAtAll(call, app, s, "add"))) continue;
        const links = s.columns.some((c) => linksTo(call, app, c, source));
        out.push({ app: app.key, appName: app.file.name, sheet: s.id, sheetName: s.name, links });
      }
    return out.sort((a, b) => Number(b.links) - Number(a.links) || a.appName.localeCompare(b.appName) || a.sheetName.localeCompare(b.sheetName));
  });
}
