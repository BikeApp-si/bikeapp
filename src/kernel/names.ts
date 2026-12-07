// The names a row's values read as: people, steps, the rows its links point at (only those the person can see) and
// the files it holds. The Data tab, the record and the export read values with them (Bike 1's views.ts namesFor).
import type { Sheet } from "../appfile/file.ts";
import { linkTarget, titleOf, tryLoad, may, type Call } from "./call.ts";
import type { Row } from "./reads.ts";
import type { LoadedApp } from "./setup.ts";

export async function namesFor(call: Call, app: LoadedApp, sheet: Sheet) {
  const linked = new Map<string, string>();
  const files = new Map<string, string>();
  return {
    names: {
      person: (id: string) => call.setup.people.get(id)?.name,
      step: (id: string) => sheet.steps?.find((s) => s.id === id)?.name,
      row: (id: string) => linked.get(id),
      file: (id: string) => files.get(id) ?? "File",
    },
    // Links and files are read ahead of drawing, since a linked row's title and a file's name are in the database.
    async load(rows: Row[]) {
      for (const c of sheet.columns.filter((x) => x.type === "link")) {
        const t = linkTarget(call, app, c);
        if (!t) continue;
        for (const r of rows) {
          const id = r.data[c.id];
          if (typeof id !== "string" || linked.has(id)) continue;
          const found = await tryLoad(call, t.app, t.sheet, id);
          linked.set(id, found && (await may(call, t.app, t.sheet, "see", found)) ? await titleOf(call, t.app, t.sheet, found.data) : "");
        }
      }
      const ids = [...new Set(rows.flatMap((r) => sheet.columns.filter((c) => c.type === "file").map((c) => r.data[c.id])).filter((v): v is string => typeof v === "string"))];
      if (ids.length)
        for (const f of await call.tx.unsafe<{ id: string; name: string }[]>(`select id::text, name from "${call.setup.schema}".chat_files where id::text = any($1::text[])`, [ids])) files.set(f.id, f.name);
    },
  };
}
