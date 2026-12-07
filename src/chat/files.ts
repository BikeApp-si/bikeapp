// Files a person attaches to a chat message (Bike 1's kernel/uploads.ts, for chats): checked by kind and size, kept
// with the company, and opened only for the person who attached them. What they hold is data, never instructions.
import type postgres from "postgres";
import { KernelError } from "../kernel/company.ts";
import { looksLike } from "../files/sniff.ts";
import { checkUpload } from "../lib/file-limits.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";

type Db = postgres.TransactionSql | postgres.Sql;
export type Who = { company: string; person: string; now?: Date };
const S = (w: Who) => q(schemaFor(w.company));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function saveFile(tx: Db, w: Who, file: { name: string; body: Uint8Array }): Promise<{ id: string; name: string }> {
  const name = file.name.trim().replace(/[/\\]/g, "-").slice(0, 200) || "file";
  const checked = checkUpload(name, file.body.byteLength);
  if (!checked.ok) throw new KernelError(checked.reason);
  // What it holds, before anything is kept (M9). Freewheel has no virus scanner yet.
  if (!looksLike(name.toLowerCase().split(".").pop() ?? "", file.body)) throw new KernelError("That file isn't the kind its name says.");
  const [row] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w)}.chat_files (person, name, mime, bytes, created_at) values ($1, $2, $3, $4, $5) returning id`, [
    w.person, name, checked.mime, Buffer.from(file.body), (w.now ?? new Date()).toISOString(),
  ]);
  return { id: row!.id, name };
}

export async function openFile(tx: Db, w: Who, id: string): Promise<{ name: string; mime: string; body: Uint8Array }> {
  const [f] = UUID.test(id) ? await tx.unsafe<{ name: string; mime: string; bytes: Buffer }[]>(`select name, mime, bytes from ${S(w)}.chat_files where id = $1 and person = $2`, [id, w.person]) : [];
  if (!f) throw new KernelError("That file doesn't exist, or you can't see it.");
  return { name: f.name, mime: f.mime, body: new Uint8Array(f.bytes) };
}
