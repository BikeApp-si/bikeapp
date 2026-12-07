import type { CompanyRule } from "../appfile/company.ts";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { validateFile } from "../appfile/validate.ts";

// The rules the kernel runs, as one list, from Bike 1's rule-set.ts. Each rule says where it came from (its source)
// and which app its trigger sheet is in. An app's own rules come from its file; a company rule adds one entry per app
// it applies to, after every app's own. The write path, the morning jobs and the loop check read this list.

export type RuleSource = { kind: "capability"; capabilityId: string; version: number } | { kind: "company"; ruleId: string; version: number };
export type RuleEntry = { source: RuleSource; capabilityId: string; rule: Rule };

// How a source is stored with a wait or a run. With the rule's id it names one rule.
export const sourceKey = (s: RuleSource): string => (s.kind === "capability" ? `capability:${s.capabilityId}` : `company:${s.ruleId}`);

// The name a run, a wait or a morning job's log keeps a rule by, in its app: an app's own rule by its id; a part of
// a company rule as "company:<rule>/<part>", which no rule id can be (ids are lowercase letters, digits and _).
export const runKey = (e: RuleEntry): string => (e.source.kind === "capability" ? e.rule.id : `company:${e.source.ruleId}/${e.rule.id}`);

// The rule as it runs: named by its run key.
export const asRun = (e: RuleEntry): Rule => (e.source.kind === "capability" ? e.rule : { ...e.rule, id: runKey(e) });

type FileAt = { version: number; file: CapabilityFile };

// Every rule in these files, app by app, each in its file's order.
export function ruleSet(files: ReadonlyMap<string, FileAt>): RuleEntry[] {
  return [...files].flatMap(([capabilityId, f]) => (f.file.rules ?? []).map((rule) => ({ source: { kind: "capability" as const, capabilityId, version: f.version }, capabilityId, rule })));
}

// The same, for files that have no version yet (a file being checked before it is saved).
export const ruleSetOf = (files: ReadonlyMap<string, CapabilityFile>): RuleEntry[] => ruleSet(new Map([...files].map(([id, file]) => [id, { version: 0, file }])));

// A company rule's parts, as the rules the kernel runs: each on its own app, with the company rule's words.
export function companyRuleSet(company: { version: number; rules: CompanyRule[] } | null): RuleEntry[] {
  if (!company) return [];
  return company.rules.flatMap((cr) =>
    cr.applications.map((a) => ({
      source: { kind: "company" as const, ruleId: cr.id, version: company.version },
      capabilityId: a.capabilityId,
      rule: { id: a.id, text: cr.text, reading: cr.reading, trigger: a.trigger, ...(a.condition !== undefined ? { condition: a.condition } : {}), actions: a.actions, enabled: cr.enabled },
    })),
  );
}

// The rules whose trigger is on this sheet, in list order.
export const rulesOn = (rules: readonly RuleEntry[], capabilityId: string, sheetId: string): RuleEntry[] =>
  rules.filter((e) => e.capabilityId === capabilityId && e.rule.trigger.sheet === sheetId);

// The rules of one app, in list order.
export const rulesOf = (rules: readonly RuleEntry[], capabilityId: string): RuleEntry[] => rules.filter((e) => e.capabilityId === capabilityId);

// Checks one rule against the app its trigger is on, whatever its source: the sheets, steps, columns and people it
// names, as a file save would. Plain-words errors, or none.
export function checkRule(files: ReadonlyMap<string, CapabilityFile>, people: ReadonlySet<string>, capabilityId: string, rule: Rule): string[] {
  const home = files.get(capabilityId);
  if (!home) return ["That app doesn't exist."];
  const others = new Map([...files].filter(([id]) => id !== capabilityId));
  const checked = validateFile({ ...home, rules: [rule] }, { selfId: capabilityId, others, people });
  return checked.ok ? [] : checked.errors;
}

// One rule, by the source key stored with it and its id.
export const findRule = (rules: readonly RuleEntry[], key: string, ruleId: string): RuleEntry | undefined => rules.find((e) => sourceKey(e.source) === key && e.rule.id === ruleId);
