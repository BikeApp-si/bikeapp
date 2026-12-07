import type { Call } from "../call.ts";
import { appsFor, listRows } from "../reads.ts";

// What prompt 7 may know about the data besides its structure, from Bike 1's report/facts.ts: how many rows each
// sheet has and the range of each date column, as the admin sees them. Counts, never rows (so 11g can say "Spend only
// has expenses from Jul 1, 2026").
export async function reportFacts(call: Call, asOf = call.ctx.now ?? new Date()) {
  const out: { capability: string; sheet: string; rows: number; dates: Record<string, [string, string]> }[] = [];
  for (const app of await appsFor(call)) {
    for (const sheet of app.file.sheets) {
      const list = (await listRows(call, app.id, sheet.id)).filter((r) => r.createdAt.getTime() <= asOf.getTime());
      const dates: Record<string, [string, string]> = {};
      for (const col of sheet.columns.filter((x) => x.type === "date")) {
        const vs = list.map((r) => r.data[col.id]).filter((v): v is string => typeof v === "string").sort();
        if (vs.length) dates[col.name] = [vs[0]!, vs.at(-1)!];
      }
      out.push({ capability: app.file.name, sheet: sheet.name, rows: list.length, dates });
    }
  }
  return out;
}
