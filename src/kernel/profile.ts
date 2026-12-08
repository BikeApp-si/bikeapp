import { canAtAll, type Call } from "./call.ts";
import { rowsOf } from "./reads.ts";
import { stepColumn } from "./steps.ts";

// From Bike 1's server/kernel/profile.ts. Counts about an app's data, for the Customize advisor (C3): per sheet, how
// many rows, how many are empty in each question, and how often each choice or step is used. Counts only, never a
// value someone typed (no text, money, people or dates), and only over the rows the asking person may see.

export type SheetProfile = {
  sheet: string;
  rows: number;
  empty: Record<string, number>; // question → rows where it's empty (only questions with any)
  used: Record<string, { name: string; rows: number }[]>; // choice or step question → its most used, at most 8
};

const TOP = 8;
const blank = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);

export async function capabilityProfile(call: Call, appRef: string): Promise<SheetProfile[]> {
  const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef);
  if (!app) return [];
  const out: SheetProfile[] = [];
  for (const sheet of app.file.sheets) {
    if (sheet.kind === "lines") continue;
    if (!(await canAtAll(call, app, sheet, "see"))) continue;
    const rows = await rowsOf(call, app, sheet);
    const empty: Record<string, number> = {};
    for (const c of sheet.columns.filter((x) => x.type !== "computed")) {
      const n = rows.filter((r) => blank(r.data[c.id])).length;
      if (n) empty[c.name] = n;
    }
    const used: Record<string, { name: string; rows: number }[]> = {};
    const step = stepColumn(sheet);
    for (const c of sheet.columns.filter((x) => x.type === "choice" || x.id === step?.id)) {
      const names = new Map((c.type === "step" ? (sheet.steps ?? []) : (c.options ?? [])).map((o) => [o.id, o.name]));
      const counts = new Map<string, number>();
      for (const r of rows) {
        const v = r.data[c.id];
        if (typeof v === "string" && names.has(v)) counts.set(v, (counts.get(v) ?? 0) + 1);
      }
      // Most used first, then by id, as Bike 1's query orders them; only names the app defines.
      const list = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TOP).map(([id, n]) => ({ name: names.get(id)!, rows: n }));
      if (list.length) used[c.name] = list;
    }
    out.push({ sheet: sheet.name, rows: rows.length, empty, used });
  }
  return out;
}
