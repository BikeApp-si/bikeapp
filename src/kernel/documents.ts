// A document saved with its lines as one unit (Bike 1's saveDocument): the document added or changed, each line
// given added or changed, and the lines left out removed, in one write through the one door. A line given by id must
// be one of this document's own: a line never moves to another document.
import type postgres from "postgres";
import { q } from "../tables/ddl.ts";
import { load, must, notRunning, type Call, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { appOf, loadSetup, sheetOf, tableOf } from "./setup.ts";
import { writeIn, type Ctx, type Op, type Written } from "./write.ts";

export type DocPart = { id?: string; values: Data };

export async function saveDocument(sql: postgres.Sql, ctx: Ctx, appRef: string, sheetId: string, doc: DocPart, lines: DocPart[]): Promise<Written> {
  return sql.begin(async (tx) => {
    const setup = await loadSetup(tx, ctx.company, ctx.today);
    const app = appOf(setup, appRef);
    const sheet = sheetOf(app, sheetId);
    const linesSheet = app.file.sheets.find((s) => s.kind === "lines" && s.parentSheet === sheet.id);
    if (sheet.kind !== "document" || !linesSheet) throw new KernelError(`${sheet.name} isn't a document with lines.`);
    let own: string[] = [];
    if (doc.id) {
      // A document the person can't see isn't said to exist, nor are its lines.
      const call: Call = { tx, setup, ctx, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
      const stored = await load(call, app, sheet, doc.id);
      await must(call, app, sheet, "see", stored.data, stored.parent);
      own = (await tx.unsafe<{ __id: string }[]>(`select __id from ${tableOf(setup, app, linesSheet)} where ${q("__parent")} = $1 order by __seq`, [doc.id])).map((r) => r.__id);
    }
    if (lines.some((l) => l.id && !own.includes(l.id))) throw new KernelError("A line can't move to another document.");
    const kept = new Set(lines.map((l) => l.id).filter(Boolean));
    const ops: Op[] = [doc.id ? { kind: "change", app: app.key, sheet: sheet.id, row: doc.id, values: doc.values } : { kind: "add", app: app.key, sheet: sheet.id, values: doc.values }];
    for (const id of own) if (!kept.has(id)) ops.push({ kind: "delete", app: app.key, sheet: linesSheet.id, row: id });
    for (const l of lines)
      ops.push(l.id ? { kind: "change", app: app.key, sheet: linesSheet.id, row: l.id, values: l.values } : { kind: "add", app: app.key, sheet: linesSheet.id, values: l.values, parent: doc.id ?? "$0" });
    return writeIn(tx, ctx, ops);
  });
}
