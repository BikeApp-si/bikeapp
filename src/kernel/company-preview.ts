// A company rule before it is saved (Bike 1's previewCompanyRules in server/kernel/company-rules.ts): the company's
// rules as they would be, checked as a save would check them, and each part of the one rule being changed replayed on
// its app's last 90 days (preview.ts). Warnings say when someone the rule names can't see the app, so the row waiting
// on them wouldn't show. Read-only: nothing is saved; the Audit log notes the preview.
import type postgres from "postgres";
import { companyRulesSchema, type CompanyRule } from "../appfile/company.ts";
import type { Sheet } from "../appfile/file.ts";
import { rolesOf } from "./access.ts";
import { problemsOf } from "./company-rules.ts";
import { logEvent } from "./events.ts";
import { previewOn, type RulePreview } from "./preview.ts";
import { asPerson } from "./reads.ts";
import { companyRuleSet } from "./rule-set.ts";

export type CompanyPreviewPart = { capabilityId: string; capability: string; sheet: string; when: string; preview: RulePreview };
export type CompanyPreview = { problems: string[]; parts: CompanyPreviewPart[]; warnings: string[] };

type Who = { company: string; person: string; now?: Date };

export async function previewCompanyRules(sql: postgres.Sql, w: Who, raw: unknown, ruleId: string | null): Promise<CompanyPreview> {
  const at = w.now ?? new Date();
  const parsed = companyRulesSchema.safeParse(raw);
  if (!parsed.success) return { problems: parsed.error.issues.map((i) => i.message), parts: [], warnings: [] };
  return asPerson(sql, w.company, w.person, at, async (read) => {
    const call = { ...read, ctx: { ...read.ctx, now: at } };
    const { setup, tx } = call;
    const files = new Map(setup.apps.map((a) => [a.id, a.file]));
    const problems = problemsOf(files, new Set(setup.people.keys()), parsed.data);
    if (problems.length) return { problems, parts: [], warnings: [] };
    const parts: CompanyPreviewPart[] = [];
    const warnings: string[] = [];
    const changed = parsed.data.find((r) => r.id === ruleId);
    for (const e of companyRuleSet({ version: 0, rules: parsed.data }).filter((x) => x.source.kind === "company" && x.source.ruleId === ruleId)) {
      const app = setup.apps.find((a) => a.id === e.capabilityId)!;
      const sheet = app.file.sheets.find((s) => s.id === e.rule.trigger.sheet)!;
      const part = changed!.applications.find((a) => a.id === e.rule.id)!;
      parts.push({ capabilityId: app.id, capability: app.file.name, sheet: sheet.name, when: whenOf(part, sheet.name), preview: await previewOn(call, app.id, e.rule) });
      const rowsWord = sheet.row?.many ?? "rows";
      for (const a of e.rule.actions) {
        const named = a.kind === "ask_person" && a.person ? [a.person] : a.kind === "notify" ? (a.people ?? []) : [];
        for (const personId of named) {
          if (canSee(await rolesOf(tx, setup, app, personId), sheet)) continue;
          const who = setup.people.get(personId)?.name.split(" ")[0] ?? "Someone";
          warnings.push(
            a.kind === "ask_person"
              ? `${who} can't see ${app.file.name}, so the ${rowsWord} that wait on them won't show in their Waiting on me. Add them to a role there first, or ask someone who can see them.`
              : `${who} can't see ${app.file.name}, so the email about these ${rowsWord} won't open them. Add them to a role there first.`,
          );
        }
      }
    }
    await logEvent(tx, w.company, { at, who: w.person, event: "company_rules.preview", details: { rule: changed?.text ?? null, parts: parts.length } });
    return { problems: [], parts, warnings: [...new Set(warnings)] };
  });
}

const canSee = (roles: { can: string[]; sheets?: string[] }[], sheet: Sheet) => roles.some((r) => r.can.includes("see") && (!r.sheets || r.sheets.includes(sheet.id)));

// "A row in Expenses is added": the part's own trigger, in plain words.
function whenOf(part: CompanyRule["applications"][number], sheet: string): string {
  const t = part.trigger;
  const what = t.kind === "row_created" ? "is added" : t.kind === "enters_step" ? `reaches ${t.step}` : t.kind === "field_changed" ? `changes its ${t.field}` : "has a date come";
  return `A row in ${sheet} ${what}${part.condition ? ", when its condition holds" : ""}`;
}
