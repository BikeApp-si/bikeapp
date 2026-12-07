// Who may do what to which rows, worked out by the kernel on every write (and read). Same as Bike 1: access comes only
// from an app's roles. A role gives permissions on its sheets (all when it names none), for every row (scope all),
// the person's own rows (own), or theirs and their team's down the manager chain (team), by a person column on the
// row or one link away. Lines go with their document. Being an admin gives no rows.
import type postgres from "postgres";
import type { Permission, Role, Sheet } from "../appfile/file.ts";
import { sheetOf, tableOf, teamOf, fromColumns, type LoadedApp, type Setup } from "./setup.ts";

export type RowData = { sheet: Sheet; data: Record<string, unknown>; parent?: string | null };

export async function isMember(tx: postgres.TransactionSql, setup: Setup, app: LoadedApp, role: Role, person: string): Promise<boolean> {
  const m = role.members;
  if (m.kind === "everyone") return true;
  if (m.kind === "people") return m.people.includes(person);
  const sheet = sheetOf(app, m.sheet);
  const hit = await tx.unsafe(`select 1 from ${tableOf(setup, app, sheet)} where "${m.column}" = $1 limit 1`, [person]);
  return hit.length > 0;
}

export async function rolesOf(tx: postgres.TransactionSql, setup: Setup, app: LoadedApp, person: string): Promise<Role[]> {
  const out: Role[] = [];
  for (const r of app.file.roles) if (await isMember(tx, setup, app, r, person)) out.push(r);
  return out;
}

const decidingSheet = (app: LoadedApp, sheet: Sheet) => (sheet.kind === "lines" ? sheetOf(app, sheet.parentSheet!) : sheet);

export async function allows(
  tx: postgres.TransactionSql,
  setup: Setup,
  app: LoadedApp,
  roles: Role[],
  person: string,
  perm: Permission,
  row: RowData,
  step?: string | null,
): Promise<boolean> {
  const decider = decidingSheet(app, row.sheet);
  let data = row.data;
  if (row.sheet.kind === "lines") {
    if (!row.parent) return false;
    const [doc] = await tx.unsafe(`select * from ${tableOf(setup, app, decider)} where __id = $1`, [row.parent]);
    if (!doc) return false;
    data = fromColumns(decider, doc);
  }
  for (const role of roles) {
    if (!role.can.includes(perm) || (role.sheets && !role.sheets.includes(decider.id))) continue;
    if (perm === "move_steps" && role.moveFrom && (!step || !role.moveFrom.includes(step))) continue;
    if (role.scope === "all") return true;
    const sc = role.scopeColumns?.[decider.id];
    if (!sc) continue;
    let who: unknown = data[sc.via ?? sc.column];
    if (sc.via) {
      const link = decider.columns.find((c) => c.id === sc.via)?.link;
      const target = link ? setup.apps.find((a) => (link.capability ? a.id === link.capability || `@app:${a.key}` === link.capability : a.id === app.id)) : undefined;
      if (!target || typeof who !== "string") continue;
      const [hop] = await tx.unsafe(`select "${sc.column}" as v from ${tableOf(setup, target, sheetOf(target, link!.sheet))} where __id = $1`, [who]);
      who = hop?.v;
    }
    if (typeof who === "string" && (role.scope === "own" ? who === person : teamOf(setup, person).has(who))) return true;
  }
  return false;
}
