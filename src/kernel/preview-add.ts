// What a new row would do, shown in its form before it is added (Bike 1's previewAdd, screens 8f and 8g): who it
// would wait on, and how the sheet's checks come out, or what is still missing. The row is added for real, with its
// rules, then everything is rolled back, so nothing is kept.
import type postgres from "postgres";
import { q } from "../tables/ddl.ts";
import { notRunning, type Call, type Data } from "./call.ts";
import { runChecks, type CheckResult } from "./checks.ts";
import { KernelError } from "./company.ts";
import { appOf, loadSetup, sheetOf } from "./setup.ts";
import { writeIn, type Ctx } from "./write.ts";

export type AddPreview = { goesTo: { id: string; name: string; why: string | null }[]; checks: CheckResult[]; problems: string[] };

class Rollback extends Error {}

export async function previewAdd(sql: postgres.Sql, ctx: Ctx, appRef: string, sheetId: string, values: Data): Promise<AddPreview> {
  let out: AddPreview = { goesTo: [], checks: [], problems: [] };
  await sql
    .begin(async (tx) => {
      try {
        // As a rule's way in, the checks don't refuse the row: they are reported instead.
        const made = await writeIn(tx, { ...ctx, way: "rule" }, [{ kind: "add", app: appRef, sheet: sheetId, values }]);
        const setup = await loadSetup(tx, ctx.company, ctx.today);
        const app = appOf(setup, appRef);
        const sheet = sheetOf(app, sheetId);
        const id = made.rows[0]!;
        const call: Call = { tx, setup, ctx, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
        const asked = await tx.unsafe<{ person: string; why: string | null }[]>(`select person, why from ${q(setup.schema)}.waits where row_id = $1 and cleared_at is null order by created_at`, [id]);
        // The why as the person adding it reads it: "your manager", when it is theirs.
        const mine = setup.people.get(ctx.person)?.name.split(" ")[0];
        const data = made.changes.find((c) => c.row === id)!.after!;
        out = {
          goesTo: asked.map((a) => ({ id: a.person, name: setup.people.get(a.person)?.name ?? "", why: a.why === `you are ${mine}’s manager` ? "your manager" : null })),
          checks: await runChecks(call, app, sheet, id, data),
          problems: [],
        };
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        out = { goesTo: [], checks: [], problems: e.errors };
      }
      throw new Rollback();
    })
    .catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
  return out;
}
