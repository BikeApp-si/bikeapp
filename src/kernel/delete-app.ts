// Deleting an app (9d, X7), from Bike 1's server/kernel/capabilities.ts deleteImpact and deleteCapability: admins
// only, by typing its name. Refused while another app links to it, since that app could no longer be saved. Its rows
// stay in their tables and its versions in the record, and it is marked deleted, so it and its rows are seen nowhere;
// the company rules' parts on it, and the rules in other apps that hand work into it, stop first (a new version each).
// Chats and saved views stay as they were (they name an app that is no longer there). One change set, one Audit log
// entry; it can't be undone.
import type postgres from "postgres";
import type { CompanyRule } from "../appfile/company.ts";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { sameJson } from "../lib/same-json.ts";
import { q } from "../tables/ddl.ts";
import { tableName } from "../tables/compile.ts";
import { rolesOf } from "./access.ts";
import { notRunning, type Call, type Ctx } from "./call.ts";
import { installAppsIn, KernelError } from "./company.ts";
import { saveCompanyRulesIn } from "./company-rules.ts";
import { logEvent } from "./events.ts";
import { loadSetup, type LoadedApp, type Setup } from "./setup.ts";
import { record } from "./write.ts";

export type DeleteImpact = {
  id: string;
  name: string;
  linkedFrom: { app: string; sheet: string; column: string }[];
  refused: string | null;
  sheets: { name: string; row: { one: string; many: string }; count: number }[];
  files: number;
  loseAccess: string[] | "everyone";
  connections: { direction: "into" | "out"; app: string; text: string }[];
};

// The app an action hands work to: the one it names (by id, or "@app:<key>" in a set), else its own.
const targetOf = (setup: Setup, self: string, ref: string | undefined) => (ref === undefined ? self : setup.apps.find((a) => a.id === ref || `@app:${a.key}` === ref)?.id);
const targets = (setup: Setup, self: string, actions: Rule["actions"]) => actions.flatMap((a) => ("target" in a ? [targetOf(setup, self, a.target.capability)] : []));

function mustBeAdmin(call: Call) {
  if (!call.setup.people.get(call.ctx.person)?.admin) throw new KernelError("Only admins can do that.");
}

// What deleting takes away: rows per sheet (all of them, not only the ones the admin can see), the files in them, who
// loses access, and the rules that hand work into it or out of it.
export async function deleteImpact(call: Call, appRef: string): Promise<DeleteImpact> {
  mustBeAdmin(call);
  const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef);
  if (!app) throw new KernelError("That app doesn't exist.");
  const table = (sheet: string) => `${q(call.setup.schema)}.${q(tableName(app.key, sheet))}`;
  const sheets: DeleteImpact["sheets"] = [];
  const files = new Set<string>();
  for (const s of app.file.sheets) {
    const [n] = await call.tx.unsafe<{ n: number }[]>(`select count(*)::int as n from ${table(s.id)}`);
    sheets.push({ name: s.name, row: s.row ?? { one: "row", many: "rows" }, count: n?.n ?? 0 });
    for (const c of s.columns.filter((x) => x.type === "file"))
      for (const r of await call.tx.unsafe<{ v: string }[]>(`select ${q(c.id)} #>> '{}' as v from ${table(s.id)} where ${q(c.id)} is not null`)) files.add(r.v);
  }

  // Who loses access: everyone a role names, other than the admin deleting it.
  const everyone = app.file.roles.some((r) => r.members.kind === "everyone");
  const named: string[] = [];
  for (const [id, p] of call.setup.people) if (id !== call.ctx.person && (await rolesOf(call.tx, call.setup, app, id)).length) named.push(p.name);

  const into = call.setup.rules
    .filter((e) => e.capabilityId !== app.id && targets(call.setup, e.capabilityId, e.rule.actions).includes(app.id))
    .map((e) => ({ direction: "into" as const, app: nameOf(call.setup, e.capabilityId), text: e.rule.text }));
  // Out of it: named by the app each one hands work to.
  const outOf = call.setup.rules
    .filter((e) => e.capabilityId === app.id)
    .flatMap((e) => {
      const other = targets(call.setup, app.id, e.rule.actions).find((t) => t && t !== app.id);
      return other ? [{ direction: "out" as const, app: nameOf(call.setup, other), text: e.rule.text }] : [];
    });
  // People fills every person column (X7: "People fills Owner").
  const people = [...new Set(app.file.sheets.flatMap((s) => s.columns.filter((c) => c.type === "person").map((c) => c.name)))].map((name) => ({
    direction: "into" as const,
    app: "People",
    text: `People fills ${name}`,
  }));

  // Link columns in other apps that point at it: while one is there it can't be deleted, since that app could no
  // longer be saved.
  const linkedFrom = call.setup.apps
    .filter((a) => a.id !== app.id)
    .flatMap((a) =>
      a.file.sheets.flatMap((s) =>
        s.columns.filter((c) => c.type === "link" && c.link?.capability !== undefined && targetOf(call.setup, a.id, c.link.capability) === app.id).map((c) => ({ app: a.file.name, sheet: s.name, column: c.name })),
      ),
    );
  const refused = linkedFrom.length
    ? `${app.file.name} can’t be deleted while ${linkedFrom.map((l) => `${l.app} links to it in its ${l.column} column (${l.sheet})`).join(" and ")}.`
    : null;

  return {
    id: app.id,
    name: app.file.name,
    linkedFrom,
    refused,
    sheets,
    files: files.size,
    loseAccess: everyone ? "everyone" : named.sort((a, b) => a.localeCompare(b)),
    connections: [...people, ...into, ...outOf],
  };
}

const nameOf = (setup: Setup, id: string) => setup.apps.find((a) => a.id === id)?.file.name ?? "";

export async function deleteApp(sql: postgres.Sql, ctx: Ctx, appRef: string, typedName: string): Promise<DeleteImpact> {
  return sql.begin(async (tx) => {
    const setup = await loadSetup(tx, ctx.company, ctx.today);
    const call: Call = { tx, setup, ctx, changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() };
    const impact = await deleteImpact(call, appRef);
    if (impact.refused) throw new KernelError(impact.refused);
    if (typedName.trim() !== impact.name) throw new KernelError(`Type ${impact.name} to confirm.`);
    const at = ctx.now ?? new Date();
    const app = setup.apps.find((a) => a.id === impact.id)!;
    await dropCompanyRulesFor(tx, ctx, setup, app, at);
    await dropRulesInto(tx, ctx, setup, app, at);
    const changeSet = await record(call, null);
    await tx.unsafe(`update ${q(setup.schema)}.apps set removed_at = $2, removed_by = $3 where id = $1`, [app.id, at.toISOString(), changeSet]);
    await logEvent(tx, ctx.company, {
      at,
      who: ctx.person,
      agent: ctx.agent ?? null,
      app: app.id,
      event: "capability.deleted",
      details: { name: impact.name, ...Object.fromEntries(impact.sheets.map((s) => [s.row.many, s.count])), files: impact.files },
    });
    return impact;
  });
}

// The company rules' parts on it, or handing work into it, stop: a new version of the company rules without them.
async function dropCompanyRulesFor(tx: postgres.TransactionSql, ctx: Ctx, setup: Setup, app: LoadedApp, at: Date) {
  const [saved] = await tx.unsafe<{ rules: CompanyRule[] }[]>(`select rules from ${q(setup.schema)}.company_rules order by version desc limit 1`);
  if (!saved) return;
  const touches = (a: CompanyRule["applications"][number]) => a.capabilityId === app.id || targets(setup, a.capabilityId, a.actions).includes(app.id);
  const rules = saved.rules.map((r) => ({ ...r, applications: r.applications.filter((a) => !touches(a)) })).filter((r) => r.applications.length);
  if (sameJson(rules, saved.rules)) return;
  await saveCompanyRulesIn(tx, ctx.company, ctx.person, rules, at);
}

// The rules elsewhere that hand work into it stop: each app with one gets a new version without it.
async function dropRulesInto(tx: postgres.TransactionSql, ctx: Ctx, setup: Setup, app: LoadedApp, at: Date) {
  const given: { key: string; id: string; file: CapabilityFile }[] = [];
  for (const other of setup.apps.filter((a) => a.id !== app.id)) {
    const rules = other.file.rules.filter((r) => !targets(setup, other.id, r.actions).includes(app.id));
    if (rules.length !== other.file.rules.length) given.push({ key: other.key, id: other.id, file: { ...other.file, rules } });
  }
  if (!given.length) return;
  const versions = await installAppsIn(tx, ctx.company, given, ctx.person, at);
  for (const [i, g] of given.entries())
    await logEvent(tx, ctx.company, { at, who: ctx.person, agent: ctx.agent ?? null, app: g.id, event: "customize.saved", details: { version: versions[i], changes: `${app.file.name} was deleted, so its connections stop` } });
}
