// Trees (Bike 1's M28): rows of one sheet that sit under each other through a link to the same sheet (cost centres,
// categories). The kernel keeps them a tree: no row under itself or under a row below it, at most LIMITS.treeDepth
// levels, and no row deleted while rows that aren't going too sit under it. Messages as Bike 1 words them.
import type { Sheet } from "../appfile/file.ts";
import { LIMITS } from "../appfile/validate.ts";
import { q } from "../tables/ddl.ts";
import { load, titleOf, type Call, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { tableOf, type LoadedApp } from "./setup.ts";

export const parentColumn = (sheet: Sheet): string | null => (sheet.kind === "tree" && sheet.tree ? sheet.tree.parent : null);
const words = (sheet: Sheet) => sheet.row ?? { one: "row", many: "rows" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Before a row is saved with a row above it.
export async function checkPlace(call: Call, app: LoadedApp, sheet: Sheet, rowId: string | null, data: Data) {
  const parent = parentColumn(sheet);
  const to = parent ? data[parent] : null;
  if (!parent || typeof to !== "string") return;
  const { one, many } = words(sheet);
  if (to === rowId) throw new KernelError(`A ${one} can't sit under itself.`);
  const t = tableOf(call.setup, app, sheet);
  // The rows above, nearest first (a loop already stored stops the walk).
  const chain = await call.tx.unsafe<{ id: string }[]>(
    `with recursive up(id, parent, n) as (select __id, ${q(parent)}, 1 from ${t} where __id = $1 union all select r.__id, r.${q(parent)}, up.n + 1 from ${t} r join up on r.__id = up.parent where up.n <= $2) select id from up order by n`,
    [to, LIMITS.treeDepth],
  );
  const at = rowId ? chain.findIndex((r) => r.id === rowId) : -1;
  if (at >= 0) {
    const name = async (id: string) => titleOf(call, app, sheet, (await load(call, app, sheet, id)).data);
    const [target, self] = [await name(chain[0]!.id), await name(rowId!)];
    throw new KernelError(`${target} sits under ${self}, so ${self} can't go under it.`);
  }
  let height = 0;
  if (rowId) {
    const [h] = await call.tx.unsafe<{ n: number }[]>(
      `with recursive down(id, n) as (select $1::uuid, 0 union all select r.__id, down.n + 1 from ${t} r join down on r.${q(parent)} = down.id where down.n <= $2) select coalesce(max(n), 0)::int as n from down`,
      [rowId, LIMITS.treeDepth],
    );
    height = Number(h?.n ?? 0);
  }
  if (chain.length + 1 + height > LIMITS.treeDepth) throw new KernelError(`${cap(many)} go at most ${LIMITS.treeDepth} levels deep.`);
}

// Before a row is deleted: refused while rows that aren't being deleted too sit under it.
export async function checkNothingUnder(call: Call, app: LoadedApp, sheet: Sheet, rowId: string, data: Data, deleting: ReadonlySet<string>) {
  const parent = parentColumn(sheet);
  if (!parent) return;
  const under = await call.tx.unsafe<{ __id: string }[]>(`select __id from ${tableOf(call.setup, app, sheet)} where ${q(parent)} = $1`, [rowId]);
  const left = under.filter((r) => !deleting.has(r.__id)).length;
  if (!left) return;
  const { one, many } = words(sheet);
  throw new KernelError(`${left} ${left === 1 ? `${one} sits` : `${many} sit`} under ${await titleOf(call, app, sheet, data)}. Move ${left === 1 ? "it" : "them"} first.`);
}
