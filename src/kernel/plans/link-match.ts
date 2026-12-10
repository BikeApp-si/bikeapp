// Links from an export's ids (Dec 10): a build brings each file's rows into a sheet, but a link question can't
// be read from one cell, so the rows came in unlinked. This finds them, from the files alone and only by exact values:
//   1. which file line each row came from: every text value the row keeps is a cell of that line (in order, so two
//      identical lines pair with two identical rows);
//   2. for each link question, the file column whose values are another file's key: a column of the linked sheet's file
//      whose values are all different (an id, a number, a unique name), and which the values match almost everywhere.
// A value that matches no row is listed, never guessed; two columns that would link differently link nothing. Pure.
import type { Column, Sheet } from "../../appfile/file.ts";

export type LinkSheet = { app: string; key: string; sheet: Sheet; rows: { id: string; data: Record<string, unknown> }[] };
export type LinkTable = { file: string; table: string[][] };
export type FoundLink = {
  app: string;
  sheet: Sheet;
  column: Column;
  from: string; // the file column it is read from
  file: string;
  to: LinkSheet;
  set: { row: string; target: string }[];
  unmatched: { row: string; value: string }[]; // row ids, with the value no row has
};
export type LinkResult = { links: FoundLink[]; skipped: { sheet: Sheet; column: Column; why: string }[] };

const TEXT = new Set(["text", "long_text", "email", "phone", "url"]);
const norm = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
// A cell that stands for nothing ("-", "—", "n/a", "none") is no id: left out of the counts, as an empty cell is.
const BLANK = new Set(["n/a", "na", "none", "null", "nil"]);
const idOf = (v: unknown) => {
  const s = norm(v);
  return !s || BLANK.has(s) || !/[\p{L}\p{N}]/u.test(s) ? "" : s;
};
// How much of a column must match before a near miss is said, rather than passed over.
const NEAR = 0.5;
// How much of a column must match for it to be a link, and how close a second column may come before it's unclear.
const ENOUGH = 0.8;
const CLOSE = 0.05;

// Each row's file line, or none. Rows with no text value can't be placed.
export function linesOf(sheet: Sheet, rows: LinkSheet["rows"], table: string[][]): Map<string, number> {
  const lines = table.slice(1);
  const cells = lines.map((l) => new Set(l.map(norm).filter(Boolean)));
  const byCell = new Map<string, number[]>();
  cells.forEach((set, i) => set.forEach((c) => (byCell.get(c) ?? byCell.set(c, []).get(c)!).push(i)));
  const used = new Set<number>();
  const out = new Map<string, number>();
  const texts = sheet.columns.filter((c) => TEXT.has(c.type));
  for (const r of rows) {
    const needed = texts.map((c) => norm(r.data[c.id])).filter(Boolean);
    if (!needed.length) continue;
    const rarest = needed.reduce((a, b) => ((byCell.get(a)?.length ?? 0) <= (byCell.get(b)?.length ?? 0) ? a : b));
    const line = (byCell.get(rarest) ?? []).find((i) => !used.has(i) && needed.every((n) => cells[i]!.has(n)));
    if (line === undefined) continue;
    used.add(line);
    out.set(r.id, line);
  }
  return out;
}

// The file a sheet's rows came from: the one most of its rows are found in.
function sourceOf(s: LinkSheet, tables: LinkTable[]): { table: LinkTable; lines: Map<string, number> } | null {
  let best: { table: LinkTable; lines: Map<string, number> } | null = null;
  for (const t of tables) {
    const lines = linesOf(s.sheet, s.rows, t.table);
    if (lines.size >= Math.max(1, Math.ceil(s.rows.length * 0.9)) && (!best || lines.size > best.lines.size)) best = { table: t, lines };
  }
  return best;
}

type Source = { s: LinkSheet; table: LinkTable; lines: Map<string, number> };

// A file's key columns over the rows it brought: value → row id, for columns whose values are all different.
function keysOf(src: Source): Map<number, Map<string, string>> {
  const out = new Map<number, Map<string, string>>();
  const header = src.table.table[0] ?? [];
  for (let k = 0; k < header.length; k++) {
    const m = new Map<string, string>();
    let unique = true;
    for (const [row, line] of src.lines) {
      const v = idOf(src.table.table[line + 1]?.[k]);
      if (!v) continue;
      if (m.has(v)) {
        unique = false;
        break;
      }
      m.set(v, row);
    }
    if (unique && m.size) out.set(k, m);
  }
  return out;
}

export function findLinks(sheets: LinkSheet[], tables: LinkTable[]): LinkResult {
  const sources = new Map<Sheet, Source>();
  for (const s of sheets) {
    if (!s.rows.length) continue;
    const found = sourceOf(s, tables);
    if (found) sources.set(s.sheet, { s, ...found });
  }
  const keys = new Map<Sheet, Map<number, Map<string, string>>>();
  const keyOf = (src: Source) => keys.get(src.s.sheet) ?? keys.set(src.s.sheet, keysOf(src)).get(src.s.sheet)!;
  const result: LinkResult = { links: [], skipped: [] };

  for (const [sheet, src] of sources) {
    const header = src.table.table[0] ?? [];
    const chosen: { link: FoundLink; c: number }[] = [];
    for (const column of sheet.columns.filter((c) => c.type === "link" && c.link)) {
      const tSheet = targetSheet(sheets, src.s.app, column);
      const to = tSheet && sheets.find((x) => x.sheet === tSheet);
      const toSrc = to && sources.get(to.sheet);
      if (!to || !toSrc) continue;
      const toKeys = keyOf(toSrc);
      // Each file column against each key column: how many of its values are a key.
      const scored: { c: number; k: number; score: number; hits: number; map: Map<string, string> }[] = [];
      let near: { c: number; score: number; hits: number; of: number } | null = null;
      for (let c = 0; c < header.length; c++) {
        const values: string[] = [];
        for (const line of src.lines.values()) {
          const v = idOf(src.table.table[line + 1]?.[c]);
          if (v) values.push(v);
        }
        if (!values.length) continue;
        for (const [k, map] of toKeys) {
          if (toSrc === src && k === c) continue; // a row's own id isn't a link to itself
          const hits = values.filter((v) => map.has(v)).length;
          const score = hits / values.length;
          if (score >= ENOUGH) scored.push({ c, k, score, hits, map });
          else if (score >= NEAR && (!near || score > near.score)) near = { c, score, hits, of: values.length };
        }
      }
      scored.sort((a, b) => b.score - a.score || b.hits - a.hits);
      const best = scored[0];
      if (!best) {
        if (near) result.skipped.push({ sheet, column, why: `only ${near.hits.toLocaleString("en-US")} of ${near.of.toLocaleString("en-US")} ${header[near.c]} values are in ${to.sheet.name}` });
        continue;
      }
      // A second column that comes close but links rows elsewhere makes it unclear: nothing is linked.
      const targets = (c: number, map: Map<string, string>) => [...src.lines].map(([row, line]) => [row, map.get(idOf(src.table.table[line + 1]?.[c])) ?? null] as const);
      const mine = new Map(targets(best.c, best.map));
      const rival = scored.find((x) => x.c !== best.c && best.score - x.score <= CLOSE && targets(x.c, x.map).some(([row, t]) => t && mine.get(row) && mine.get(row) !== t));
      if (rival) {
        result.skipped.push({ sheet, column, why: `${header[best.c]} and ${header[rival.c]} both look like ${column.name.toLowerCase()} and don't agree` });
        continue;
      }
      const link: FoundLink = { app: src.s.app, sheet, column, from: header[best.c] ?? "", file: src.table.file, to, set: [], unmatched: [] };
      const byId = new Map(src.s.rows.map((x) => [x.id, x]));
      for (const [row, line] of src.lines) {
        const raw = (src.table.table[line + 1]?.[best.c] ?? "").trim();
        if (!idOf(raw)) continue;
        const target = best.map.get(idOf(raw));
        const r = byId.get(row)!;
        if (r.data[column.id]) continue; // already linked: kept as it is
        if (target) link.set.push({ row, target });
        else link.unmatched.push({ row, value: raw });
      }
      chosen.push({ link, c: best.c });
    }
    // One file column read into two links to the same sheet can't say which is which.
    for (const x of chosen) {
      const twin = chosen.find((y) => y !== x && y.c === x.c && y.link.to === x.link.to);
      if (twin) result.skipped.push({ sheet, column: x.link.column, why: `${x.link.from} could be ${x.link.column.name.toLowerCase()} or ${twin.link.column.name.toLowerCase()}` });
      else result.links.push(x.link);
    }
  }
  return result;
}

// The sheet a link question points to: in its own app, or in the app it names.
function targetSheet(sheets: LinkSheet[], app: string, column: Column): Sheet | undefined {
  const ref = column.link!.capability;
  const inApp = ref === undefined ? sheets.filter((s) => s.app === app) : sheets.filter((s) => s.app === ref || `@app:${s.key}` === ref);
  return inApp.find((s) => s.sheet.id === column.link!.sheet)?.sheet;
}
