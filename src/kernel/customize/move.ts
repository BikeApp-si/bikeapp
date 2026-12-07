// A change that moves data (Bike 1's M27 and N1, from server/kernel/customize/move.ts), over real tables: a typed
// text column turned into a link to another sheet, or a choice made plain text. The new version adds the new column
// and keeps the old one, read only (`replacedBy`), so nothing is lost; the kernel then fills the new column on every
// row. It never guesses: a value with no match, or with two, refuses the whole move, listed with its reason.
import type postgres from "postgres";
import type { CapabilityFile, Sheet } from "../../appfile/file.ts";
import { norm } from "../../lib/names.ts";
import { q } from "../../tables/ddl.ts";
import { tableName } from "../../tables/compile.ts";
import { schemaFor } from "../../tables/apply.ts";
import type { Call } from "../call.ts";
import { KernelError } from "../company.ts";
import { fromColumns } from "../setup.ts";
import { isEmptyValue } from "../values.ts";
import type { Move } from "./link-instead.ts";

export type MovePlan = {
  as?: "text"; // a choice made plain text; left out, a link
  capabilityId: string;
  capability: string;
  sheet: string;
  rowOne: string;
  rowMany: string;
  column: string;
  kept: string;
  target: string;
  targetOne: string;
  targetMany: string;
  rows: number;
  linked: { row: string; value: string; to: string; toName: string }[];
  empty: number;
  created: string[];
  cantMap: { row: string; value: string; why: string }[];
};

type Files = ReadonlyMap<string, CapabilityFile>;
// Every app before the change and as it leaves them, and each app's key (its tables are named by it).
export type World = { before: Files; after: Files; keys: ReadonlyMap<string, string>; company: string };

const labels = (s: Sheet) => ({ one: s.row?.one ?? "row", many: s.row?.many ?? "rows" });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// A sheet's rows as they are, oldest first; none when the sheet is new in this change (its table isn't there yet).
async function live(tx: postgres.TransactionSql, world: World, appId: string, sheetId: string): Promise<{ id: string; data: Record<string, unknown> }[]> {
  const sheet = world.before.get(appId)?.sheets.find((s) => s.id === sheetId);
  const key = world.keys.get(appId);
  if (!sheet || !key) return [];
  const rows = await tx.unsafe(`select * from ${q(schemaFor(world.company))}.${q(tableName(key, sheetId))} order by __seq`);
  return rows.map((r) => ({ id: String(r.__id), data: fromColumns(sheet, r) }));
}

async function planText(tx: postgres.TransactionSql, world: World, m: Move): Promise<MovePlan> {
  const file = world.after.get(m.capabilityId)!;
  const sheet = file.sheets.find((s) => s.id === m.sheet)!;
  const from = sheet.columns.find((c) => c.id === m.from)!;
  const to = sheet.columns.find((c) => c.id === m.to)!;
  const l = labels(sheet);
  const out: MovePlan = { as: "text", capabilityId: m.capabilityId, capability: file.name, sheet: sheet.name, rowOne: l.one, rowMany: l.many, column: to.name, kept: from.name, target: to.name, targetOne: to.name, targetMany: to.name, rows: 0, linked: [], empty: 0, created: [], cantMap: [] };
  for (const r of await live(tx, world, m.capabilityId, sheet.id)) {
    out.rows++;
    const t = r.data[sheet.titleColumn === to.id ? from.id : sheet.titleColumn];
    const row = typeof t === "string" && t.trim() ? t.trim() : `${l.one} ${out.rows}`;
    const v = r.data[from.id];
    if (v == null || v === "") {
      if (to.required) out.cantMap.push({ row, value: "", why: `No ${from.name} is chosen.` });
      else out.empty++;
      continue;
    }
    const option = from.options?.find((o) => o.id === v);
    if (!option) out.cantMap.push({ row, value: String(v), why: `“${String(v)}” isn't one of ${from.name}'s choices.` });
    else out.linked.push({ row: r.id, value: option.name, to: option.name, toName: option.name });
  }
  return out;
}

// Read only: what the move would do to today's rows.
export async function planMove(tx: postgres.TransactionSql, world: World, m: Move): Promise<MovePlan> {
  const files = world.after;
  const file = files.get(m.capabilityId)!;
  const sheet = file.sheets.find((s) => s.id === m.sheet)!;
  const from = sheet.columns.find((c) => c.id === m.from)!;
  const to = sheet.columns.find((c) => c.id === m.to)!;
  if (to.type === "text") return planText(tx, world, m);
  const targetCap = to.link!.capability ?? m.capabilityId;
  const target = files.get(targetCap)!.sheets.find((s) => s.id === to.link!.sheet)!;
  const titleCol = target.columns.find((c) => c.id === target.titleColumn)!;
  const tl = labels(target);
  const createMissing = !world.before.get(targetCap)?.sheets.some((s) => s.id === target.id);
  const out: MovePlan = { capabilityId: m.capabilityId, capability: file.name, sheet: sheet.name, rowOne: labels(sheet).one, rowMany: labels(sheet).many, column: to.name, kept: from.name, target: target.name, targetOne: tl.one, targetMany: tl.many, rows: 0, linked: [], empty: 0, created: [], cantMap: [] };
  const typed = titleCol.type === "text" || titleCol.type === "email";
  const blocked = typed ? target.columns.find((c) => c.id !== titleCol.id && c.required && !c.default && c.type !== "step") : undefined;

  // The target's rows by name; a name two rows share points nowhere.
  const byName = new Map<string, { id: string; name: string }[]>();
  if (typed)
    for (const r of await live(tx, world, targetCap, target.id)) {
      const v = r.data[titleCol.id];
      if (typeof v !== "string" || isEmptyValue(v)) continue;
      const k = norm(v);
      byName.set(k, [...(byName.get(k) ?? []), { id: r.id, name: v.trim() }]);
    }
  for (const r of await live(tx, world, m.capabilityId, sheet.id)) {
    out.rows++;
    const v = typeof r.data[from.id] === "string" ? (r.data[from.id] as string).trim() : "";
    const t = r.data[sheet.titleColumn === to.id ? from.id : sheet.titleColumn];
    const row = typeof t === "string" && t.trim() ? t.trim() : `${out.rowOne} ${out.rows}`;
    if (!v) {
      if (to.required) out.cantMap.push({ row, value: "", why: `No ${tl.one} is typed.` });
      else out.empty++;
      continue;
    }
    if (!typed) {
      out.cantMap.push({ row, value: v, why: `${target.name} rows aren't named by typed text, so they can't be matched.` });
      continue;
    }
    const found = byName.get(norm(v)) ?? [];
    if (found.length > 1) out.cantMap.push({ row, value: v, why: `${found.length} ${tl.many} are called “${v}”.` });
    else if (found.length === 1) out.linked.push({ row: r.id, value: v, to: found[0]!.id, toName: found[0]!.name });
    else if (!createMissing) out.cantMap.push({ row, value: v, why: `No ${tl.one} is called “${v}”.` });
    else if (blocked) out.cantMap.push({ row, value: v, why: `A new ${tl.one} needs ${blocked.name}, so it can't be made from a name alone.` });
    else {
      byName.set(norm(v), [{ id: "", name: v }]);
      out.created.push(v);
      out.linked.push({ row: r.id, value: v, to: "", toName: v });
    }
  }
  return out;
}

export function cantMapText(p: MovePlan): string {
  const n = p.cantMap.length;
  if (p.as === "text") return `${plural(n, p.rowOne, p.rowMany)} can't be written as text, so nothing was moved. ${p.capability} keeps ${p.column} as a choice.`;
  return `${plural(n, p.rowOne, p.rowMany)} can't be linked to ${p.target}, so nothing was moved. ${p.capability} keeps ${p.column} as typed.`;
}

// After the new versions are installed, in the same transaction: each move planned again on the rows as they are,
// refused if any row can't be mapped, then the target rows it adds and the new column filled. Each row's change is
// in the call's change set, so History shows it and Undo puts it back.
export async function applyMoves(call: Call, world: World, moves: Move[]): Promise<MovePlan[]> {
  const done: MovePlan[] = [];
  const s = q(call.setup.schema);
  for (const m of moves) {
    const p = await planMove(call.tx, world, m);
    if (p.cantMap.length) throw new KernelError(cantMapText(p), p.cantMap.map((c) => `${c.row}: ${c.why}`));
    const app = call.setup.apps.find((a) => a.id === m.capabilityId)!;
    const table = `${s}.${q(tableName(app.key, m.sheet))}`;
    const sheet = app.file.sheets.find((x) => x.id === m.sheet)!;
    const made = new Map<string, string>();
    if (p.as !== "text") {
      const to = app.file.sheets.find((x) => x.id === m.sheet)!.columns.find((c) => c.id === m.to)!;
      const targetApp = call.setup.apps.find((a) => a.id === (to.link!.capability ?? m.capabilityId))!;
      const target = targetApp.file.sheets.find((x) => x.id === to.link!.sheet)!;
      for (const name of p.created) {
        const [r] = await call.tx.unsafe(`insert into ${s}.${q(tableName(targetApp.key, target.id))} (${q(target.titleColumn)}, __version, __created_by) values ($1, $2, $3) returning *`, [name, targetApp.version, call.ctx.person]);
        const id = String(r!.__id);
        made.set(norm(name), id);
        call.changes.push({ app: targetApp.key, sheet: target.id, row: id, op: "add", before: null, after: fromColumns(target, r!), byRule: true });
      }
    }
    for (const l of p.linked) {
      const value = p.as === "text" ? l.value : l.to || made.get(norm(l.value))!;
      const [was] = await call.tx.unsafe(`select * from ${table} where __id = $1`, [l.row]);
      const [now] = await call.tx.unsafe(`update ${table} set ${q(m.to)} = $1, __updated_at = $2 where __id = $3 returning *`, [value, (call.ctx.now ?? new Date()).toISOString(), l.row]);
      call.changes.push({ app: app.key, sheet: m.sheet, row: l.row, parent: (was!.__parent as string) ?? null, op: "change", before: fromColumns(sheet, was!), after: fromColumns(sheet, now!), byRule: true });
    }
    done.push(p);
  }
  return done;
}
