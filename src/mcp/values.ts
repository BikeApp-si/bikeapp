// Values as an agent writes them, by question name ("Value a year": 41000, "Owner": "Priya"), into the values the
// kernel stores (column ids, cents, choice and person ids), and rows back the way a person reads them. From Bike 1's
// server/mcp/values.ts. The kernel still checks every value on the write; this only translates, and says plainly
// what it can't read.
import { keptByKernel, type Column, type Sheet } from "../appfile/file.ts";
import { displayValue, MONTHS, US, type Formats } from "../lib/format.ts";
import { KernelError } from "../kernel/company.ts";

import { byName, norm } from "../lib/names.ts";
export { byName, norm };

type Person = { id: string; name: string; email: string };
// A linked row by its title, among the rows of the sheet the link points at that this person can see.
export type FindLinked = (column: Column, title: string) => Promise<string[]>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type People = { byKey: Map<string, string>; names: Map<string, string> };

// People by full name, work email, or a first name only one person has.
function peopleKeys(people: Person[]): People {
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

const pad = (n: number) => String(n).padStart(2, "0");
const valid = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};

export function readDate(v: string): string | null {
  const s = v.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return valid(+m[1]!, +m[2]!, +m[3]!);
  m = s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/);
  if (m) {
    const month = MONTHS.map((x) => x.toLowerCase()).indexOf(m[1]!.toLowerCase()) + 1;
    return month ? valid(+m[3]!, month, +m[2]!) : null;
  }
  return null;
}

export function readAmount(v: string): number | null {
  const s = v.replace(/[\p{Sc},\s]/gu, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) : null;
}

export function columnFor(sheet: Sheet, key: string): Column | undefined {
  return sheet.columns.find((c) => c.id === key) ?? byName(sheet.columns, key);
}

class Problem {
  constructor(readonly text: string) {}
}

// steps: an import's rows may say their step (by name), as they were in the old system.
// adding: a new row (add_row) may name the step it starts at, which changes nothing; any other step is reached by moving it.
export async function valuesFrom(sheet: Sheet, given: Record<string, unknown>, people: Person[], findLinked: FindLinked, opts: { steps?: boolean; adding?: boolean } = {}): Promise<Record<string, unknown>> {
  const keys = peopleKeys(people);
  const out: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const [key, v] of Object.entries(given)) {
    const c = columnFor(sheet, key);
    if (!c) {
      problems.push(`${sheet.name} has no question called "${key}". Its questions: ${sheet.columns.filter((x) => x.type !== "computed").map((x) => x.name).join(", ")}.`);
      continue;
    }
    if (opts.adding && !opts.steps && c.type === "step") {
      const start = startingStep(c, sheet, v);
      if (start instanceof Problem) problems.push(start.text);
      continue;
    }
    const read = opts.steps && c.type === "step" ? stepFor(c, sheet, v) : await valueFor(c, sheet, v, keys, findLinked);
    if (read instanceof Problem) problems.push(read.text);
    else out[c.id] = read;
  }
  if (problems.length) throw new KernelError(problems[0]!, problems);
  return out;
}

function stepFor(c: Column, sheet: Sheet, v: unknown): unknown {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim();
  const step = sheet.steps?.find((x) => x.id === s) ?? byName(sheet.steps, s);
  return step ? step.id : new Problem(`${c.name} must be one of ${sheet.steps?.map((x) => x.name).join(", ")}.`);
}

// A new row starts at the sheet's first step: naming it is fine, naming another says how to get there.
function startingStep(c: Column, sheet: Sheet, v: unknown): Problem | null {
  const start = sheet.steps?.find((x) => x.start);
  const given = stepFor(c, sheet, v);
  if (given === null || given === start?.id) return null;
  if (given instanceof Problem) return given;
  return new Problem(`A new row starts at ${start?.name ?? "the first step"}. Add it without ${c.name}, then move it on with move_to_step.`);
}

async function valueFor(c: Column, sheet: Sheet, v: unknown, keys: People, findLinked: FindLinked): Promise<unknown> {
  const n = c.name;
  if (c.type === "computed" || keptByKernel(sheet, c.id)) return new Problem(`${n} is worked out by Bike and can't be filled in.`);
  if (c.type === "step") return new Problem(`${n} changes only by moving the row to another step (move_to_step).`);
  if (c.type === "file") return new Problem(`${n} takes a file, and files can't be added this way yet. Add it in Bike.`);
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim();
  switch (c.type) {
    case "number":
    case "percent":
    case "days": {
      const x = typeof v === "number" ? v : Number(s.replace(/[,\s%]/g, ""));
      return Number.isFinite(x) ? x : new Problem(`${n} must be a number.`);
    }
    case "money": {
      const x = typeof v === "number" ? Math.round(v * 100) : readAmount(s);
      return x ?? new Problem(`${n} must be an amount, like 41000 or 41000.50.`);
    }
    case "money_range": {
      const r = v as { from?: unknown; to?: unknown };
      const from = typeof r?.from === "number" ? Math.round(r.from * 100) : readAmount(String(r?.from ?? ""));
      const to = typeof r?.to === "number" ? Math.round(r.to * 100) : readAmount(String(r?.to ?? ""));
      return from !== null && to !== null ? { from, to } : new Problem(`${n} must be a range: {"from": 90000, "to": 120000}.`);
    }
    case "date":
      return readDate(s) ?? new Problem(`${n} must be a date, like 2026-12-31.`);
    case "choice": {
      const o = c.options?.find((x) => x.id === s) ?? byName(c.options, s);
      return o ? o.id : new Problem(`${n} must be one of ${c.options?.map((x) => x.name).join(", ")}.`);
    }
    case "person": {
      const id = keys.byKey.get(norm(s)) ?? (UUID.test(s) && keys.names.has(s.toLowerCase()) ? s.toLowerCase() : undefined);
      return id ?? new Problem(`${n} must be someone in People, by full name or work email. No one matches "${s}".`);
    }
    case "link": {
      if (UUID.test(s)) return s.toLowerCase();
      const found = await findLinked(c, s);
      if (found.length === 1) return found[0];
      return new Problem(found.length ? `${n}: more than one row is called "${s}". Give its id instead.` : `${n}: no row called "${s}" that you can see.`);
    }
    default:
      return typeof v === "string" ? v : s;
  }
}

export type Names = { people: (id: string) => string; rows: (id: string) => string };

// A row as a person reads it: its id, its step, and each filled question by name. raw: dates as YYYY-MM-DD and
// numbers and amounts as numbers, for an AI keeping files in step with Bike.
export function rowOut(sheet: Sheet, row: { id: string; data: Record<string, unknown> }, names: Names, raw = false, f: Formats = US) {
  const stepCol = sheet.columns.find((c) => c.type === "step");
  const step = stepCol ? sheet.steps?.find((s) => s.id === row.data[stepCol.id])?.name : undefined;
  const values: Record<string, string | number> = {};
  for (const c of sheet.columns) {
    if (c.type === "step" || c.hintFor) continue;
    const v = row.data[c.id];
    const plain = raw ? rawValue(c, v) : undefined;
    if (plain !== undefined) {
      values[c.name] = plain;
      continue;
    }
    const shown = displayValue(c, v, { person: names.people, row: names.rows, file: () => "" }, f);
    if (shown) values[c.name] = shown;
  }
  return { id: row.id, ...(step ? { step } : {}), values };
}

function rawValue(c: Column, v: unknown): string | number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  const kind = c.type === "computed" ? c.result : c.type;
  if ((kind === "number" || kind === "percent" || kind === "days") && typeof v === "number") return v;
  if (kind === "money" && typeof v === "number") return v / 100;
  if ((kind === "date" || kind === "datetime") && typeof v === "string") return v;
  return undefined;
}

// What a sheet asks: each question's name, type and what it takes.
export function questionsOf(sheet: Sheet, sheetName: (appRef: string | undefined, sheetId: string) => string) {
  return sheet.columns
    .filter((c) => !c.hintFor)
    .map((c) => ({
      name: c.name,
      type: c.type === "computed" ? `worked out (${c.result ?? "text"})` : c.type,
      ...(c.required ? { required: true } : {}),
      ...(c.options ? { choices: c.options.map((o) => o.name) } : {}),
      ...(c.type === "step" && sheet.steps ? { steps: sheet.steps.map((s) => s.name) } : {}),
      ...(c.link ? { linksTo: sheetName(c.link.capability, c.link.sheet) } : {}),
    }));
}
