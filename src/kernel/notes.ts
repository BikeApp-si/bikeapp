// Notes on a row (Bike 1's M22, F12): anyone who may see the row writes a short note, kept with their name and the
// time. A note is fixed once posted (the table only takes additions) and is in the Audit log as row.noted; the row's
// History shows it among the changes. Search, reports and chat don't read notes.
import { logEvent } from "./events.ts";
import { appsFor, findRow } from "./reads.ts";
import { titleOf, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { q } from "../tables/ddl.ts";

export const NOTE_MAX = 2000;

export type Note = { id: string; at: Date; author: string; text: string };

export async function addNote(call: Call, rowId: string, text: string): Promise<{ id: string }> {
  const { app, sheet, row } = await findRow(call, rowId, await appsFor(call)); // refused when the person can't see it
  const body = text.trim();
  if (!body) throw new KernelError("Write the note first.");
  if (body.length > NOTE_MAX) throw new KernelError(`Keep a note under ${NOTE_MAX.toLocaleString("en-US")} characters.`);
  const at = call.ctx.now ?? new Date();
  const [made] = await call.tx.unsafe<{ id: string }[]>(`insert into ${q(call.setup.schema)}.notes (app, sheet, row_id, author, text, at) values ($1, $2, $3, $4, $5, $6) returning id`, [
    app.id,
    sheet.id,
    rowId,
    call.ctx.person,
    body,
    at.toISOString(),
  ]);
  await logEvent(call.tx, call.ctx.company, { at, who: call.ctx.person, agent: call.ctx.agent ?? null, app: app.id, event: "row.noted", details: { sheet: sheet.name, row: await titleOf(call, app, sheet, row.data), note: made!.id } });
  return made!;
}

// A row's notes, newest first; only for people who may see the row.
export async function notesOf(call: Call, rowId: string): Promise<Note[]> {
  await findRow(call, rowId, await appsFor(call));
  const list = await call.tx.unsafe<{ id: string; at: Date; author: string; text: string }[]>(`select id, at, author, text from ${q(call.setup.schema)}.notes where row_id = $1 order by seq desc`, [rowId]);
  return list.map((n) => ({ id: n.id, at: new Date(n.at), author: call.setup.people.get(n.author)?.name ?? "Someone", text: n.text }));
}
