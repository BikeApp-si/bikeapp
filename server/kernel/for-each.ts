import { and, inArray, isNull } from "drizzle-orm";
import { rows } from "@/db/schema";
import { accessTo } from "./access";
import { mustBeAdmin } from "./admin";
import { record } from "./audit";
import { AccessError, KernelError, startWork, type CurrentFile, type KernelCtx, type Work } from "./context";
import { flush, WRITERS } from "./rows";
import { keptByKernel, type Column, type Sheet } from "./schema/file";
import { atomic, type Tx } from "./tx";

// Add one for every row of … (0.7, S2): "a fee card for every student of 6 A". An admin picks rows in a sheet and a
// sheet to add to; the kernel works out each new row from its row, the same way every time:
//   - a link to the picked rows' sheet holds the row itself (the fee card's Student);
//   - a question of the same name and kind on the picked row is copied (Class, Section);
//   - every other question takes the one answer the admin gives for all of them, or its default, or stays empty.
// Previewed first: the rows to be added and each one that can't be, with why. Apply adds them all, or none, through
// the kernel's own write (checks, rules, Audit), with one Audit entry for the change.

type Data = Record<string, unknown>;
export type ForEachInput = { rowIds: string[]; capId: string; sheetId: string; values: Data };
// column: an asked question, for the form that asks it once for all.
export type ForEachColumn = { id: string; name: string; how: "row" | "copied" | "asked"; from?: string; column?: Column };

const askable = (sheet: Sheet, c: Column) => c.type !== "computed" && c.type !== "step" && !c.hintFor && !c.replacedBy && !keptByKernel(sheet, c.id);
const sameKind = (a: Column, b: Column) =>
  a.type === b.type && (a.type !== "link" || (a.link?.sheet === b.link?.sheet && (a.link?.capability ?? null) === (b.link?.capability ?? null)));

// How each question of the sheet added to is answered, for rows of the source sheet.
export function forEachColumns(target: { cap: CurrentFile; sheet: Sheet }, source: { cap: CurrentFile; sheet: Sheet }): ForEachColumn[] {
  return target.sheet.columns
    .filter((c) => askable(target.sheet, c))
    .map((c): ForEachColumn => {
      const linksToSource = c.type === "link" && c.link?.sheet === source.sheet.id && (c.link.capability ?? target.cap.id) === source.cap.id;
      if (linksToSource) return { id: c.id, name: c.name, how: "row" };
      const same = source.sheet.columns.find((s) => s.name.trim().toLowerCase() === c.name.trim().toLowerCase() && sameKind(s, c));
      return same ? { id: c.id, name: c.name, how: "copied", from: same.name } : { id: c.id, name: c.name, how: "asked", column: c };
    });
}

// The picked rows, as this admin may see them, all from one sheet.
async function picked(w: Work, rowIds: string[]) {
  if (!rowIds.length) throw new KernelError("Pick at least one row.");
  const found = await w.tx.select().from(rows).where(and(inArray(rows.id, rowIds), isNull(rows.deletedAt)));
  if (found.length !== new Set(rowIds).size) throw new AccessError("One of those rows doesn't exist, or you can't see it.");
  const first = found[0]!;
  if (found.some((r) => r.capabilityId !== first.capabilityId || r.sheetId !== first.sheetId)) throw new KernelError("The rows picked must all be in one sheet.");
  const access = await accessTo(w.tx, w.loaded, first.capabilityId, w.ctx.actor.id);
  const sheet = access?.cap.file.sheets.find((s) => s.id === first.sheetId);
  if (!access || !sheet) throw new AccessError("One of those rows doesn't exist, or you can't see it.");
  for (const r of found) if (!(await access.allows("see", { ...r, data: r.data as Data }))) throw new AccessError("One of those rows doesn't exist, or you can't see it.");
  // In the order they were picked, so the preview and the Audit entry read as the table did.
  const byId = new Map(found.map((r) => [r.id, r]));
  return { cap: access.cap, sheet, rows: rowIds.map((id) => byId.get(id)!) };
}

async function setUp(w: Work, input: ForEachInput) {
  await mustBeAdmin(w.tx, w.ctx);
  const source = await picked(w, input.rowIds);
  const access = await accessTo(w.tx, w.loaded, input.capId, w.ctx.actor.id);
  const sheet = access?.cap.file.sheets.find((s) => s.id === input.sheetId);
  if (!access || !sheet) throw new AccessError("That app doesn't exist, or you can't see it.");
  if (sheet.kind === "lines") throw new KernelError(`${sheet.name} are added with their document.`);
  if (!access.can("add", sheet.id)) throw new AccessError(`You can't add to ${sheet.name}.`);
  const columns = forEachColumns({ cap: access.cap, sheet }, source);
  const valuesFor = (r: { id: string; data: unknown }) => {
    const data = r.data as Data;
    const out: Data = {};
    for (const c of columns) {
      if (c.how === "row") out[c.id] = r.id;
      else if (c.how === "copied") {
        const from = source.sheet.columns.find((s) => s.name === c.from)!;
        out[c.id] = data[from.id] ?? null;
      } else if (input.values[c.id] !== undefined && input.values[c.id] !== null && input.values[c.id] !== "") out[c.id] = input.values[c.id];
    }
    return out;
  };
  return { source, cap: access.cap, sheet, columns, valuesFor };
}

const titleIn = (sheet: Sheet, data: Data, names: Map<string, string>) => {
  const v = data[sheet.titleColumn];
  return typeof v === "string" ? (names.get(v) ?? v) : String(v ?? "");
};

// The rows that would be added, and each one that can't be, with why: worked out by adding them inside a savepoint
// that is then rolled back. Nothing is kept.
export async function previewForEach(tx: Tx, ctx: KernelCtx, input: ForEachInput) {
  type Out = { sheet: string; row: { one: string; many: string }; columns: ForEachColumn[]; rows: { id: string; title: string; problem: string | null }[] };
  let out: Out | null = null;
  await tx
    .transaction(async (tx) => {
      const w = await startWork(tx, ctx);
      const s = await setUp(w, input);
      const names = new Map([...w.loaded.people.values()].map((p) => [p.id, p.name]));
      const list: Out["rows"] = [];
      for (const r of s.source.rows) {
        const title = titleIn(s.source.sheet, r.data as Data, names);
        try {
          await atomic(tx, (tx) => WRITERS.create({ ...w, tx }, s.cap.id, s.sheet.id, { values: s.valuesFor(r) }, { audit: false, quiet: true }));
          list.push({ id: r.id, title, problem: null });
        } catch (e) {
          if (!(e instanceof KernelError)) throw e;
          list.push({ id: r.id, title, problem: e.problems[0] ?? e.message });
        }
      }
      out = { sheet: s.sheet.name, row: s.sheet.row ?? { one: "row", many: "rows" }, columns: s.columns, rows: list };
      tx.rollback();
    })
    .catch((e) => (e instanceof Error && e.message === "Rollback" ? undefined : Promise.reject(e)));
  return out!;
}

// Adds one row for every picked row, all or none.
export async function addForEach(tx: Tx, ctx: KernelCtx, input: ForEachInput) {
  return atomic(tx, async (tx) => {
    const w = await startWork(tx, ctx);
    const s = await setUp(w, input);
    const names = new Map([...w.loaded.people.values()].map((p) => [p.id, p.name]));
    const ids: string[] = [];
    for (const r of s.source.rows) {
      try {
        ids.push((await WRITERS.create(w, s.cap.id, s.sheet.id, { values: s.valuesFor(r) }, { audit: false })).id);
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        const title = titleIn(s.source.sheet, r.data as Data, names);
        throw new KernelError(`Nothing was added: ${title}: ${e.problems[0] ?? e.message}`);
      }
    }
    const words = s.sheet.row ?? { one: "row", many: "rows" };
    await record(tx, ctx, {
      who: ctx.actor.email,
      capabilityId: s.cap.id,
      event: "rows.added_for_each",
      details: { sheet: s.sheet.name, rows: ids.length, what: ids.length === 1 ? words.one : words.many, from: s.source.sheet.name },
      at: w.now,
      rows: ids,
    });
    await flush(w);
    return { ids };
  });
}

// The sheets an admin may add one for every picked row to: those that link to the picked rows' sheet first.
export async function forEachTargets(tx: Tx, ctx: KernelCtx, rowIds: string[]) {
  const w = await startWork(tx, ctx);
  await mustBeAdmin(tx, ctx);
  const source = await picked(w, rowIds);
  const out: { capId: string; capName: string; sheetId: string; sheetName: string; links: boolean }[] = [];
  for (const [capId] of w.loaded.files) {
    const access = await accessTo(tx, w.loaded, capId, ctx.actor.id);
    if (!access) continue;
    for (const s of access.cap.file.sheets) {
      if (s.kind === "lines" || (capId === source.cap.id && s.id === source.sheet.id) || !access.can("add", s.id)) continue;
      const links = s.columns.some((c) => c.type === "link" && c.link?.sheet === source.sheet.id && (c.link.capability ?? capId) === source.cap.id);
      out.push({ capId, capName: access.cap.file.name, sheetId: s.id, sheetName: s.name, links });
    }
  }
  return out.sort((a, b) => Number(b.links) - Number(a.links) || a.capName.localeCompare(b.capName) || a.sheetName.localeCompare(b.sheetName));
}
