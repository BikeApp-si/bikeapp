import { describe, expect, it } from "vitest";
import { validateFile } from "../src/appfile/validate.ts";
import { compileCompany, PEOPLE } from "../src/tables/compile.ts";
import { createSql } from "../src/tables/ddl.ts";
import { corpus, parse } from "./corpus.ts";

describe("Bike 1's app files", () => {
  for (const c of corpus()) {
    describe(c.company, () => {
      const apps = c.apps.map(parse);
      const tables = compileCompany(apps);

      it("all read as app files and compile", () => {
        expect(apps.length).toBeGreaterThan(0);
        expect(tables.length).toBe(apps.reduce((n, a) => n + a.file.sheets.length, 0));
      });

      it("pass Bike 1's checks of an app file, links between apps included", () => {
        for (const a of apps) {
          const others = new Map(apps.filter((o) => o.id !== a.id).map((o) => [o.id, o.file]));
          const r = validateFile(a.file, { selfId: a.id, others });
          expect(r.ok ? [] : r.errors, a.key).toEqual([]);
        }
      });

      it("link only to tables that exist, with names Postgres accepts", () => {
        const names = new Set([...tables.map((t) => t.name), PEOPLE]);
        for (const t of tables) {
          expect(t.name.length).toBeLessThanOrEqual(63);
          for (const col of t.columns) if (col.references) expect(names.has(col.references.table), `${t.name}.${col.name}`).toBe(true);
        }
        expect(createSql("co_x", tables).length).toBeGreaterThan(tables.length);
      });
    });
  }
});
