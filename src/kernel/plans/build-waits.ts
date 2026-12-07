// Rows a build brought in with required columns empty (4c's question, answered "Leave them for Lena to check"): each
// waits on the person named until its empty column is filled (Bike 1's importRows with gaps). Run in the build's own
// transaction, right after its change set, on an app that has just been created, so the sheet's rows with one of those
// columns empty are exactly the rows the answer brought in (every other imported row has its required columns).
// The wait ends when the column is filled (rules.ts endWaits).
import type postgres from "postgres";
import { KernelError } from "../company.ts";
import { appOf, loadSetup, sheetOf, tableOf } from "../setup.ts";
import { q } from "../../tables/ddl.ts";

export async function waitOnGaps(
  tx: postgres.TransactionSql,
  ctx: { company: string; today: string; now?: Date },
  app: string,
  sheetId: string,
  gaps: { personId: string; label: string; columns: string[] },
): Promise<number> {
  const setup = await loadSetup(tx, ctx.company, ctx.today);
  if (!setup.people.has(gaps.personId)) throw new KernelError("The person to fill those rows in isn't in People.");
  const a = appOf(setup, app);
  const sheet = sheetOf(a, sheetId);
  const columns = gaps.columns.filter((id) => sheet.columns.some((c) => c.id === id));
  if (!columns.length) return 0;
  const rows = await tx.unsafe<Record<string, unknown>[]>(
    `select __id, ${columns.map((c) => `${q(c)} is null as ${q(`empty_${c}`)}`).join(", ")} from ${tableOf(setup, a, sheet)} where ${columns.map((c) => `${q(c)} is null`).join(" or ")} order by __seq`,
  );
  const at = (ctx.now ?? new Date()).toISOString();
  let n = 0;
  for (const r of rows)
    for (const c of columns) {
      if (!r[`empty_${c}`]) continue;
      await tx.unsafe(`insert into ${q(setup.schema)}.waits (app, sheet, row_id, person, rule, step, until_column, label, why, created_at) values ($1, $2, $3, $4, 'import', null, $5, $6, null, $7)`, [
        a.id, sheet.id, r.__id as string, gaps.personId, c, gaps.label, at,
      ]);
      n++;
    }
  return n;
}
