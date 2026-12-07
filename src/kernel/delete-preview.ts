// Before rows are deleted (Bike 1's deletePreview, 7e): the rows picked, by name, what goes with them (per sheet) and
// the rows that stay with a pick emptied (per sheet and question). The delete runs for real through the one door, so
// its refusals are the delete's own, then everything is rolled back: nothing is kept.
import type postgres from "postgres";
import { notRunning, titleOf, type Call, type Data } from "./call.ts";
import { findRow } from "./reads.ts";
import { appOf, loadSetup, sheetOf } from "./setup.ts";
import { writeIn, type Ctx, type Op } from "./write.ts";

type Words = { one: string; many: string };
export type DeletePreview = {
  rows: { id: string; title: string; data: Data }[];
  alsoDeleted: (Words & { count: number })[];
  alsoEmptied: (Words & { column: string; count: number })[];
};

class Rollback extends Error {}

export async function deletePreview(sql: postgres.Sql, ctx: Ctx, rowIds: string[]): Promise<DeletePreview> {
  let out: DeletePreview = { rows: [], alsoDeleted: [], alsoEmptied: [] };
  await sql
    .begin(async (tx) => {
      const setup = await loadSetup(tx, ctx.company, ctx.today);
      const call: Call = { tx, setup, ctx, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
      const ops: Op[] = [];
      const rows: DeletePreview["rows"] = [];
      for (const id of rowIds) {
        const f = await findRow(call, id, setup.apps);
        ops.push({ kind: "delete", app: f.app.key, sheet: f.sheet.id, row: id });
        rows.push({ id, title: await titleOf(call, f.app, f.sheet, f.row.data), data: f.row.data });
      }
      const done = await writeIn(tx, ctx, ops);
      const picked = new Set(rowIds);
      const also = new Map<string, Words & { count: number }>();
      const kept = new Map<string, Words & { column: string; count: number }>();
      for (const c of done.changes) {
        if (c.byRule) continue;
        const sheet = sheetOf(appOf(setup, c.app), c.sheet);
        const words = sheet.row ?? { one: "row", many: "rows" };
        if (c.op === "delete" && !picked.has(c.row)) {
          const key = `${c.app}:${c.sheet}`;
          also.set(key, { ...words, count: (also.get(key)?.count ?? 0) + 1 });
        } else if (c.op === "change") {
          for (const col of sheet.columns.filter((x) => x.type !== "computed" && c.before?.[x.id] != null && c.after?.[x.id] == null)) {
            const key = `${c.app}:${c.sheet}:${col.id}`;
            kept.set(key, { ...words, column: col.name, count: (kept.get(key)?.count ?? 0) + 1 });
          }
        }
      }
      out = { rows, alsoDeleted: [...also.values()], alsoEmptied: [...kept.values()] };
      throw new Rollback();
    })
    .catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
  return out;
}
