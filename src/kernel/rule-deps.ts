import type { CapabilityFile, Role, Rule, Sheet } from "../appfile/file.ts";
import { setsOff } from "./rule-graph.ts";
import { sourceKey, type RuleEntry } from "./rule-set.ts";

// A rule another rule depends on can't be removed (decided Dec 6, question 11; the meaning proposed in plan §9j F5 and
// built so until answered otherwise). Rule B depends on rule A when A's action is what sets B off (A moves a row to
// the step B watches, fills the question B watches, or adds the row B watches for) and nothing else in the company
// does: no other rule, and no role that may move rows into that step, edit that question or add those rows. Removing
// A is then refused, saying which rule and why. Switching a rule off isn't removing it.

const key = (e: RuleEntry) => `${sourceKey(e.source)}/${e.rule.id}`;
type Files = ReadonlyMap<string, CapabilityFile>;

// Whether a person could set the rule off by hand: a role that may add the rows, move them into the step, or edit the
// question it watches.
function peopleCan(file: CapabilityFile, rule: Rule): boolean {
  const sheet = file.sheets.find((s) => s.id === rule.trigger.sheet);
  if (!sheet) return false;
  const decider = sheet.kind === "lines" ? sheet.parentSheet! : sheet.id;
  const may = (perm: Role["can"][number]) => file.roles.some((r) => r.can.includes(perm) && (!r.sheets || r.sheets.includes(decider)));
  const t = rule.trigger;
  if (t.kind === "row_created") return may("add") || (sheet.kind === "lines" && may("edit"));
  if (t.kind === "enters_step") return may("move_steps") || (sheet.steps?.find((s) => s.id === t.step)?.start === true && may("add"));
  if (t.kind === "field_changed") return may("edit");
  return true; // dates and repeats set themselves off
}

// What A does that sets B off, in words: "moves a row to Offer".
function what(sheet: Sheet | undefined, rule: Rule): string {
  const t = rule.trigger;
  if (t.kind === "enters_step") return `moves a row to ${sheet?.steps?.find((s) => s.id === t.step)?.name ?? t.step}`;
  if (t.kind === "field_changed") return `fills in ${sheet?.columns.find((c) => c.id === t.field)?.name ?? t.field}`;
  return `adds a row to ${sheet?.name ?? t.sheet}`;
}

// The first rule removed in this change that another rule still depends on, as a refusal in plain words, or null.
export function removalProblem(before: Files, beforeRules: readonly RuleEntry[], after: Files, afterRules: readonly RuleEntry[]): string | null {
  const kept = new Map(afterRules.filter((e) => e.rule.enabled).map((e) => [key(e), e]));
  const still = new Set(afterRules.map(key));
  const node = (e: RuleEntry) => ({ ...e, capId: e.capabilityId });
  for (const a of beforeRules.filter((e) => e.rule.enabled && !still.has(key(e)))) {
    for (const was of setsOff(before, beforeRules, node(a))) {
      const b = kept.get(key(was));
      const file = b && after.get(b.capabilityId);
      if (!b || !file || peopleCan(file, b.rule)) continue;
      const others = afterRules.filter((e) => e.rule.enabled && key(e) !== key(b)).some((e) => setsOff(after, afterRules, node(e)).some((n) => key(n) === key(b)));
      if (others) continue;
      const sheet = file.sheets.find((s) => s.id === b.rule.trigger.sheet);
      const name = (r: Rule) => `“${r.text.replace(/\.$/, "")}”`;
      return `The rule ${name(a.rule)} can't be removed: ${name(b.rule)} runs when it ${what(sheet, b.rule)}, and nothing else does that. Remove or change ${name(b.rule)} first.`;
    }
  }
  return null;
}
