import { getFile } from "../capabilities";
import { KernelError, type KernelCtx } from "../context";
import { byName, newId } from "../plans/names";
import type { Tx } from "../tx";
import { addChoicesLabel } from "@/lib/choices-label";
import { applyCustomize, type Edits } from "./apply";

// Imports that fix themselves (0.7, S3): a file uses a value a choice column doesn't have ("Personal" in Leave type),
// and an admin adds it from the import's reply. It's a Customize change like any other: an addition, checked by the
// kernel, saved as a new version of the app with the Audit log's entry, and only when the admin clicks it. Rows
// already there keep their values; a choice is never removed this way.

const quoted = (values: string[]) => values.map((v) => `“${v}”`).join(", ");

export async function addChoices(tx: Tx, ctx: KernelCtx, capabilityId: string, sheetId: string, column: string, values: string[], chatId: string) {
  const now = await getFile(tx, capabilityId);
  if (!now) throw new KernelError("That app doesn't exist.");
  const after = structuredClone(now.file);
  const sheet = after.sheets.find((s) => s.id === sheetId);
  const col = sheet && byName(sheet.columns, column);
  if (!sheet || !col || col.type !== "choice") throw new KernelError(`${column} isn't a choice to add to.`);
  const names = [...new Set(values.map((v) => v.trim()).filter(Boolean))];
  const options = col.options ?? [];
  const fresh = names.filter((n) => !byName(options, n));
  if (!fresh.length) throw new KernelError(`${column} already has ${quoted(names)}.`);
  const taken = new Set(options.map((o) => o.id));
  col.options = [...options, ...fresh.map((name) => ({ id: newId(name, taken), name }))];
  const changes = [`${fresh.length === 1 ? "A choice" : "Choices"} added to ${col.name}: ${quoted(fresh)}`];
  const edits: Edits = new Map([[capabilityId, { before: now.file, after, changes }]]);
  return { ...(await applyCustomize(tx, ctx, capabilityId, edits, chatId, addChoicesLabel(col.name, fresh))), added: fresh };
}
