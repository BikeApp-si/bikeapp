// Export data as CSV (9c), from Bike 1's kernel/export.ts: every sheet of an app the person can see, one CSV each
// (zipped when there are several), column names as headers, people, steps, choices, links and files written by name.
// Only rows they can see; the export is kept as an event for the Audit log.
import { strToU8, zipSync } from "fflate";
import type { Sheet } from "../appfile/file.ts";
import { toCsv } from "../lib/csv.ts";
import { displayValue } from "../lib/format.ts";
import { canAtAll, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { logEvent } from "./events.ts";
import { namesFor } from "./names.ts";
import { appsFor, listRows } from "./reads.ts";
import { companyFormats } from "./settings.ts";
import type { LoadedApp } from "./setup.ts";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "export";

// A cell a spreadsheet would run as a formula is written as text.
const safe = (v: string) => (/^[=+@\t\r]/.test(v) || /^-[^\d]/.test(v) ? `'${v}` : v);

async function sheetCsv(call: Call, app: LoadedApp, sheet: Sheet) {
  const list = await listRows(call, app.key, sheet.id);
  const { names, load } = await namesFor(call, app, sheet);
  await load(list);
  const formats = await companyFormats(call.tx, call.ctx.company);
  const body = list.map((r) => sheet.columns.map((c) => safe(displayValue(c, r.data[c.id], names, formats))));
  return { csv: toCsv([sheet.columns.map((c) => c.name), ...body]), rows: list.length };
}

export async function exportApp(call: Call, appRef: string): Promise<{ name: string; mime: string; body: Uint8Array }> {
  const app = (await appsFor(call)).find((a) => a.id === appRef || a.key === appRef);
  const sheets: Sheet[] = [];
  if (app) for (const s of app.file.sheets) if (await canAtAll(call, app, s, "see")) sheets.push(s);
  if (!app || !sheets.length) throw new KernelError("That app doesn't exist, or you can't see it.");
  const name = slug(app.file.name);
  const parts = [];
  for (const s of sheets) parts.push({ sheet: s, file: `${name}-${slug(s.name)}.csv`, ...(await sheetCsv(call, app, s)) });

  await logEvent(call.tx, call.ctx.company, {
    at: call.ctx.now ?? new Date(),
    who: call.ctx.person,
    agent: call.ctx.agent ?? null,
    app: app.id,
    event: "data.exported",
    details: { sheets: parts.map((p) => p.sheet.name), rows: parts.reduce((n, p) => n + p.rows, 0) },
  });

  if (parts.length === 1) return { name: parts[0]!.file, mime: "text/csv", body: strToU8(parts[0]!.csv) };
  return { name: `${name}.zip`, mime: "application/zip", body: zipSync(Object.fromEntries(parts.map((p) => [p.file, strToU8(p.csv)]))) };
}
