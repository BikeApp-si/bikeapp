// Ledgers (Bike 1's M29): entries are only added (leave taken and given, stock in and out). The kernel works out the
// balance after each entry as it is added, one account at a time with the account locked; refuses any change or
// delete; reverses a wrong entry with an equal and opposite one, once; and, when the ledger sets a lowest balance,
// refuses an entry that would take an account below it, whoever or whatever adds it. Messages as Bike 1 words them.
import { isBalanceOf, walk } from "../appfile/expr.ts";
import { ledgerOf, type Column, type Sheet } from "../appfile/file.ts";
import { formatMoney, formatNumber, type Formats } from "../lib/format.ts";
import { callFormats } from "./settings.ts";
import { isStored } from "../tables/compile.ts";
import { q } from "../tables/ddl.ts";
import { nameOf, type Call, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { balanceFor } from "./env.ts";
import { tableOf, type LoadedApp } from "./setup.ts";

const words = (sheet: Sheet) => sheet.row ?? { one: "entry", many: "entries" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const onlyAdded = (sheet: Sheet) => `${cap(words(sheet).many)} are only added. To correct one, reverse it.`;

export function refuseChange(sheet: Sheet) {
  if (ledgerOf(sheet)) throw new KernelError(onlyAdded(sheet));
}

export const accountOf = (sheet: Sheet, data: Data): string | null => {
  const v = data[ledgerOf(sheet)!.account];
  return typeof v === "string" ? v : null;
};

// One writer at a time per account until the transaction ends, so two entries added at once can't both read the
// same balance.
async function lockAccount(call: Call, app: LoadedApp, sheet: Sheet, account: string) {
  await call.tx.unsafe(`select pg_advisory_xact_lock(hashtext($1))`, [`ledger:${call.setup.schema}:${app.id}:${sheet.id}:${account}`]);
}

function amountText(column: Column | undefined, v: number, f: Formats) {
  if (column?.type === "money") return formatMoney(v, f);
  if (column?.type === "days") return `${formatNumber(v, f)} ${Math.abs(v) === 1 ? "day" : "days"}`;
  return formatNumber(v, f);
}

// Before a new entry is written: its account locked, the balance after it worked out, and refused if that goes below
// the ledger's lowest balance. Returns the entry's values with its balance.
export async function post(call: Call, app: LoadedApp, sheet: Sheet, data: Data): Promise<Data> {
  const l = ledgerOf(sheet);
  if (!l) return data;
  const account = accountOf(sheet, data);
  if (!account) return data;
  await lockAccount(call, app, sheet, account);
  const before = await balanceFor(call, app, sheet, account);
  const amount = Number(data[l.amount] ?? 0);
  const after = before + amount;
  if (l.min !== undefined && amount < 0 && after < l.min) {
    const col = sheet.columns.find((c) => c.id === l.amount);
    const f = await callFormats(call);
    const [name, has, takes] = [await nameOf(call, app, sheet, l.account, account), amountText(col, before, f), amountText(col, -amount, f)];
    throw new KernelError(l.min === 0 ? `${name} has ${has}, so ${takes} can't be taken.` : `${name} has ${has} and can't go below ${amountText(col, l.min, f)}, so ${takes} can't be taken.`);
  }
  return { ...data, [l.balance]: after };
}

// The values of the entry that reverses this one: the same account, the opposite amount, pointing back to it, and the
// other questions every entry must answer. Refused for a reversal, or an entry already reversed.
export async function reversingValues(call: Call, app: LoadedApp, sheet: Sheet, entry: { id: string; data: Data }, title: string): Promise<Data> {
  const l = ledgerOf(sheet)!;
  const { one } = words(sheet);
  if (typeof entry.data[l.reverses] === "string") throw new KernelError(`This ${one} reverses another, so it can't be reversed.`);
  const account = accountOf(sheet, entry.data);
  if (account) await lockAccount(call, app, sheet, account);
  const [done] = await call.tx.unsafe(`select 1 from ${tableOf(call.setup, app, sheet)} where ${q(l.reverses)} = $1 limit 1`, [entry.id]);
  if (done) throw new KernelError(`${title || `This ${one}`} is already reversed.`);
  const values: Data = {};
  for (const c of sheet.columns) {
    if (c.id === l.balance || c.id === l.reverses || c.type === "computed") continue;
    if (c.id === l.account || c.required) values[c.id] = entry.data[c.id] ?? null;
  }
  values[l.amount] = -Number(entry.data[l.amount] ?? 0) || 0;
  values[l.reverses] = entry.id;
  const titleCol = sheet.columns.find((c) => c.id === sheet.titleColumn);
  if (titleCol?.type === "text" && title) values[titleCol.id] = `Reverses ${title}`.slice(0, 200);
  return values;
}

// The rows that show an account's balance (an item's In stock, a person's Left): the linked row itself, or rows
// naming the account in a column. Only stored columns: one worked out when read needs nothing here.
export async function balanceReaders(call: Call, app: LoadedApp, ledger: Sheet, account: string): Promise<{ sheet: Sheet; id: string }[]> {
  const out: { sheet: Sheet; id: string }[] = [];
  for (const sheet of app.file.sheets) {
    const ofs = new Set<string>();
    for (const c of sheet.columns) {
      if (!isStored(sheet, c)) continue;
      for (const n of walk(c.expr!)) if (isBalanceOf(n) && n.balanceOf.sheet === ledger.id) ofs.add(n.balanceOf.of ?? "");
    }
    for (const of of ofs) {
      const rows = await call.tx.unsafe<{ __id: string }[]>(`select __id from ${tableOf(call.setup, app, sheet)} where ${of ? q(of) : "__id"} = $1`, [account]);
      for (const r of rows) out.push({ sheet, id: r.__id });
    }
  }
  return out;
}

// Which of these entries another entry reverses: shown "Reversed", and not offered Reverse again.
export async function reversedAmong(call: Call, app: LoadedApp, sheet: Sheet, ids: string[]): Promise<Set<string>> {
  const l = ledgerOf(sheet);
  if (!l || !ids.length) return new Set();
  const found = await call.tx.unsafe<{ id: string }[]>(`select ${q(l.reverses)}::text as id from ${tableOf(call.setup, app, sheet)} where ${q(l.reverses)}::text = any($1::text[])`, [ids]);
  return new Set(found.map((f) => f.id));
}
