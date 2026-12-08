// Adding an app set (G1), from Bike 1's server/kernel/gallery/add.ts. Nothing is live until an admin clicks: the
// preview says what would be added and every reason it can't be; Add makes it in one change set (the way in
// "gallery"), each app with its capability.created entry, the set's company rules added to the company's, and one
// set.added entry with the set's name and version. No AI. Names that clash with an app the company has are refused,
// never merged. The Ontology's writer is queued afterwards, as after a build.
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { queueOntology } from "../ai/ontology.ts";
import type { CompanyRule } from "../appfile/company.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { KernelError, installAppsIn } from "../kernel/company.ts";
import { saveCompanyRulesIn } from "../kernel/company-rules.ts";
import { renderCapabilityText, type TextSection } from "../kernel/customize/text.ts";
import { newId } from "../kernel/customize/names.ts";
import { logEvent } from "../kernel/events.ts";
import { companyFormats } from "../kernel/settings.ts";
import { loadSetup, type Setup } from "../kernel/setup.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { checkFilled } from "./check.ts";
import { building } from "../tenancy.ts";
import { referencesIn, type AppSet, type Filled } from "./format.ts";

export type SetChoice = {
  apps: string[]; // the set's app keys picked
  slots: Record<string, string[]>; // slot key → the people filling it
};

export type SetPreview = {
  problems: string[];
  apps: { key: string; name: string }[];
  slots: { key: string; name: string; people: string[] }[]; // the slots the picked apps use, with who fills them
  // G2: with no problems, the plan as the admin reads it before Add: each app's text with the company's people
  // (the admin as "You") and what adding changes elsewhere.
  plan?: { key: string; sections: TextSection[] }[];
  alsoChanges?: string[];
};

export type Who = { company: string; person: string; now?: Date };

const words = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));
const nameOf = (set: AppSet, app: string) => (set.files[app] as { name: string }).name;
const today = (at: Date) => at.toISOString().slice(0, 10);

// The set as far as the picked apps go: their files, in the set's order, and the company rules whose apps were all
// picked.
function picked(set: AppSet, apps: string[]): AppSet {
  const keep = set.apps.filter((a) => apps.includes(a));
  const companyRules = set.companyRules.filter((r) => [...referencesIn(r).apps].every((a) => keep.includes(a)));
  return { ...set, apps: keep, files: Object.fromEntries(keep.map((a) => [a, set.files[a]])), companyRules };
}

function previewWith(setup: Setup, set: AppSet, choice: SetChoice): SetPreview & { sub: AppSet } {
  const problems: string[] = [];
  for (const a of choice.apps) if (!set.apps.includes(a)) problems.push(`“${a}” isn't an app of ${set.name}.`);
  const sub = picked(set, choice.apps);
  if (!sub.apps.length) problems.push("Pick at least one app to add.");

  // An app that links to, or hands work to, an app of the set that isn't picked can't come alone.
  for (const app of sub.apps)
    for (const needs of referencesIn(sub.files[app]).apps)
      if (!sub.apps.includes(needs)) problems.push(`${nameOf(set, app)} needs ${nameOf(set, needs)}, so add them together.`);

  const have = new Map(setup.apps.map((a) => [a.file.name.trim().toLowerCase(), a.file.name]));
  for (const app of sub.apps) {
    const clash = have.get(nameOf(set, app).trim().toLowerCase());
    if (clash) problems.push(`You already have an app called ${clash}.`);
  }

  const used = referencesIn([sub.files, sub.companyRules]);
  const slots = set.slots.filter((s) => used.slots.has(s.key));
  for (const s of slots) {
    const ids = choice.slots[s.key] ?? [];
    const unknown = ids.filter((id) => !setup.people.has(id));
    if (unknown.length) problems.push(`${s.name}: someone picked isn't in People.`);
    else if (!ids.length) problems.push(`Pick who is ${s.name}.`);
    else if ((used.single.has(s.key) || s.one) && ids.length > 1) problems.push(`${s.name} is one person: pick one.`);
  }
  return {
    problems,
    sub,
    apps: sub.apps.map((a) => ({ key: a, name: nameOf(set, a) })),
    slots: slots.map((s) => ({ key: s.key, name: s.name, people: (choice.slots[s.key] ?? []).map((id) => setup.people.get(id)?.name ?? "") })),
  };
}

const worldOf = (setup: Setup) => new Map<string, CapabilityFile>(setup.apps.map((a) => [a.id, a.file]));

async function mustBeAdmin(setup: Setup, person: string) {
  if (!setup.people.get(person)?.admin) throw new KernelError("Only admins can do that.");
}

const companyRulesOf = async (tx: postgres.TransactionSql, company: string): Promise<CompanyRule[]> =>
  (await tx.unsafe<{ rules: CompanyRule[] }[]>(`select rules from ${q(schemaFor(company))}.company_rules order by version desc limit 1`))[0]?.rules ?? [];

// What adding would do, checked by the kernel as Add will check it; nothing is saved.
export async function previewSet(sql: postgres.Sql, w: Who, set: AppSet, choice: SetChoice): Promise<SetPreview> {
  return sql.begin(async (tx) => {
    const setup = await loadSetup(tx, w.company, today(w.now ?? new Date()));
    await mustBeAdmin(setup, w.person);
    const { sub, ...out } = previewWith(setup, set, choice);
    if (out.problems.length) return out;
    const filled: Filled = { apps: Object.fromEntries(sub.apps.map((a) => [a, randomUUID()])), slots: choice.slots };
    const world = worldOf(setup);
    const checked = checkFilled(sub, filled, world, new Set(setup.people.keys()));
    if (!checked.ok) return { ...out, problems: checked.problems };
    const files = new Map([...world, ...checked.files]);
    const company = [...(await companyRulesOf(tx, w.company)), ...checked.companyRules];
    const formats = await companyFormats(tx, w.company);
    const plan = sub.apps.map((key) => {
      const capId = filled.apps[key]!;
      const ctxText = { capId, files, personName: (id: string) => setup.people.get(id)?.name, viewerId: w.person, company, formats };
      return { key, sections: renderCapabilityText(checked.files.get(capId)!, ctxText) };
    });
    // Everyone filling a slot, in the slots' order, the admin as "you".
    const ids = [...new Set(out.slots.flatMap((s) => choice.slots[s.key] ?? []))];
    const named = ids.map((id) => (id === w.person ? "you" : (setup.people.get(id)?.name ?? ""))).filter(Boolean);
    const alsoChanges = [
      ...checked.companyRules.map((r) => `Ontology › Company rules: adds “${r.text}”`),
      ...(named.length ? [`People: ${words(named)} ${named.length > 1 || named[0] === "you" ? "get roles" : "gets a role"} in these apps.`] : []),
    ];
    return { ...out, plan, alsoChanges };
  });
}

// A company rule's id the company already uses gets the first free one after it ("approvals_2").
function freeIds(have: CompanyRule[], adding: CompanyRule[]): CompanyRule[] {
  const used = new Set(have.map((r) => r.id));
  return adding.map((r) => {
    let id = r.id;
    for (let n = 2; used.has(id); n++) id = `${r.id.slice(0, 36)}_${n}`;
    used.add(id);
    return { ...r, id };
  });
}

export type Added = { changeSet: string; apps: { key: string; id: string; name: string }[] };

export async function addSet(sql: postgres.Sql, w: Who, set: AppSet, choice: SetChoice): Promise<Added> {
  const added = await building(sql).begin((tx) => adding(tx, w, set, choice));
  await queueOntology(sql, w);
  return added;
}

async function adding(tx: postgres.TransactionSql, w: Who, set: AppSet, choice: SetChoice): Promise<Added> {
  const at = w.now ?? new Date();
  const setup = await loadSetup(tx, w.company, today(at));
  await mustBeAdmin(setup, w.person);
  const { sub, problems, slots } = previewWith(setup, set, choice);
  if (problems.length) throw new KernelError(problems[0]!, problems);
  const filled: Filled = { apps: Object.fromEntries(sub.apps.map((a) => [a, randomUUID()])), slots: choice.slots };
  const checked = checkFilled(sub, filled, worldOf(setup), new Set(setup.people.keys()));
  if (!checked.ok) throw new KernelError(checked.problems[0]!, checked.problems);

  // Each app a short key for its address and tables, unlike any other app's.
  const taken = new Set(setup.apps.map((a) => a.key));
  const given = sub.apps.map((a) => {
    const key = newId(newId(nameOf(set, a), new Set()).slice(0, 24).replace(/_+$/, "") || "app", taken);
    taken.add(key);
    return { key, id: filled.apps[a]!, file: checked.files.get(filled.apps[a]!)! };
  });
  const versions = await installAppsIn(tx, w.company, given, w.person, at);

  const s = q(schemaFor(w.company));
  const changeSet = randomUUID();
  await tx.unsafe(`insert into ${s}.change_sets (id, at, who, way) values ($1, $2, $3, 'gallery')`, [changeSet, at.toISOString(), w.person]);
  for (const [i, g] of given.entries()) {
    await tx.unsafe(`insert into ${s}.app_changes (change_set, app, from_version, to_version) values ($1, $2, 0, $3)`, [changeSet, g.id, versions[i]!]);
    await logEvent(tx, w.company, { at, who: w.person, app: g.id, event: "capability.created", details: { version: versions[i], changeSet, name: g.file.name, source: "gallery" } });
  }
  if (checked.companyRules.length) {
    const have = await companyRulesOf(tx, w.company);
    await saveCompanyRulesIn(tx, w.company, w.person, [...have, ...freeIds(have, checked.companyRules)], at);
  }
  await logEvent(tx, w.company, {
    at,
    who: w.person,
    event: "set.added",
    details: {
      set: set.name,
      version: set.version,
      apps: sub.apps.map((a) => nameOf(set, a)),
      // As the Audit log reads it: "2 roles (Approver: Priya Nair, Team leads: Rita Gomez and Priya Nair)".
      roles: slots.map((sl) => `${sl.name}: ${sl.people.join(" and ")}`),
      ...(checked.companyRules.length ? { companyRules: checked.companyRules.length } : {}),
      changeSet,
    },
  });
  return { changeSet, apps: sub.apps.map((a, i) => ({ key: a, id: given[i]!.id, name: nameOf(set, a) })) };
}

// Who might fill each slot, from People's job titles ("Principal" fills Principal), for the add flow to suggest.
export function suggestSlots(set: AppSet, people: { id: string; title: string | null }[]): Record<string, string[]> {
  const norm = (t: string) => t.trim().toLowerCase();
  return Object.fromEntries(
    set.slots.map((s) => {
      const titles = new Set(s.titles.map(norm));
      return [s.key, people.filter((p) => p.title && titles.has(norm(p.title))).map((p) => p.id)];
    }),
  );
}
