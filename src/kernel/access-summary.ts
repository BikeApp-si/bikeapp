import { createHash } from "node:crypto";
import type { Role, Sheet, Step } from "../appfile/file.ts";
import { canAtAll, type Call } from "./call.ts";
import { KernelError } from "./company.ts";
import { rolesOf } from "./access.ts";
import { teamOf } from "./setup.ts";

// From Bike 1's server/kernel/access-summary.ts. What one person can do in one app (0.4, M24): the sheets they see and
// whose rows, what they add, edit or delete, the steps they move rows out of and into, their role view's line, and the
// rules that wait on or tell them. Only what their access gives. It names no one, so everyone with the same access
// shares it (and its hash). The Customize guide reads it (C2).

export type SheetSummary = {
  name: string;
  one: string;
  many: string;
  sees: "all" | "own" | "team";
  add: string | null; // its add action ("Add an expense") when they may add
  edit: boolean;
  delete: boolean;
  reverse?: boolean; // a ledger: entries only added, a wrong one reversed by whoever may add
  dated?: true; // a dated sheet: one in force is never changed or deleted
  steps: string[];
  movesFrom: string[];
  movesTo: string[];
  stepRules: string[];
  columns: string[];
};

export type AccessSummary = {
  capability: string;
  admin: boolean;
  view: string | null;
  sheets: SheetSummary[];
  rules: string[];
};

const SEES = { all: 3, team: 2, own: 1 } as const;
const rowOf = (s: Sheet) => s.row ?? { one: "row", many: "rows" };

export async function accessSummary(call: Call, appRef: string): Promise<AccessSummary> {
  const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef);
  const seen: Sheet[] = [];
  for (const s of app?.file.sheets ?? []) if (s.kind !== "lines" && (await canAtAll(call, app!, s, "see"))) seen.push(s);
  if (!app || !seen.length) throw new KernelError("That app doesn't exist, or you can't see it.");
  const me = call.ctx.person;
  const roles = await rolesOf(call.tx, call.setup, app, me);
  const admin = !!call.setup.people.get(me)?.admin;
  const covering = (r: Role, s: Sheet) => !r.sheets || r.sheets.includes(s.id);
  const can = async (perm: "add" | "edit" | "delete", s: Sheet) => canAtAll(call, app, s, perm);

  const sheets: SheetSummary[] = [];
  for (const s of seen) {
    const mine = roles.filter((r) => covering(r, s) && r.can.includes("see"));
    const widest = mine.reduce<"all" | "own" | "team">((w, r) => (SEES[r.scope] > SEES[w] ? r.scope : w), "own");
    const steps = s.steps ?? [];
    const movers = roles.filter((r) => covering(r, s) && r.can.includes("move_steps"));
    const from = movers.length ? steps.filter((st) => !st.end && movers.some((r) => !r.moveFrom || r.moveFrom.includes(st.id))) : [];
    const row = rowOf(s);
    sheets.push({
      name: s.name,
      one: row.one,
      many: row.many,
      sees: widest,
      add: (await can("add", s)) ? (s.addAction ?? `Add ${row.one}`) : null,
      edit: s.kind !== "ledger" && (await can("edit", s)),
      delete: s.kind !== "ledger" && (await can("delete", s)),
      ...(s.kind === "ledger" ? { reverse: await can("add", s) } : {}),
      ...(s.kind === "dated" ? { dated: true as const } : {}),
      steps: steps.map((st) => st.name),
      movesFrom: from.map((st) => st.name),
      movesTo: reachable(steps, from).map((st) => st.name),
      stepRules: steps.flatMap((st) => stepRule(st, row.one)),
      columns: s.columns.filter((c) => !c.hintFor && c.type !== "step").map((c) => c.name),
    });
  }

  const sheetIds = new Set(seen.map((s) => s.id));
  const rules = app.file.rules
    .filter((r) => r.enabled !== false && sheetIds.has(r.trigger.sheet))
    .filter((r) => r.actions.some((a) => (a.kind === "ask_person" && (a.person ? a.person === me : true)) || (a.kind === "notify" && ((a.people ?? []).includes(me) || (a.columns ?? []).length > 0))))
    .map((r) => r.text);

  // The role view this person gets: none for an admin; else the first view as wide as any role they hold on its sheet.
  let view: string | null = null;
  if (!admin) {
    const leads = teamOf(call.setup, me).size > 1;
    const width = (r: Role) => (r.scope === "all" ? 3 : r.scope === "team" && leads ? 2 : 1);
    const seeing = (sheetId: string) => roles.filter((r) => r.can.includes("see") && (!r.sheets || r.sheets.includes(sheetId)));
    view = roles.find((r) => r.view && width(r) === Math.max(...seeing(r.view.sheet).map(width)))?.view?.line ?? null;
  }
  return { capability: app.file.name, admin, view, sheets, rules };
}

export const summaryHash = (s: AccessSummary) => createHash("sha256").update(JSON.stringify(s)).digest("hex").slice(0, 32);

function reachable(steps: Step[], from: Step[]): Step[] {
  const out = new Set<Step>();
  for (const f of from) {
    const at = steps.indexOf(f);
    const next = steps.slice(at + 1).find((s) => s.end !== "exit");
    const back = steps.slice(0, at).reverse().find((s) => s.end !== "exit");
    for (const s of [next, back, ...steps.filter((s) => s.end === "exit" && s !== f)]) if (s) out.add(s);
  }
  return steps.filter((s) => out.has(s));
}

function stepRule(st: Step, one: string): string[] {
  const out: string[] = [];
  if (st.moveIn === "not_submitter") out.push(`${st.name}: not by the person who submitted the ${one}`);
  if (st.moveOut === "submitter") out.push(`Out of ${st.name}: only by the person who submitted the ${one}`);
  return out;
}
