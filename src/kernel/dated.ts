// Dated sheets (Bike 1's M30): values kept by the date each starts (price lists, salaries, spending limits). For each
// key (a category, a product; or one series when the sheet has none) the row in force on a date is the one with the
// latest From on or before it. The kernel keeps each row's Until (the day before the next one for the same key
// starts), one row per key and From, and a row once it is in force: what applied on a past day never changes. A row
// still to come can be changed or deleted. Messages as Bike 1 words them.
import { datedOf, type Sheet } from "../appfile/file.ts";
import { addToDate } from "../expr/evaluate.ts";
import { formatDate } from "../lib/format.ts";
import { callFormats } from "./settings.ts";
import { q } from "../tables/ddl.ts";
import { nameOf, type Call, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { tableOf, type LoadedApp } from "./setup.ts";

const words = (sheet: Sheet) => sheet.row ?? { one: "row", many: "rows" };
const asDate = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export const keptInForce = (sheet: Sheet) => {
  const many = words(sheet).many;
  return `${many.charAt(0).toUpperCase() + many.slice(1)} already in force can't be changed. Add a new one from the date it changes.`;
};

// Whether a row has started: its From is today or earlier.
export const started = (sheet: Sheet, data: Data, today: string) => {
  const from = asDate(data[datedOf(sheet)!.from]);
  return !!from && from <= today;
};

// A row as the table reads it: in force today, still to come, or over.
export type DatedState = "now" | "later" | "past";
export function datedState(sheet: Sheet, data: Data, today: string): DatedState | undefined {
  const d = datedOf(sheet);
  if (!d) return undefined;
  const from = asDate(data[d.from]);
  const until = asDate(data[d.until]);
  if (!from || from > today) return "later";
  return until && until < today ? "past" : "now";
}

export function refuseInForce(call: Call, sheet: Sheet, data: Data) {
  if (datedOf(sheet) && started(sheet, data, call.setup.today)) throw new KernelError(keptInForce(sheet));
}

const keyOf = (sheet: Sheet, data: Data): string | null => {
  const k = datedOf(sheet)!.key;
  const v = k ? data[k] : null;
  return v === null || v === undefined ? null : String(v);
};

// The rows of one key (or of the series), as SQL and its value.
const sameKey = (sheet: Sheet, key: string | null, n: number): [string, unknown[]] => {
  const k = datedOf(sheet)!.key;
  if (!k) return ["", []];
  return key === null ? [` and ${q(k)} is null`, []] : [` and ${q(k)}::text = $${n}`, [key]];
};

async function lockKey(call: Call, app: LoadedApp, sheet: Sheet, key: string | null) {
  await call.tx.unsafe(`select pg_advisory_xact_lock(hashtext($1))`, [`dated:${call.setup.schema}:${app.id}:${sheet.id}:${key ?? ""}`]);
}

// Before a row is added or changed: its key locked, one row per key and From, and a change can't start it in the past.
export async function checkFrom(call: Call, app: LoadedApp, sheet: Sheet, data: Data, rowId: string | null): Promise<void> {
  const d = datedOf(sheet);
  if (!d) return;
  const from = asDate(data[d.from]);
  if (!from) return;
  if (rowId && from <= call.setup.today) throw new KernelError(`A ${words(sheet).one} can be changed only to start after today.`);
  const key = keyOf(sheet, data);
  await lockKey(call, app, sheet, key);
  const args: unknown[] = [from];
  let notSelf = "";
  if (rowId) (args.push(rowId), (notSelf = ` and __id <> $2`));
  const [match, keyArgs] = sameKey(sheet, key, args.length + 1);
  const [twin] = await call.tx.unsafe(`select 1 from ${tableOf(call.setup, app, sheet)} where ${q(d.from)} = $1${notSelf}${match} limit 1`, [...args, ...keyArgs] as never[]);
  if (!twin) return;
  const when = formatDate(from, await callFormats(call));
  throw new KernelError(d.key && key !== null ? `${await nameOf(call, app, sheet, d.key, key)} already has a ${words(sheet).one} from ${when}.` : `There is already a ${words(sheet).one} from ${when}.`);
}

// After a write to a dated sheet: Until worked out again for the keys it touched (both, when a row's key changed),
// the day before the next row's From, empty for the latest. Kept by the kernel, so not in the change set.
export async function setUntils(call: Call, app: LoadedApp, sheet: Sheet, ...datas: (Data | null | undefined)[]): Promise<void> {
  const d = datedOf(sheet);
  if (!d) return;
  const t = tableOf(call.setup, app, sheet);
  for (const key of new Set(datas.filter((x): x is Data => !!x).map((x) => keyOf(sheet, x)))) {
    const [match, keyArgs] = sameKey(sheet, key, 1);
    const list = await call.tx.unsafe<{ __id: string; from: string; until: string | null }[]>(
      `select __id, ${q(d.from)}::text as from, ${q(d.until)}::text as until from ${t} where true${match} order by ${q(d.from)}`,
      keyArgs as never[],
    );
    for (const [i, r] of list.entries()) {
      const next = list[i + 1]?.from;
      const until = next ? addToDate(next, -1, "days") : null;
      if ((r.until ?? null) !== until) await call.tx.unsafe(`update ${t} set ${q(d.until)} = $2 where __id = $1`, [r.__id, until]);
    }
  }
}
