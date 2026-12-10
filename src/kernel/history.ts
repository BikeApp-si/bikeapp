// A row's own History (Bike 1's M22, F10), read from the change sets that touched it: newest first, only for people
// who may see the row. Each change is a sentence written from that change set's own before and after of this row;
// what a rule did is said as "A rule" with the rule's own words to admins, and only its changes of this row to others.
import type { Sheet } from "../appfile/file.ts";
import { displayValue, formatDate, formatDay, formatMoney, dayIn, US, type Formats } from "../lib/format.ts";
import { appsFor, findRow } from "./reads.ts";
import type { Call } from "./call.ts";

export type HistoryItem = { kind: "note" | "change"; at: Date; when: string; who: string; text: string };

const AT_MOST = 200;

// A stored value as people read it.
function shown(sheet: Sheet, columnId: string, v: unknown, names: (col: string, v: string) => string, fmt: Formats): string {
  if (v === null || v === undefined || v === "") return "—";
  const c = sheet.columns.find((x) => x.id === columnId);
  if (c?.type === "money" && typeof v === "number") return formatMoney(v, fmt);
  if ((c?.type === "date" || c?.type === "datetime") && typeof v === "string") return c.type === "datetime" ? displayValue(c, v, {}, fmt) : formatDate(v.slice(0, 10), fmt);
  if (c?.type === "choice") return c.options?.find((o) => o.id === v)?.name ?? String(v);
  if (c?.type === "person" || c?.type === "link") return names(columnId, String(v));
  if (c?.type === "days" && typeof v === "number") return `${v} ${v === 1 ? "day" : "days"}`;
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// "Oct 27, 4:12 PM" in the company's time zone; the year too when it isn't this one.
export function whenIn(timeZone: string, today: string, fmt: Formats = US) {
  return (at: Date) => {
    const day = dayIn(at, timeZone);
    const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(at);
    return `${day.slice(0, 4) === today.slice(0, 4) ? formatDay(day, fmt) : formatDate(day, fmt)}, ${time}`;
  };
}

export async function rowHistory(call: Call, rowId: string, opts: { timeZone?: string; formats?: Formats } = {}): Promise<HistoryItem[]> {
  const { app, sheet } = await findRow(call, rowId, await appsFor(call)); // refused when the person can't see it
  const s = `"${call.setup.schema}"`;
  const fmt = opts.formats ?? US;
  const admin = !!call.setup.people.get(call.ctx.person)?.admin;
  const when = whenIn(opts.timeZone ?? "UTC", call.ctx.today, fmt);
  const step = (id: unknown) => sheet.steps?.find((x) => x.id === id)?.name ?? String(id ?? "");
  const stepCol = sheet.columns.find((c) => c.type === "step")?.id;
  const names = (col: string, v: string) => {
    const c = sheet.columns.find((x) => x.id === col);
    return c?.type === "person" ? (call.setup.people.get(v)?.name ?? "Someone") : "a row";
  };
  const changes = await call.tx.unsafe<{ change_set: string; n: number; op: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; by_rule: boolean; at: Date; who: string | null; agent: string | null; bulk: number }[]>(
    `select c.change_set, c.n, c.op, c.before, c.after, c.by_rule, cs.at, cs.who, cs.agent,
       (select count(distinct o.row_id)::int from ${s}.changes o where o.change_set = c.change_set and o.sheet = c.sheet and o.app = c.app and not o.by_rule) as bulk
     from ${s}.changes c join ${s}.change_sets cs on cs.id = c.change_set
     where c.row_id = $1 order by cs.seq desc, c.n desc limit ${AT_MOST}`,
    [rowId],
  );
  const runs = await call.tx.unsafe<{ change_set: string; rule: string; did: string; on_date: string | null }[]>(
    `select change_set, rule, did, on_date::text from ${s}.rule_runs where row_id = $1 and app = $2`,
    [rowId, app.id],
  );
  const ruleText = (id: string) => app.file.rules.find((r) => r.id === id)?.text ?? "A rule";
  const items: HistoryItem[] = [];
  const told = new Set<string>();
  for (const c of changes) {
    const person = c.who ? (call.setup.people.get(c.who)?.name ?? "Someone") : "Bike";
    const who = c.by_rule ? "A rule" : c.agent ? `${person}'s agent` : person;
    let texts: string[] = [];
    // A repeating rule added this row on a date of its schedule (Bike 1's M32, m32-b).
    const repeat = c.by_rule && c.op === "add" ? runs.find((r) => r.change_set === c.change_set && r.on_date) : undefined;
    if (repeat) texts = [admin ? `Added: “${ruleText(repeat.rule).replace(/\.$/, "")}”` : "Added by a rule"];
    else if (c.by_rule && admin) {
      // An admin reads the rule's own words once per change set, with what it did.
      if (told.has(c.change_set)) continue;
      told.add(c.change_set);
      texts = runs.filter((r) => r.change_set === c.change_set && !r.did.startsWith("nothing") && r !== runs.find((x) => x.change_set === c.change_set && x.on_date)).map((r) => `“${ruleText(r.rule)}”: ${r.did}`);
    } else if (c.op === "add") texts = ["Created"];
    else if (c.op === "delete") texts = ["Deleted"];
    else {
      const before = c.before ?? {};
      const after = c.after ?? {};
      if (stepCol && !same(before[stepCol], after[stepCol])) texts.push(before[stepCol] ? `Moved from ${step(before[stepCol])} to ${step(after[stepCol])}` : `Moved to ${step(after[stepCol])}`);
      const changed = sheet.columns.filter((col) => col.type !== "step" && col.type !== "computed" && !same(before[col.id], after[col.id]));
      if (changed.length && c.bulk > 1) texts.push(`${changed.map((col) => col.name).join(", ")} changed, with others`);
      else if (changed.length) texts.push(changed.map((col) => `${col.name} ${shown(sheet, col.id, before[col.id], names, fmt)} → ${shown(sheet, col.id, after[col.id], names, fmt)}`).join(" · "));
    }
    for (const text of texts) items.push({ kind: "change", at: c.at, when: when(c.at), who, text });
  }
  // Its notes (notes.ts), each where it was posted among the changes.
  const notes = await call.tx.unsafe<{ at: Date; author: string; text: string }[]>(`select at, author, text from ${s}.notes where row_id = $1 order by seq desc limit ${AT_MOST}`, [rowId]);
  for (const n of notes) items.push({ kind: "note", at: new Date(n.at), when: when(new Date(n.at)), who: call.setup.people.get(n.author)?.name ?? "Someone", text: n.text });
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, AT_MOST);
}
