import type { Action, Rule, Sheet } from "../appfile/file.ts";
import { evaluate } from "../expr/evaluate.ts";
import { displayValue } from "../lib/format.ts";
import { callFormats } from "./settings.ts";
import { q } from "../tables/ddl.ts";
import { allows, rolesOf } from "./access.ts";
import { linkTarget, titleOf, tryLoad, type Call, type Data } from "./call.ts";
import { envFor, withOtherRows } from "./env.ts";
import { fromColumns, tableOf, type LoadedApp } from "./setup.ts";

// A digest, from Bike 1's digest.ts (N3): one email per run instead of one per row ("every morning at 7, email Priya
// the open deals whose next action is today or earlier"). The morning job (repeats.ts) calls it once on the day of a
// rule that repeats every day, at its hour: the rows of the rule's sheet its condition holds for today, each person
// getting only those they may see, with the title and the columns it names, as Bike shows them. No email for a
// person with none. Dates and money read as in the US until a company keeps its own formats.

export type DigestMail = {
  title: string;
  app: string;
  appId: string;
  sheetId: string;
  on: string; // YYYY-MM-DD
  columns: string[]; // the headers, the row's title first
  rows: { rowId: string; cells: string[] }[];
};

type Digest = Extract<Action, { kind: "digest" }>;

export async function sendDigest(call: Call, app: LoadedApp, sheet: Sheet, rule: Rule, a: Digest, on: string): Promise<string> {
  const found: { id: string; data: Data; parent: string | null }[] = [];
  for (const r of await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} order by __seq`)) {
    const id = r.__id as string;
    const data = await withOtherRows(call, app, sheet, id, fromColumns(sheet, r));
    if (rule.condition && evaluate(rule.condition, await envFor(call, app, sheet, id, data, [rule.condition])) !== true) continue;
    found.push({ id, data, parent: (r.__parent as string | undefined) ?? null });
  }
  const columns = a.columns.map((id) => sheet.columns.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => !!c && c.id !== sheet.titleColumn);
  const lines: { row: (typeof found)[number]; cells: string[] }[] = [];
  for (const r of found) {
    const cells = [await titleOf(call, app, sheet, r.data)];
    for (const c of columns) cells.push(await cellOf(call, app, sheet, c, r.data[c.id]));
    lines.push({ row: r, cells });
  }
  const sent: string[] = [];
  const header = [sheet.columns.find((c) => c.id === sheet.titleColumn)?.name ?? sheet.name, ...columns.map((c) => c.name)];
  for (const personId of a.people) {
    const person = call.setup.people.get(personId);
    if (!person) continue;
    const roles = await rolesOf(call.tx, call.setup, app, personId);
    const mine = [];
    for (const l of lines) if (await allows(call.tx, call.setup, app, roles, personId, "see", { sheet, data: l.row.data, parent: l.row.parent })) mine.push(l);
    if (!mine.length) continue;
    const mail: DigestMail = { title: a.title, app: app.file.name, appId: app.id, sheetId: sheet.id, on, columns: header, rows: mine.map((l) => ({ rowId: l.row.id, cells: l.cells })) };
    await call.tx.unsafe(`insert into ${q(call.setup.schema)}.outbox (person, kind, payload) values ($1, 'digest', $2)`, [personId, call.tx.json(mail as never)]);
    sent.push(`${mine.length} ${mine.length === 1 ? (sheet.row?.one ?? "row") : (sheet.row?.many ?? "rows")} to ${person.name}`);
  }
  return sent.length ? `emailed ${sent.join(", ")}` : "nothing to send";
}

// One cell as Bike shows it: a step's name, a person's name, a linked row's title, a formatted value.
async function cellOf(call: Call, app: LoadedApp, sheet: Sheet, c: Sheet["columns"][number], v: unknown): Promise<string> {
  if (c.type === "step") return sheet.steps?.find((s) => s.id === v)?.name ?? "";
  let row = "";
  if (c.type === "link" && typeof v === "string") {
    const t = linkTarget(call, app, c);
    const linked = t ? await tryLoad(call, t.app, t.sheet, v) : null;
    row = linked && t ? await titleOf(call, t.app, t.sheet, linked.data) : "";
  }
  return displayValue(c, v, { person: (id) => call.setup.people.get(id)?.name ?? "", row: () => row, file: () => "" }, await callFormats(call));
}
