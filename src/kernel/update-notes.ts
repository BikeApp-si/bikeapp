// Update from a note (plan §9l, H1): a person's daily or weekly note, read by the AI (src/ai/status-reader.ts) into
// planned changes, is previewed and applied here. The preview tries each change as the person, through the one door,
// in a transaction that is rolled back, so it shows only what would be written, in plain words, and the kernel's own
// reason for the rest. Apply writes the changes the person kept, as them, with their own access, in one change set
// whose way in is "note"; Undo is the kernel's undo of that change set. A note sets values, moves a row to a step and
// adds rows: never a delete, Customize, a data move, settings or people.
import type postgres from "postgres";
import { displayValue } from "../lib/format.ts";
import { titleOf, tryLoad, may, type Call, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { appOf, sheetOf } from "./setup.ts";
import { readCall } from "./waiting.ts";
import { companyFormats } from "./settings.ts";
import { write, writeIn, type Ctx, type Op, type Written } from "./write.ts";

export const MAX_NOTE_CHANGES = 30;
export const MAX_NOTE_CHARS = 20_000;

export type NoteOp = Extract<Op, { kind: "add" | "change" | "move" }>;
// One change as the preview shows it: its app, the row's title, what changes, and whose row it is when it isn't the
// person's own.
export type NoteLine = { app: string; title: string; text: string; owner: string | null; op: NoteOp };
export type CouldNot = { what: string; why: string };
export type NotePreview = { lines: NoteLine[]; couldNot: CouldNot[] };

const NEVER: Record<string, string> = {
  delete: "Rows aren't deleted from a note. Open the app to delete it.",
  reverse: "Entries aren't reversed from a note. Open the app to reverse it.",
  decide: "Approving and declining are done in the app, not from a note.",
};
const KINDS = new Set(["add", "change", "move"]);

class Rollback extends Error {}

function refused(op: { kind: string }): CouldNot | null {
  if (KINDS.has(op.kind)) return null;
  return { what: `A ${op.kind.replace(/_/g, " ")}`, why: NEVER[op.kind] ?? "Bike doesn't do that from a note." };
}

const ownerOf = (call: Call, sheetCols: { id: string; type: string }[], data: Data, createdBy: string | null): string | null => {
  const col = sheetCols.find((c) => c.type === "person");
  const id = (col ? data[col.id] : null) ?? createdBy;
  return typeof id === "string" && id !== call.ctx.person ? (call.setup.people.get(id)?.name ?? null) : null;
};

// What a change does, in the words a person reads: "Value: $10,000.00 → $12,000.00", "New deal: Name Lumen · …".
async function words(call: Call, op: NoteOp, before: Data | null, after: Data, createdBy: string | null): Promise<Omit<NoteLine, "op">> {
  const app = appOf(call.setup, op.app);
  const sheet = sheetOf(app, op.sheet);
  const formats = await companyFormats(call.tx, call.ctx.company);
  const names = { person: (id: string) => call.setup.people.get(id)?.name ?? "", step: (id: string) => sheet.steps?.find((s) => s.id === id)?.name };
  const shown = (id: string, data: Data | null) => {
    const c = sheet.columns.find((x) => x.id === id);
    return (c && data ? displayValue(c, data[id], names, formats) : "") || "empty";
  };
  const title = (await titleOf(call, app, sheet, after)) || (sheet.row?.one ?? "row");
  const owner = ownerOf(call, sheet.columns, after, op.kind === "add" ? call.ctx.person : createdBy);
  let text: string;
  if (op.kind === "add") {
    const filled = sheet.columns.filter((c) => c.type !== "step" && c.type !== "computed" && after[c.id] !== null && after[c.id] !== undefined && after[c.id] !== "");
    text = `New ${(sheet.row?.one ?? "row").toLowerCase()}: ${filled.map((c) => `${c.name} ${shown(c.id, after)}`).join(" · ")}`;
  } else {
    const ids = op.kind === "move" ? sheet.columns.filter((c) => c.type === "step").map((c) => c.id) : Object.keys(op.values);
    text = ids.map((id) => `${sheet.columns.find((c) => c.id === id)?.name ?? id}: ${shown(id, before)} → ${shown(id, after)}`).join(", ");
  }
  return { app: app.file.name, title, text, owner };
}

// A change that couldn't be tried, named only by what the person may see of its row.
async function nameOf(call: Call, op: NoteOp): Promise<string> {
  if (op.kind === "add") return "A new row";
  try {
    const app = appOf(call.setup, op.app);
    const sheet = sheetOf(app, op.sheet);
    const row = await tryLoad(call, app, sheet, op.row);
    if (row && (await may(call, app, sheet, "see", row))) return `A ${op.kind === "move" ? "move" : "change"} to ${await titleOf(call, app, sheet, row.data)}`;
  } catch (e) {
    if (!(e instanceof KernelError)) throw e;
  }
  return op.kind === "move" ? "A move" : "A change";
}

// The preview: each change tried in turn, as the person, each seeing the ones before it; then all rolled back.
export async function previewNote(sql: postgres.Sql, ctx: Ctx, ops: NoteOp[]): Promise<NotePreview> {
  const out: NotePreview = { lines: [], couldNot: [] };
  const taken: NoteOp[] = [];
  for (const op of ops) {
    const no = refused(op);
    if (no) out.couldNot.push(no);
    else taken.push(op);
  }
  const over = taken.length - MAX_NOTE_CHANGES;
  await sql
    .begin(async (tx) => {
      const call = await readCall(tx, ctx.company, ctx.person, ctx.today);
      const at = { ...ctx, way: "note" as const };
      for (const op of taken.slice(0, MAX_NOTE_CHANGES)) {
        const what = await nameOf(call, op);
        try {
          const written = await tx.savepoint((sp) => writeIn(sp, at, [op]));
          const own = written.changes.find((c) => !c.byRule && c.row === written.rows[0]);
          if (!own) {
            out.couldNot.push({ what, why: "It already reads that way." });
            continue;
          }
          const row = op.kind === "add" ? null : await tryLoad(call, appOf(call.setup, op.app), sheetOf(appOf(call.setup, op.app), op.sheet), op.row);
          out.lines.push({ ...(await words(call, op, own.before, own.after ?? {}, row?.createdBy ?? null)), op });
        } catch (e) {
          if (!(e instanceof KernelError)) throw e;
          out.couldNot.push({ what, why: e.message });
        }
      }
      throw new Rollback();
    })
    .catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
  if (over > 0) out.couldNot.push({ what: `${over} more ${over === 1 ? "change" : "changes"}`, why: `Bike takes at most ${MAX_NOTE_CHANGES} changes from one note.` });
  return out;
}

// Apply: the changes the person kept, written as them through the one door, in one change set (all or nothing).
export async function applyNote(sql: postgres.Sql, ctx: Ctx, ops: NoteOp[]): Promise<Written> {
  if (!ops.length) throw new KernelError("Tick at least one change.");
  for (const op of ops) {
    const no = refused(op);
    if (no) throw new KernelError(no.why);
  }
  if (ops.length > MAX_NOTE_CHANGES) throw new KernelError(`Bike takes at most ${MAX_NOTE_CHANGES} changes from one note.`);
  return write(sql, { ...ctx, way: "note" }, ops);
}
