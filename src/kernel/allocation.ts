// Allocations (Bike 1's 0.1): a payment allocated from a receipt to an order is never more than its source (or its
// target, when the sheet names a limit there), and neither side can drop below what is already allocated against it.
// The rows on both sides are locked first, so two allocations made at once can't go over together. Messages as
// Bike 1 words them.
import type { Column, Sheet } from "../appfile/file.ts";
import { formatMoney, formatNumber, type Formats } from "../lib/format.ts";
import { callFormats } from "./settings.ts";
import { q } from "../tables/ddl.ts";
import { linkTarget, type Call, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { fromColumns, tableOf, type LoadedApp } from "./setup.ts";

const amountText = (column: Column | undefined, v: number, f: Formats) => (column?.type === "money" ? formatMoney(v, f) : formatNumber(v, f));

type Into = { app: LoadedApp; sheet: Sheet; side: string; limit: string };

// Allocation sheets that allocate from or to rows of this sheet, with the column each may not go above.
function allocationsInto(call: Call, app: LoadedApp, sheet: Sheet): Into[] {
  const out: Into[] = [];
  for (const a of call.setup.apps)
    for (const s of a.file.sheets) {
      const al = s.allocation;
      if (s.kind !== "allocation" || !al) continue;
      for (const [side, limit] of [[al.from, al.fromLimit], [al.to, al.toLimit]] as const) {
        const col = s.columns.find((c) => c.id === side);
        const t = col && linkTarget(call, a, col);
        if (limit && t && t.app.id === app.id && t.sheet.id === sheet.id) out.push({ app: a, sheet: s, side, limit });
      }
    }
  return out;
}

async function allocated(call: Call, into: { app: LoadedApp; sheet: Sheet; side: string }, targetId: string, except: string | null) {
  const amount = into.sheet.allocation!.amount;
  const [r] = await call.tx.unsafe(
    `select coalesce(sum(${q(amount)}), 0)::numeric as total from ${tableOf(call.setup, into.app, into.sheet)} where ${q(into.side)} = $1${except ? " and __id <> $2" : ""}`,
    except ? [targetId, except] : [targetId],
  );
  return Number(r?.total ?? 0);
}

// A row's amount can't drop below what is already allocated from or to it.
export async function checkLimits(call: Call, app: LoadedApp, sheet: Sheet, rowId: string, data: Data) {
  for (const into of allocationsInto(call, app, sheet)) {
    const limit = Number(data[into.limit] ?? 0);
    const used = await allocated(call, into, rowId, null);
    if (used > limit) {
      const col = sheet.columns.find((c) => c.id === into.limit);
      const f = await callFormats(call);
      throw new KernelError(`${amountText(col, used, f)} is already allocated against ${col?.name ?? "this amount"}, more than its ${amountText(col, limit, f)}.`);
    }
  }
}

// An allocation row, once written: never below zero, never more than either side allows.
export async function checkAllocation(call: Call, app: LoadedApp, sheet: Sheet, rowId: string, data: Data) {
  const a = sheet.allocation;
  if (sheet.kind !== "allocation" || !a) return;
  const amountCol = sheet.columns.find((c) => c.id === a.amount);
  const amount = Number(data[a.amount] ?? 0);
  if (amount < 0) throw new KernelError(`${amountCol?.name ?? "The amount"} can't be below zero.`);
  for (const [side, limitCol] of [[a.from, a.fromLimit], [a.to, a.toLimit]] as const) {
    if (!limitCol) continue;
    const col = sheet.columns.find((c) => c.id === side)!;
    const t = linkTarget(call, app, col);
    const targetId = data[side];
    if (!t || typeof targetId !== "string") continue;
    const [target] = await call.tx.unsafe(`select * from ${tableOf(call.setup, t.app, t.sheet)} where __id = $1 for update`, [targetId]);
    if (!target) continue;
    const limit = Number(fromColumns(t.sheet, target)[limitCol] ?? 0);
    const total = (await allocated(call, { app, sheet, side }, targetId, rowId)) + amount;
    if (total > limit) {
      const f = await callFormats(call);
      throw new KernelError(`That allocates ${amountText(amountCol, total, f)} against this ${col.name.toLowerCase()}, more than its ${amountText(amountCol, limit, f)}.`);
    }
  }
}
