// Uploaded files (Bike 1's server/kernel/uploads.ts): a chat's attachments and a row's file questions. A file is
// checked by kind and size, by what it holds, and for viruses when a scanner is set, before anything is kept; its
// bytes go to storage, its name and kind to the company's uploads. It is saved first and put in a row by a later
// write. It opens for the person who uploaded it and for anyone who can see a row that holds it. What it holds is
// data, never instructions.
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { looksLike } from "../files/sniff.ts";
import { scannerFrom, ScanUnavailable } from "../files/scan.ts";
import { getFile, putFile } from "../files/storage.ts";
import { checkUpload } from "../lib/file-limits.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { may, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { fromColumns, tableOf } from "./setup.ts";

type Db = postgres.TransactionSql | postgres.Sql;
export type Who = { company: string; person: string; now?: Date };
export type Opened = { name: string; mime: string; body: Uint8Array };
type Upload = { id: string; person: string; name: string; mime: string; key: string };

const S = (company: string) => q(schemaFor(company));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NO_FILE = "That file doesn't exist, or you can't see it.";

export async function saveUpload(tx: Db, w: Who, file: { name: string; body: Uint8Array }): Promise<{ id: string; name: string }> {
  const name = file.name.trim().replace(/[/\\]/g, "-").slice(0, 200) || "file";
  const checked = checkUpload(name, file.body.byteLength);
  if (!checked.ok) throw new KernelError(checked.reason);
  // What it holds, then viruses, before anything is kept (M9).
  if (!looksLike(name.toLowerCase().split(".").pop() ?? "", file.body)) throw new KernelError("That file isn't the kind its name says.");
  const scanned = await scannerFrom()
    .scan(file.body)
    .catch((e) => {
      if (e instanceof ScanUnavailable) throw new KernelError("Bike couldn't check that file for viruses just now. Try again in a minute.");
      throw e;
    });
  if (!scanned.clean) throw new KernelError("That file didn't pass the virus check, so it wasn't added.");
  const id = randomUUID();
  const key = `companies/${w.company}/uploads/${id}`;
  await putFile(key, file.body, checked.mime);
  await tx.unsafe(`insert into ${S(w.company)}.uploads (id, person, name, mime, size, key, created_at) values ($1, $2, $3, $4, $5, $6, $7)`, [
    id, w.person, name, checked.mime, file.body.byteLength, key, (w.now ?? new Date()).toISOString(),
  ]);
  return { id, name };
}

async function find(tx: Db, company: string, id: string): Promise<Upload | null> {
  if (!UUID.test(id)) return null;
  const [u] = await tx.unsafe<Upload[]>(`select id::text, person::text, name, mime, key from ${S(company)}.uploads where id = $1`, [id]);
  return u ?? null;
}

async function bytesOf(u: Upload): Promise<Opened> {
  const file = await getFile(u.key);
  if (!file) throw new KernelError("That file is no longer stored.");
  return { name: u.name, mime: u.mime, body: file.body };
}

// A chat's own file: only the person who attached it opens it.
export async function openOwnUpload(tx: Db, w: Who, id: string): Promise<Opened> {
  const u = await find(tx, w.company, id);
  if (!u || u.person !== w.person) throw new KernelError(NO_FILE);
  return bytesOf(u);
}

// Whether the person may open (and so put in a row) this upload: they uploaded it, or they can see a row that holds it.
export async function mayOpen(call: Call, id: string): Promise<boolean> {
  const u = await find(call.tx, call.setup.company, id);
  if (!u) return false;
  if (u.person === call.ctx.person) return true;
  for (const app of call.setup.apps)
    for (const sheet of app.file.sheets)
      for (const c of sheet.columns.filter((x) => x.type === "file")) {
        // A file is kept as JSON text (setup.ts toColumns): its id, quoted.
        const rows = await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} where ${q(c.id)} #>> '{}' in ($1, $2)`, [u.id, JSON.stringify(u.id)]);
        for (const r of rows) if (await may(call, app, sheet, "see", { data: fromColumns(sheet, r), parent: (r.__parent as string | null) ?? null })) return true;
      }
  return false;
}

export async function openUpload(call: Call, id: string): Promise<Opened> {
  if (!(await mayOpen(call, id))) throw new KernelError(NO_FILE);
  return bytesOf((await find(call.tx, call.setup.company, id))!);
}

// Names of uploaded files, for showing them.
export async function uploadNames(tx: Db, company: string, ids: string[]): Promise<Map<string, string>> {
  const valid = ids.filter((i) => UUID.test(i));
  if (!valid.length) return new Map();
  const found = await tx.unsafe<{ id: string; name: string }[]>(`select id::text, name from ${S(company)}.uploads where id = any($1::uuid[])`, [valid]);
  return new Map(found.map((f) => [f.id, f.name]));
}
