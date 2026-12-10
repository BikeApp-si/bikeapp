// What one write call carries from step to step, and the small reads every step needs: a row by id, whether the
// person may do something to it, the row a link points at, and a row's title as a person reads it.
import type postgres from "postgres";
import type { Column, Permission, Role, Sheet } from "../appfile/file.ts";
import { allows, rolesOf } from "./access.ts";
import { KernelError } from "./company.ts";
import { fromColumns, tableOf, type LoadedApp, type Setup } from "./setup.ts";

export type Way = "screen" | "mcp" | "email" | "import" | "rule" | "note";
export type Ctx = { company: string; person: string; way: Way; agent?: string; today: string; now?: Date; newId?: () => string };
export type Data = Record<string, unknown>;
// Who acts for the daily job: nobody in People. Its writes are the rules' own.
export const SYSTEM_ID = "00000000-0000-0000-0000-000000000000";
// byRule: made by a rule the change set ran, not by its person (a row's History says so).
export type Change = { app: string; sheet: string; row: string; parent?: string | null; op: "add" | "change" | "move" | "delete"; before: Data | null; after: Data | null; byRule?: boolean };
// deleting: the rows this call was asked to delete, so a row isn't refused for rows under it that go in the same call.
// going: the rows on their way out so far, those that go with them included.
// wide: roles widened past the person's own (a tidy as admin, what goes with a deleted row), so the database checks it
// as the system's work, not the person's (asking.ts).
export type Call = { tx: postgres.TransactionSql; setup: Setup; ctx: Ctx; changes: Change[]; roles: Map<string, Role[]>; deleting: Set<string>; going: Set<string>; restoring?: boolean; wide?: boolean } & Running;
// level: the level of the rules a write here would set off (1 for a person's own); asRule: a rule is acting, with the
// authority its admin gave it; runs: the rules run so far, kept with the change set.
export type RuleRun = { app: string; rule: string; row: string | null; on?: string; did: string[]; stopped: string | null };
export type Running = { level: number; asRule: boolean; runs: RuleRun[] };
export const notRunning = (): Running => ({ level: 1, asRule: false, runs: [] });
// restoring: an undo puts back rows as a change set left them, one at a time; limits hold again once all are back, so
// they aren't checked half way.
export type Stored = { data: Data; parent: string | null; createdBy: string | null };

export async function load(call: Call, app: LoadedApp, sheet: Sheet, id: string, lock = false): Promise<Stored> {
  const [r] = await call.tx.unsafe(`select * from ${tableOf(call.setup, app, sheet)} where __id = $1${lock ? " for update" : ""}`, [id]);
  if (!r) throw new KernelError(NOT_FOUND);
  return { data: fromColumns(sheet, r), parent: (r.__parent as string | undefined) ?? null, createdBy: (r.__created_by as string | null) ?? null };
}

export const tryLoad = (call: Call, app: LoadedApp, sheet: Sheet, id: string, lock = false) => load(call, app, sheet, id, lock).catch(() => null);

export async function may(call: Call, app: LoadedApp, sheet: Sheet, perm: Permission, row: { data: Data; parent: string | null }, step?: string | null): Promise<boolean> {
  if (call.asRule) return true;
  let roles = call.roles.get(app.id);
  if (!roles) call.roles.set(app.id, (roles = await rolesOf(call.tx, call.setup, app, call.ctx.person)));
  return allows(call.tx, call.setup, app, roles, call.ctx.person, perm, { sheet, data: row.data, parent: row.parent }, step);
}

// Whether any of the person's roles gives this permission on the sheet at all, whatever its scope.
export async function canAtAll(call: Call, app: LoadedApp, sheet: Sheet, perm: Permission): Promise<boolean> {
  if (call.asRule) return true;
  let roles = call.roles.get(app.id);
  if (!roles) call.roles.set(app.id, (roles = await rolesOf(call.tx, call.setup, app, call.ctx.person)));
  const decider = sheet.kind === "lines" ? sheet.parentSheet! : sheet.id;
  return roles.some((r) => r.can.includes(perm) && (!r.sheets || r.sheets.includes(decider)));
}

// As Bike 1 says them: a row the person can't see is never said to exist.
export const NOT_FOUND = "That row doesn't exist, or you can't see it.";
export const CANT = "You can't do that here.";

// Someone who can't even see the row isn't told it exists. known: the row is already known to be theirs to see (the
// check after a change, of the row as it would be).
export async function must(call: Call, app: LoadedApp, sheet: Sheet, perm: Permission, data: Data, parent: string | null, step?: string | null, known = false) {
  if (await may(call, app, sheet, perm, { data, parent }, step)) return;
  throw new KernelError(perm !== "see" && (known || (await may(call, app, sheet, "see", { data, parent }))) ? CANT : NOT_FOUND);
}

// The app and sheet a link column points at.
export function linkTarget(call: Call, app: LoadedApp, c: Column): { app: LoadedApp; sheet: Sheet } | null {
  if (!c.link) return null;
  const ref = c.link.capability;
  const target = ref === undefined ? app : call.setup.apps.find((a) => a.id === ref || `@app:${a.key}` === ref);
  const sheet = target?.file.sheets.find((s) => s.id === c.link!.sheet);
  return target && sheet ? { app: target, sheet } : null;
}

// A row's title as a person reads it: a person's name, a choice's name, a linked row's title (two links deep).
export async function titleOf(call: Call, app: LoadedApp, sheet: Sheet, data: Data, depth = 0): Promise<string> {
  const col = sheet.columns.find((c) => c.id === sheet.titleColumn);
  const v = data[sheet.titleColumn];
  if (col?.type === "person" && typeof v === "string") return call.setup.people.get(v)?.name ?? "";
  if (col?.type === "choice") return col.options?.find((o) => o.id === v)?.name ?? "";
  if (col?.type === "link" && typeof v === "string" && depth < 2) {
    const t = linkTarget(call, app, col);
    const row = t ? await tryLoad(call, t.app, t.sheet, v) : null;
    return row && t ? titleOf(call, t.app, t.sheet, row.data, depth + 1) : "";
  }
  return v === null || v === undefined || v === "" ? "" : String(v);
}

// A value of one column by name, for a refusal: the choice, the person, the linked row's title, or the value itself.
export async function nameOf(call: Call, app: LoadedApp, sheet: Sheet, columnId: string, v: string): Promise<string> {
  const col = sheet.columns.find((c) => c.id === columnId);
  if (col?.type === "choice") return col.options?.find((o) => o.id === v)?.name ?? v;
  if (col?.type === "person") return call.setup.people.get(v)?.name ?? "This person";
  if (col?.type === "link") {
    const t = linkTarget(call, app, col);
    const row = t ? await tryLoad(call, t.app, t.sheet, v) : null;
    return (row && t && (await titleOf(call, t.app, t.sheet, row.data))) || "This row";
  }
  return v;
}
