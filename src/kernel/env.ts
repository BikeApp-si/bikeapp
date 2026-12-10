// What an expression needs beyond the row itself, read from the company's tables before it is evaluated, so the
// evaluator stays pure: values on the rows link columns point at, looked-up rows, totals, ledger balances and the row
// of a dated sheet in force. Checks, defaults that read other rows, computed columns and (later) rules go through here.
import { isBalanceOf, isCol, isInForce, isLookup, isSumOf, walk, type BalanceOf, type Expr, type InForce, type Lookup, type SumOf } from "../appfile/expr.ts";
import { datedOf, ledgerOf, type Sheet } from "../appfile/file.ts";
import { evaluate, type Env } from "../expr/evaluate.ts";
import { computedInOrder, round, withToday, workedOut } from "../expr/worked-out.ts";
import { q } from "../tables/ddl.ts";
import { linkTarget, tryLoad, type Call, type Data } from "./call.ts";
import { appOf, fromColumns, sheetOf, tableOf, type LoadedApp } from "./setup.ts";

const key = (x: unknown) => JSON.stringify(x);

export async function envFor(call: Call, app: LoadedApp, sheet: Sheet, rowId: string | null, data: Data, exprs: Expr[]): Promise<Env> {
  const linked = new Map<string, Data | null>();
  const looked = new Map<string, unknown>();
  const sums = new Map<string, number>();
  const balances = new Map<string, number>();
  const inForce = new Map<string, unknown>();
  for (const e of exprs) {
    for (const n of walk(e)) {
      if (isInForce(n)) inForce.set(key(n.inForce), await inForceOn(call, app, n.inForce, data));
      if (isBalanceOf(n)) balances.set(key(n.balanceOf), await balanceOn(call, app, n.balanceOf, rowId, data));
      if (isSumOf(n) && rowId) sums.set(key(n.sumOf), await sumOf(call, app, rowId, n.sumOf));
      if (isLookup(n)) looked.set(key(n.lookup), await lookup(call, app, n.lookup, data));
      if (isCol(n) && n.via && !linked.has(n.via)) {
        const c = sheet.columns.find((col) => col.id === n.via);
        const t = c && linkTarget(call, app, c);
        const v = data[n.via];
        const row = t && typeof v === "string" ? ((await tryLoad(call, t.app, t.sheet, v))?.data ?? null) : null;
        linked.set(n.via, row && t ? await linkedInFull(call, t.app, t.sheet, v as string, row) : row);
      }
    }
  }
  return {
    value: (c) => data[c],
    today: call.setup.today,
    rowId,
    sumOf: (s) => sums.get(key(s)) ?? 0,
    linked: (via, c) => linked.get(via)?.[c] ?? null,
    lookup: (l) => looked.get(key(l)) ?? null,
    balanceOf: (b) => balances.get(key(b)) ?? 0,
    inForce: (f) => inForce.get(key(f)) ?? null,
  };
}

export async function evaluateOn(call: Call, app: LoadedApp, sheet: Sheet, rowId: string | null, data: Data, e: Expr): Promise<unknown> {
  return evaluate(e, await envFor(call, app, sheet, rowId, data, [e]));
}

// A linked row as read, with its columns worked out when read (Dec 10: a week's Days left read through its goal's, which
// uses today, was empty). Links lead on to other rows only so far: a link back is read as stored.
const depth = new WeakMap<Call, number>();
async function linkedInFull(call: Call, app: LoadedApp, sheet: Sheet, rowId: string, data: Data): Promise<Data> {
  const when = workedOut(sheet);
  const d = depth.get(call) ?? 0;
  if (d >= 2 || !sheet.columns.some((c) => c.type === "computed" && c.expr && when.get(c.id) !== "stored")) return data;
  depth.set(call, d + 1);
  try {
    return await withOtherRows(call, app, sheet, rowId, data);
  } finally {
    depth.set(call, d);
  }
}

// A row as read, in full: stored values, the computed columns that use today, and those that read other rows.
export async function withOtherRows(call: Call, app: LoadedApp, sheet: Sheet, rowId: string | null, data: Data): Promise<Data> {
  const out = { ...data };
  const when = workedOut(sheet);
  for (const c of computedInOrder(sheet)) {
    if (when.get(c.id) === "stored") continue;
    const v = when.get(c.id) === "today" ? evaluate(c.expr!, { value: (col) => out[col], today: call.setup.today }) : await evaluateOn(call, app, sheet, rowId, out, c.expr!);
    const r = round(c, v);
    if (r !== null) out[c.id] = r;
  }
  return out;
}

// The rows a sumOf adds up, for one row: those whose By column (or whose document) is this row.
export async function sumOf(call: Call, app: LoadedApp, rowId: string, s: SumOf): Promise<number> {
  const from = s.capability ? appOf(call.setup, s.capability.replace(/^@app:/, "")) : app;
  const src = sheetOf(from, s.sheet);
  const step = src.columns.find((c) => c.type === "step");
  const atSteps = s.steps && step ? ` and ${q(step.id)} = any($2)` : "";
  const where = `where ${s.by ? q(s.by) : "__parent"} = $1${atSteps}`;
  const args = s.steps && step ? [rowId, s.steps] : [rowId];
  const column = src.columns.find((c) => c.id === s.column);
  // A computed column that reads another row (through a link) has no column in its table: each row's value is worked
  // out as it is read, then added up.
  if (column?.type === "computed" && column.expr && workedOut(src).get(column.id) !== "stored") {
    const rows = await call.tx.unsafe<Record<string, unknown>[]>(`select * from ${tableOf(call.setup, from, src)} ${where} order by __id`, args);
    let total = 0;
    for (const row of rows) {
      const v = (await withOtherRows(call, from, src, String(row.__id), fromColumns(src, row)))[column.id];
      if (typeof v === "number") total += v;
    }
    return total;
  }
  const [r] = await call.tx.unsafe(`select coalesce(sum(${q(s.column)}), 0)::numeric as total from ${tableOf(call.setup, from, src)} ${where}`, args);
  return Number(r?.total ?? 0);
}

// An account's balance on a ledger: its entries' amounts added up.
export async function balanceFor(call: Call, app: LoadedApp, ledger: Sheet, account: string): Promise<number> {
  const l = ledgerOf(ledger)!;
  const [r] = await call.tx.unsafe(`select coalesce(sum(${q(l.amount)}), 0)::numeric as total from ${tableOf(call.setup, app, ledger)} where ${q(l.account)} = $1`, [account]);
  return Number(r?.total ?? 0);
}

// A balanceOf, for one row: the account is the row itself, or the value of one of its columns.
async function balanceOn(call: Call, app: LoadedApp, b: BalanceOf, rowId: string | null, data: Data): Promise<number> {
  const ledger = app.file.sheets.find((s) => s.id === b.sheet);
  if (!ledger || !ledgerOf(ledger)) return 0;
  const account = b.of ? data[b.of] : rowId;
  return typeof account === "string" ? balanceFor(call, app, ledger, account) : 0;
}

// The first row (in the order rows came) whose column matches, read as it is read anywhere: with its computed
// columns that use today.
async function lookup(call: Call, app: LoadedApp, l: Lookup, data: Data): Promise<unknown> {
  const match = data[l.is];
  const other = app.file.sheets.find((s) => s.id === l.sheet);
  if (match === null || match === undefined || !other) return null;
  const [hit] = await call.tx.unsafe(`select * from ${tableOf(call.setup, app, other)} where ${q(l.where)}::text = $1 order by __seq limit 1`, [String(match)]);
  return hit ? (withToday(other, fromColumns(other, hit), call.setup.today)[l.value] ?? null) : null;
}

// An inForce, for one row: the value of the row in force on this row's date (or today), for this row's key.
async function inForceOn(call: Call, app: LoadedApp, f: InForce, data: Data): Promise<unknown> {
  const other = app.file.sheets.find((s) => s.id === f.sheet);
  const d = other && datedOf(other);
  if (!other || !d) return null;
  const on = f.on ? data[f.on] : call.setup.today;
  if (typeof on !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(on)) return null;
  const args: unknown[] = [on];
  let match = "";
  if (d.key) {
    const v = f.is ? data[f.is] : null;
    if (v === null || v === undefined) return null;
    args.push(String(v));
    match = ` and ${q(d.key)}::text = $2`;
  }
  const [hit] = await call.tx.unsafe(`select * from ${tableOf(call.setup, app, other)} where ${q(d.from)} <= $1${match} order by ${q(d.from)} desc limit 1`, args as never[]);
  return hit ? (withToday(other, fromColumns(other, hit), call.setup.today)[f.value] ?? null) : null;
}
