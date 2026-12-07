// A sheet's checks on a person's new row ("Within your balance"). A check that isn't met refuses the add, with its
// name and the condition in plain words, as Bike 1 says it.
import type { Sheet } from "../appfile/file.ts";
import { evaluate } from "../expr/evaluate.ts";
import { renderExpr } from "../expr/render.ts";
import type { Call, Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { envFor, withOtherRows } from "./env.ts";
import type { LoadedApp } from "./setup.ts";

export type CheckResult = { name: string; ok: boolean; reason: string | null };

export async function runChecks(call: Call, app: LoadedApp, sheet: Sheet, rowId: string | null, data: Data): Promise<CheckResult[]> {
  const full = await withOtherRows(call, app, sheet, rowId, data);
  const words = {
    column: (id: string) => sheet.columns.find((c) => c.id === id),
    otherColumn: (sheetId: string, column: string) => {
      const other = app.file.sheets.find((s) => s.id === sheetId);
      return { sheet: other?.name ?? sheetId, column: other?.columns.find((c) => c.id === column)?.name ?? column };
    },
    personName: (id: string) => call.setup.people.get(id)?.name,
  };
  const out: CheckResult[] = [];
  for (const c of sheet.checks ?? []) {
    const ok = evaluate(c.condition, await envFor(call, app, sheet, rowId, full, [c.condition])) === true;
    out.push({ name: c.name, ok, reason: ok ? null : `${c.name}: it needs ${renderExpr(c.condition, words)}.` });
  }
  return out;
}

export async function mustPass(call: Call, app: LoadedApp, sheet: Sheet, rowId: string, data: Data) {
  const failed = (await runChecks(call, app, sheet, rowId, data)).filter((c) => !c.ok);
  if (failed.length) throw new KernelError(failed[0]!.reason!, failed.map((f) => f.reason!));
}
