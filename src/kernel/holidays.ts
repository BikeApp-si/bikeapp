// Public holidays from a company's policies (4c–4d), from Bike 1's server/kernel/holidays.ts: kept with the document
// and page that list them. Bike has no holiday list of its own, so a company whose policies list none has none. Not
// app rows, so saving them is an event in the Audit log.
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { KernelError } from "./company.ts";
import { logEvent } from "./events.ts";
import { mustBeAdmin } from "./setup/admin.ts";

export type Holiday = { date: string; name: string; file: string; page: number | null };

// A real calendar day as YYYY-MM-DD (Feb 30 isn't one, though Date.parse rolls it on to March).
function isDay(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

// Adds the holidays a build found; a date already kept stays as it is. Returns how many were added.
// by: the admin; chat: the build's chat, for the Audit entry.
export async function saveHolidays(tx: postgres.TransactionSql, company: string, by: string, list: Holiday[], opts: { chat?: string | null; at?: Date } = {}): Promise<number> {
  const s = q(schemaFor(company));
  await mustBeAdmin(tx, s, by);
  if (!list.length) return 0;
  for (const h of list) if (!isDay(h.date)) throw new KernelError(`“${h.date}” isn't a date.`);
  const at = opts.at ?? new Date();
  let added = 0;
  for (const h of list) {
    const r = await tx.unsafe(`insert into ${s}.holidays (date, name, file, page, created_at) values ($1, $2, $3, $4, $5) on conflict (date) do nothing returning date`, [
      h.date,
      h.name.trim(),
      h.file,
      h.page,
      at.toISOString(),
    ]);
    added += r.length;
  }
  if (added) await logEvent(tx, company, { at, who: by, event: "holidays.saved", details: { holidays: added, files: [...new Set(list.map((h) => h.file))] }, chat: opts.chat ?? null });
  return added;
}

export async function listHolidays(db: postgres.Sql | postgres.TransactionSql, company: string): Promise<Holiday[]> {
  return [...(await db.unsafe<Holiday[]>(`select to_char(date, 'YYYY-MM-DD') as date, name, file, page from ${q(schemaFor(company))}.holidays order by date`))];
}
