import type postgres from "postgres";
import { companyRulesSchema, type CompanyRule } from "../appfile/company.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { KernelError } from "./company.ts";
import { removalProblem } from "./rule-deps.ts";
import { findLoop } from "./rule-graph.ts";
import { checkRule, companyRuleSet, ruleSetOf } from "./rule-set.ts";

// Company rules, from Bike 1's company-rules.ts: one policy for the whole company ("expenses and contracts over
// $10,000 need Lena's approval"), applied to several apps' sheets. Saved as one versioned list, like an app's file:
// admins only, every part checked against its app, no circle through any rule. The kernel then runs each part like
// that app's own rules (rule-set.ts). Each version is kept, with who saved it and when.

type Saved = { version: number; rules: CompanyRule[] };

export const MOVED_PAST = "The company rules changed since this preview. Send your message again to see it as it is now.";

async function mustBeAdmin(tx: postgres.TransactionSql, schema: string, person: string) {
  const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${q(schema)}.people where id = $1`, [person]);
  if (!p?.admin) throw new KernelError("Only admins can do that.");
}

const current = async (tx: postgres.TransactionSql, schema: string): Promise<Saved> =>
  (await tx.unsafe<Saved[]>(`select version, rules from ${q(schema)}.company_rules order by version desc limit 1`))[0] ?? { version: 0, rules: [] };

// The current company rules, for admins.
export async function companyRules(sql: postgres.Sql, company: string, person: string): Promise<Saved> {
  const schema = schemaFor(company);
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, schema, person);
    return current(tx, schema);
  });
}

// Every part of every rule, against the apps and people as they are, and the loop check over all rules.
export function problemsOf(files: ReadonlyMap<string, CapabilityFile>, people: ReadonlySet<string>, rules: CompanyRule[]): string[] {
  const problems: string[] = [];
  const parts = companyRuleSet({ version: 0, rules });
  for (const e of parts) {
    if (!files.has(e.capabilityId)) {
      problems.push(`The company rule “${e.rule.text}” names an app that doesn't exist.`);
      continue;
    }
    for (const err of checkRule(files, people, e.capabilityId, e.rule)) problems.push(`The company rule “${e.rule.text}”: ${err}`);
  }
  if (problems.length) return problems;
  const loop = findLoop(files, [...ruleSetOf(files), ...parts]);
  return loop ? [loop] : [];
}

// Saves the whole list as the next version. Refused in plain words when a part doesn't fit its app or a circle would
// pass through it; nothing is saved then. basedOn (F16 · company rules): the version a preview was made from; refused
// when the rules have moved past it, since what was previewed is no longer what would be saved.
export async function saveCompanyRules(sql: postgres.Sql, company: string, person: string, raw: unknown, at?: Date, opts: { basedOn?: number } = {}): Promise<{ version: number }> {
  return sql.begin((tx) => saveCompanyRulesIn(tx, company, person, raw, at, opts));
}

// The same, inside a transaction the caller holds (an app set adds its apps and company rules in one).
export async function saveCompanyRulesIn(tx: postgres.TransactionSql, company: string, person: string, raw: unknown, at?: Date, opts: { basedOn?: number } = {}): Promise<{ version: number }> {
  const schema = schemaFor(company);
  {
    await mustBeAdmin(tx, schema, person);
    if (opts.basedOn !== undefined && (await current(tx, schema)).version !== opts.basedOn) throw new KernelError(MOVED_PAST);
    const parsed = companyRulesSchema.safeParse(raw);
    if (!parsed.success) throw new KernelError(`The company rules aren't valid: ${parsed.error.issues[0]?.message}`, parsed.error.issues.map((i) => i.message));
    const apps = await tx.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${q(schema)}.apps a join ${q(schema)}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`);
    const people = new Set((await tx.unsafe<{ id: string }[]>(`select id from ${q(schema)}.people`)).map((p) => p.id));
    const files = new Map(apps.map((a) => [a.id, a.file]));
    const problems = problemsOf(files, people, parsed.data);
    if (problems.length) throw new KernelError(problems[0]!, problems);
    // A part another rule depends on stays until that one is removed or changed.
    const was = await current(tx, schema);
    const removed = removalProblem(files, [...ruleSetOf(files), ...companyRuleSet(was)], files, [...ruleSetOf(files), ...companyRuleSet({ version: 0, rules: parsed.data })]);
    if (removed) throw new KernelError(removed);
    // One save at a time: the next version is taken under a lock on the list.
    await tx.unsafe(`lock table ${q(schema)}.company_rules in exclusive mode`);
    const now = (await current(tx, schema)).version;
    if (opts.basedOn !== undefined && now !== opts.basedOn) throw new KernelError(MOVED_PAST);
    const version = now + 1;
    await tx.unsafe(`insert into ${q(schema)}.company_rules (version, rules, created_at, created_by) values ($1, $2, $3, $4)`, [version, tx.json(parsed.data as never), (at ?? new Date()).toISOString(), person]);
    return { version };
  }
}
