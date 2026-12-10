// 7c's "Drop the signed PDF", the kernel's side (Bike 1's server/kernel/read-into-fields.ts): what prompt 5's form mode
// may fill (a new row's plain fields, for someone who may add rows to the sheet), and its answer read the way an import
// reads a row's cells. A value the kernel can't read stays empty. Nothing is saved: the form is filled and the person
// creates the row. Freewheel keeps no uploaded files yet: the caller gives the document's text.
import type postgres from "postgres";
import type { Column, Sheet } from "../appfile/file.ts";
import { MONTHS } from "../lib/format.ts";
import { byName, norm } from "../lib/names.ts";
import { canAtAll } from "./call.ts";
import { KernelError } from "./company.ts";
import { asPerson } from "./reads.ts";
import { companyFormats } from "./settings.ts";

const FILLABLE = new Set(["text", "long_text", "number", "money", "percent", "date", "days", "person", "email", "phone", "url", "choice"]);

export type PeopleKeys = { byKey: ReadonlyMap<string, string>; names: ReadonlyMap<string, string> };

// People by full name, by a first name nobody else has, and by work email (Bike 1's import-check peopleKeys).
export function peopleKeys(people: { id: string; name: string; email: string }[]): PeopleKeys {
  const byKey = new Map<string, string>();
  const firsts = new Map<string, string[]>();
  for (const p of people) {
    byKey.set(norm(p.name), p.id);
    byKey.set(norm(p.email), p.id);
    const first = norm(p.name.split(" ")[0]!);
    firsts.set(first, [...(firsts.get(first) ?? []), p.id]);
  }
  for (const [first, ids] of firsts) if (ids.length === 1 && !byKey.has(first)) byKey.set(first, ids[0]!);
  return { byKey, names: new Map(people.map((p) => [p.id, p.name])) };
}

// needFile: a dropped document goes in the form's file question; an email's sheet (email-in.ts) may have none.
export async function formReading(sql: postgres.Sql, ctx: { company: string; person: string; now?: Date }, appRef: string, sheetId: string, opts: { needFile?: boolean } = {}) {
  return asPerson(sql, ctx.company, ctx.person, ctx.now ?? new Date(), async (call) => {
    const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef);
    const sheet = app?.file.sheets.find((s) => s.id === sheetId);
    if (!app || !sheet || !(await canAtAll(call, app, sheet, "add"))) throw new KernelError("You can't add rows here.");
    const fileColumn = sheet.columns.find((c) => c.type === "file");
    if (!fileColumn && opts.needFile !== false) throw new KernelError("This form takes no document.");
    const people = [...call.setup.people].map(([id, p]) => ({ id, name: p.name, email: p.email }));
    return {
      app: app.id,
      capability: app.file.name,
      sheet,
      rowName: sheet.row?.one ?? "row",
      fileColumn: fileColumn?.id ?? null,
      columns: sheet.columns.filter((c) => FILLABLE.has(c.type)).map((c) => ({ name: c.name, type: c.type, ...(c.options ? { choices: c.options.map((o) => o.name) } : {}) })),
      people: people.map((p) => p.name).sort(),
      keys: peopleKeys(people),
      formats: await companyFormats(call.tx, ctx.company),
    };
  });
}
export type FormReading = Awaited<ReturnType<typeof formReading>>;

// ---- One value, read as an import reads a cell (Bike 1's import-check, with the dates as YYYY-MM-DD).

const pad = (n: number) => String(n).padStart(2, "0");
const valid = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};
const MONTH = MONTHS.map((m) => m.toLowerCase());

function readDate(s: string): string | null {
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(+m[1]!, +m[2]!, +m[3]!);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return valid(+m[3]!, +m[1]!, +m[2]!);
  m = s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/);
  if (m) return MONTH.indexOf(m[1]!.toLowerCase()) + 1 ? valid(+m[3]!, MONTH.indexOf(m[1]!.toLowerCase()) + 1, +m[2]!) : null;
  m = s.match(/^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.?,? (\d{4})$/);
  if (m) return MONTH.indexOf(m[2]!.toLowerCase()) + 1 ? valid(+m[3]!, MONTH.indexOf(m[2]!.toLowerCase()) + 1, +m[1]!) : null;
  return null;
}

function readAmount(v: string): number | null {
  const s = v.replace(/[\p{Sc},\s]/gu, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) : null;
}

function readCell(c: Column, v: string, keys: PeopleKeys): { value: unknown } | null {
  switch (c.type) {
    case "money": {
      const n = readAmount(v);
      return n === null ? null : { value: n };
    }
    case "number": case "days": case "percent": {
      const n = Number(v.replace(/[,%\s]/g, ""));
      return Number.isFinite(n) ? { value: n } : null;
    }
    case "date": {
      const d = readDate(v);
      return d ? { value: d } : null;
    }
    case "person": {
      const id = keys.byKey.get(norm(v));
      return id ? { value: id } : null;
    }
    case "choice": {
      const o = byName(c.options, v);
      return o ? { value: o.id } : null;
    }
    default:
      return { value: v };
  }
}

// The answer as the form's values: each one read as an import reads a cell (dates, amounts, people, choices). As in
// Bike 1's import, a required field it can't read leaves the whole form empty.
export function fieldsFrom(sheet: Sheet, answer: { column: string; value: string }[], keys: PeopleKeys): { values: Record<string, unknown>; unread: string[] } {
  const usable = answer.flatMap((a) => {
    const c = byName(sheet.columns, a.column);
    return c && FILLABLE.has(c.type) && a.value.trim() ? [{ c, v: a.value.trim() }] : [];
  });
  let values: Record<string, unknown> = {};
  for (const { c, v } of usable) {
    const got = readCell(c, v, keys);
    if (got) values[c.id] = got.value;
    else if (c.required) {
      values = {};
      break;
    }
  }
  const filled = new Set(Object.keys(values));
  return { values, unread: usable.filter(({ c }) => !filled.has(c.id)).map(({ c }) => c.name) };
}
