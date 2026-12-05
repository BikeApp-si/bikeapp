import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { rows } from "@/db/schema";
import { mustBeAdmin } from "./admin";
import { record } from "./audit";
import { computeStored, recomputeDependents } from "./compute";
import { AccessError, KernelError, startWork, type CurrentFile, type KernelCtx, type Work } from "./context";
import { holds } from "./holds";
import { titleOf } from "./rules";
import type { Column, Sheet } from "./schema/file";
import { atomic, type Tx } from "./tx";
import { isEmptyValue } from "./values";

// Duplicates and gaps, found for you (0.7, S4). For admins, per app: rows of a sheet that look like the same thing
// (the same title, or the same email or phone, written any way), and rows with a required question left empty (an
// import that came in with gaps). Nothing is changed by finding them. A merge is shown first (what moves to the row
// kept, what fills its empty questions, what differs and stays as it is) and runs only when an admin clicks Merge:
// every link to the other row, in any app, and its lines, move to the row kept; it fills the kept row's empty
// questions; then it's deleted. One Audit entry records it, with the other row's values, so nothing is lost.

type Data = Record<string, unknown>;
type Row = typeof rows.$inferSelect;

const norm = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9@+]+/g, " ")
    .trim();
const phone = (v: unknown) => String(v ?? "").replace(/\D/g, "").slice(-10);
// Sheets whose rows could be the same thing twice: not lines, entries of a ledger or values kept by date.
const tidySheets = (cap: CurrentFile) => cap.file.sheets.filter((s) => s.kind === "list" || s.kind === "document" || s.kind === "tree");

export type DuplicateGroup = { sheetId: string; sheet: string; why: string; rows: { id: string; title: string }[] };
export type GapGroup = { sheetId: string; sheet: string; column: string; rows: { id: string; title: string }[] };

async function liveIn(w: Work, capId: string, sheetId: string) {
  return w.tx
    .select()
    .from(rows)
    .where(and(eq(rows.capabilityId, capId), eq(rows.sheetId, sheetId), isNull(rows.deletedAt)))
    .orderBy(asc(rows.seq));
}

function capOf(w: Work, capId: string) {
  const cap = w.loaded.files.get(capId);
  if (!cap) throw new AccessError("That app doesn't exist.");
  return cap;
}

export async function findDuplicates(tx: Tx, ctx: KernelCtx, capId: string): Promise<DuplicateGroup[]> {
  await mustBeAdmin(tx, ctx);
  const w = await startWork(tx, ctx);
  const cap = capOf(w, capId);
  const out: DuplicateGroup[] = [];
  for (const sheet of tidySheets(cap)) {
    const list = await liveIn(w, cap.id, sheet.id);
    const keys: { why: string; key: (d: Data) => string }[] = [];
    const title = sheet.columns.find((c) => c.id === sheet.titleColumn);
    if (title && (title.type === "text" || title.type === "email")) keys.push({ why: `the same ${title.name}`, key: (d) => norm(d[title.id]) });
    for (const c of sheet.columns) {
      if (c.id === sheet.titleColumn) continue;
      if (c.type === "email") keys.push({ why: `the same ${c.name}`, key: (d) => norm(d[c.id]) });
      if (c.type === "phone") keys.push({ why: `the same ${c.name}`, key: (d) => (phone(d[c.id]).length >= 7 ? phone(d[c.id]) : "") });
    }
    const seen = new Set<string>(); // a pair found by its title isn't listed again for its email
    for (const k of keys) {
      const groups = new Map<string, Row[]>();
      for (const r of list) {
        const key = k.key(r.data as Data);
        if (key) groups.set(key, [...(groups.get(key) ?? []), r]);
      }
      for (const g of groups.values()) {
        const id = g.map((r) => r.id).join(",");
        if (g.length < 2 || seen.has(id)) continue;
        seen.add(id);
        out.push({ sheetId: sheet.id, sheet: sheet.name, why: k.why, rows: await Promise.all(g.map(async (r) => ({ id: r.id, title: await titleOf(w, sheet, r.data as Data) }))) });
      }
    }
  }
  return out;
}

export async function findGaps(tx: Tx, ctx: KernelCtx, capId: string): Promise<GapGroup[]> {
  await mustBeAdmin(tx, ctx);
  const w = await startWork(tx, ctx);
  const cap = capOf(w, capId);
  const out: GapGroup[] = [];
  for (const sheet of tidySheets(cap)) {
    const required = sheet.columns.filter((c) => c.required && c.type !== "computed" && !c.showWhen);
    if (!required.length) continue;
    const list = await liveIn(w, cap.id, sheet.id);
    for (const c of required) {
      const empty = list.filter((r) => isEmptyValue((r.data as Data)[c.id]));
      if (empty.length) out.push({ sheetId: sheet.id, sheet: sheet.name, column: c.name, rows: await Promise.all(empty.map(async (r) => ({ id: r.id, title: await titleOf(w, sheet, r.data as Data) }))) });
    }
  }
  return out;
}

// --- merge ---------------------------------------------------------------------------------------------------

type Pointer = { cap: CurrentFile; sheet: Sheet; column: Column; ids: string[] };

// Every link column, in any app, that points at this sheet, and the rows in it holding the row.
async function pointersTo(w: Work, capId: string, sheetId: string, rowId: string): Promise<Pointer[]> {
  const out: Pointer[] = [];
  for (const cap of w.loaded.files.values())
    for (const s of cap.file.sheets)
      for (const c of s.columns) {
        if (c.type !== "link" || !c.link || c.link.sheet !== sheetId || (c.link.capability ?? cap.id) !== capId) continue;
        const found = await w.tx
          .select({ id: rows.id })
          .from(rows)
          .where(and(eq(rows.capabilityId, cap.id), eq(rows.sheetId, s.id), isNull(rows.deletedAt), holds(c.id, rowId)));
        if (found.length) out.push({ cap, sheet: s, column: c, ids: found.map((f) => f.id) });
      }
  return out;
}

export type MergePreview = {
  keep: { id: string; title: string };
  drop: { id: string; title: string };
  sheet: string;
  moves: { where: string; count: number }[]; // "Renewals › Contract": 3
  lines: number;
  fills: { column: string; value: string }[];
  differs: { column: string; keep: string; drop: string }[];
};

async function setUp(w: Work, keepId: string, dropId: string) {
  if (keepId === dropId) throw new KernelError("Pick two different rows to merge.");
  const found = await w.tx
    .select()
    .from(rows)
    .where(and(inArray(rows.id, [keepId, dropId]), isNull(rows.deletedAt)))
    .orderBy(asc(rows.id))
    .for("update");
  const keep = found.find((r) => r.id === keepId);
  const drop = found.find((r) => r.id === dropId);
  if (!keep || !drop) throw new AccessError("That row doesn't exist.");
  if (keep.capabilityId !== drop.capabilityId || keep.sheetId !== drop.sheetId) throw new KernelError("Only two rows of the same sheet can be merged.");
  const cap = capOf(w, keep.capabilityId);
  const sheet = cap.file.sheets.find((s) => s.id === keep.sheetId)!;
  if (!tidySheets(cap).includes(sheet)) throw new KernelError(`${sheet.name}'s rows aren't merged: ${sheet.kind === "ledger" ? "a ledger's entries are only added" : "they belong to their document"}.`);
  const show = (c: Column, v: unknown) => (c.type === "choice" ? (c.options?.find((o) => o.id === v)?.name ?? String(v)) : c.type === "person" ? (w.loaded.people.get(String(v))?.name ?? "") : String(v));
  const filled = sheet.columns.filter((c) => c.type !== "computed" && c.type !== "step");
  const fills = filled.filter((c) => isEmptyValue((keep.data as Data)[c.id]) && !isEmptyValue((drop.data as Data)[c.id]));
  const differs = filled.filter((c) => !isEmptyValue((keep.data as Data)[c.id]) && !isEmptyValue((drop.data as Data)[c.id]) && JSON.stringify((keep.data as Data)[c.id]) !== JSON.stringify((drop.data as Data)[c.id]));
  const pointers = await pointersTo(w, cap.id, sheet.id, drop.id);
  const lines = await w.tx.select({ id: rows.id }).from(rows).where(and(eq(rows.parentRowId, drop.id), isNull(rows.deletedAt)));
  return { cap, sheet, keep, drop, fills, differs, pointers, lines: lines.map((l) => l.id), show };
}

export async function previewMerge(tx: Tx, ctx: KernelCtx, keepId: string, dropId: string): Promise<MergePreview> {
  await mustBeAdmin(tx, ctx);
  const w = await startWork(tx, ctx);
  const s = await setUp(w, keepId, dropId);
  return {
    keep: { id: s.keep.id, title: await titleOf(w, s.sheet, s.keep.data as Data) },
    drop: { id: s.drop.id, title: await titleOf(w, s.sheet, s.drop.data as Data) },
    sheet: s.sheet.name,
    moves: s.pointers.map((p) => ({ where: `${p.cap.id === s.cap.id ? "" : `${p.cap.file.name} › `}${p.sheet.name} › ${p.column.name}`, count: p.ids.length })),
    lines: s.lines.length,
    fills: s.fills.map((c) => ({ column: c.name, value: s.show(c, (s.drop.data as Data)[c.id]) })),
    differs: s.differs.map((c) => ({ column: c.name, keep: s.show(c, (s.keep.data as Data)[c.id]), drop: s.show(c, (s.drop.data as Data)[c.id]) })),
  };
}

// Merges drop into keep, as previewMerge shows it, worked out again on the rows as they are when the admin clicks.
export async function mergeRows(tx: Tx, ctx: KernelCtx, keepId: string, dropId: string) {
  return atomic(tx, async (tx) => {
    await mustBeAdmin(tx, ctx);
    const w = await startWork(tx, ctx);
    const s = await setUp(w, keepId, dropId);
    const keepTitle = await titleOf(w, s.sheet, s.keep.data as Data);
    const dropTitle = await titleOf(w, s.sheet, s.drop.data as Data);
    // Links to the other row, in any app, now point at the row kept; totals that count them follow.
    for (const p of s.pointers)
      for (const id of p.ids) {
        const [r] = await tx.select().from(rows).where(eq(rows.id, id)).for("update");
        const before = r!.data as Data;
        const moved = { ...before, [p.column.id]: s.keep.id };
        const after = await computeStored(w, p.cap, p.sheet, id, moved);
        await tx.update(rows).set({ data: after, fileVersion: p.cap.version, updatedAt: w.now }).where(eq(rows.id, id));
        await recomputeDependents(w, p.cap.id, p.sheet.id, { parentRowId: r!.parentRowId, data: after, oldData: before });
      }
    if (s.lines.length) await tx.update(rows).set({ parentRowId: s.keep.id, updatedAt: w.now }).where(inArray(rows.id, s.lines));
    // The row kept gets the other's answers where it had none, and its totals are worked out again.
    const filled = { ...(s.keep.data as Data), ...Object.fromEntries(s.fills.map((c) => [c.id, (s.drop.data as Data)[c.id]])) };
    const keepData = await computeStored(w, s.cap, s.sheet, s.keep.id, filled);
    await tx.update(rows).set({ data: keepData, fileVersion: s.cap.version, updatedAt: w.now }).where(eq(rows.id, s.keep.id));
    await recomputeDependents(w, s.cap.id, s.sheet.id, { parentRowId: s.keep.parentRowId, data: keepData, oldData: s.keep.data as Data });
    await tx.update(rows).set({ deletedAt: w.now, updatedAt: w.now }).where(eq(rows.id, s.drop.id));
    await record(tx, ctx, {
      who: ctx.actor.email,
      capabilityId: s.cap.id,
      event: "rows.merged",
      details: {
        sheet: s.sheet.name,
        kept: keepTitle,
        merged: dropTitle,
        moved: s.pointers.reduce((n, p) => n + p.ids.length, 0) + s.lines.length,
        filled: s.fills.map((c) => c.name),
        // The merged row's own answers, as they were, so the merge can be checked.
        was: Object.fromEntries(s.sheet.columns.filter((c) => !isEmptyValue((s.drop.data as Data)[c.id])).map((c) => [c.name, s.show(c, (s.drop.data as Data)[c.id])])),
      },
      at: w.now,
      rows: [s.keep.id, s.drop.id, ...s.pointers.flatMap((p) => p.ids), ...s.lines],
    });
    return { kept: s.keep.id };
  });
}
