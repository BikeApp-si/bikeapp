// When each computed column is worked out, carried over from Bike 1 (server/kernel/compute.ts) as it is. Stored: in
// the write. Today: when read, as it uses today. Other: when read, with the database, as it reads other rows. A column
// is worked out no earlier than the columns it reads (G3: Overdue, which reads Owing and Due by now, is worked out
// when read too, after them).
import { readsOtherRows, usesToday, walk } from "../appfile/expr.ts";
import type { Column, Sheet } from "../appfile/file.ts";
import { evaluate } from "./evaluate.ts";

// Computed columns in the order they can be worked out: a column comes after the ones it reads.
export function computedInOrder(sheet: Sheet): Column[] {
  const computed = sheet.columns.filter((c) => c.type === "computed" && c.expr);
  const out: Column[] = [];
  const seen = new Set<string>();
  const visit = (c: Column) => {
    if (seen.has(c.id)) return;
    seen.add(c.id);
    for (const node of walk(c.expr!)) {
      const dep = typeof node === "object" && node !== null && "col" in node ? computed.find((d) => d.id === node.col) : undefined;
      if (dep) visit(dep);
    }
    out.push(c);
  };
  computed.forEach(visit);
  return out;
}

export type WorkedOut = "stored" | "today" | "other";
const RANK: Record<WorkedOut, number> = { stored: 0, today: 1, other: 2 };

export function workedOut(sheet: Sheet): Map<string, WorkedOut> {
  const out = new Map<string, WorkedOut>();
  for (const c of computedInOrder(sheet)) {
    let when: WorkedOut = readsOtherRows(c.expr!) ? "other" : usesToday(c.expr!) ? "today" : "stored";
    for (const node of walk(c.expr!)) {
      const dep = typeof node === "object" && node !== null && "col" in node && !("via" in node && node.via) ? out.get(String(node.col)) : undefined;
      if (dep && RANK[dep] > RANK[when]) when = dep;
    }
    out.set(c.id, when);
  }
  return out;
}

// Stored: worked out in the write; the rest are worked out when read.
export const stored = (sheet: Sheet, c: Column) => workedOut(sheet).get(c.id) === "stored";

export function round(c: Column, v: unknown): unknown {
  if (typeof v !== "number") return v ?? null;
  return c.result === "money" || c.result === "days" ? Math.round(v) : v;
}

// A row as read: its stored values plus the computed columns that depend on today. Those that read other rows are
// added with the database (kernel/env.ts).
export function withToday(sheet: Sheet, data: Record<string, unknown>, today: string): Record<string, unknown> {
  const out = { ...data };
  const when = workedOut(sheet);
  for (const c of computedInOrder(sheet)) {
    if (when.get(c.id) !== "today") continue;
    const v = round(c, evaluate(c.expr!, { value: (col) => out[col], today }));
    if (v !== null) out[c.id] = v;
  }
  return out;
}
