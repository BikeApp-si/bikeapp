// Customize's three suggestion chips (6b, 6g), from Bike 1's server/kernel/customize/suggestions.ts and the end of its
// server/chat/customize.ts. The small model writes them once after a version is saved; the kernel keeps only those
// that name things that exist, and only kinds Customize can apply. A failure leaves no chips; nothing waits on it.
import type postgres from "postgres";
import { AiError, ask } from "../ai/gateway.ts";
import { customizeSuggestions } from "../ai/prompts/customize-suggestions@2.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { customizeDescription } from "../kernel/customize/context.ts";
import { renderCapabilityText } from "../kernel/customize/text.ts";
import { norm } from "../kernel/plans/names.ts";
import { companyFormats } from "../kernel/settings.ts";

export const SUGGESTABLE = new Set(["add_step", "add_column", "rename", "add_person_to_role", "rule", "set_role_view", "set_labels"]);

type Suggestion = { text: string; kind: string; names: string[] };
const S = (company: string) => q(schemaFor(company));

// The suggestions worth showing: every name they rely on is a sheet, column, step or role of this app, or someone in
// People.
export function keepSuggestions(list: Suggestion[], file: CapabilityFile, people: string[]): string[] {
  const known = new Set(
    [
      ...file.sheets.flatMap((s) => [s.name, ...s.columns.map((c) => c.name), ...(s.steps ?? []).map((st) => st.name), ...(s.row ? [s.row.one, s.row.many] : [])]),
      ...file.roles.map((r) => r.name),
      ...people.flatMap((n) => [n, n.split(" ")[0]!]),
      file.name,
    ].map(norm),
  );
  return list
    .filter((s) => SUGGESTABLE.has(s.kind) && s.text.trim().length <= 40 && s.names.every((n) => known.has(norm(n))))
    .map((s) => s.text.trim())
    .slice(0, 3);
}

export async function saveSuggestions(sql: postgres.Sql, company: string, app: string, version: number, items: string[], at = new Date()) {
  await sql.unsafe(`insert into ${S(company)}.customize_suggestions (app, version, items, created_at) values ($1, $2, $3, $4) on conflict do nothing`, [app, version, sql.json(items), at.toISOString()]);
}

// The chips for the app's current version; none when they haven't been written (or the call failed). Admins only.
export async function suggestionsFor(sql: postgres.Sql, company: string, person: string, appRef: string): Promise<string[]> {
  const [p] = await sql.unsafe<{ admin: boolean }[]>(`select admin from ${S(company)}.people where id = $1`, [person]);
  if (!p?.admin) return [];
  const [row] = await sql.unsafe<{ items: string[] }[]>(
    `select s.items from ${S(company)}.customize_suggestions s join ${S(company)}.apps a on a.id = s.app and a.version = s.version where a.removed_at is null and (a.id = $1 or a.key = $1)`,
    [appRef],
  );
  return row?.items ?? [];
}

export async function writeSuggestions(sql: postgres.Sql, job: { company: string; person: string; appId: string; now?: Date }, version: number): Promise<void> {
  try {
    const apps = await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S(job.company)}.apps a join ${S(job.company)}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`);
    const files = new Map(apps.map((a) => [a.id, a.file] as const));
    const list = [...(await sql.unsafe<{ id: string; name: string; email: string }[]>(`select id, name, email from ${S(job.company)}.people order by name`))];
    const names = new Map(list.map((x) => [x.id, x.name]));
    const personName = (id: string) => names.get(id);
    const formats = await companyFormats(sql, job.company);
    const text = renderCapabilityText(files.get(job.appId)!, { capId: job.appId, files, personName, viewerId: null, withoutForm: true, formats })
      .map((s) => [s.heading, ...s.lines].join("\n"))
      .join("\n\n");
    const out = await ask(
      customizeSuggestions,
      { capability: customizeDescription(job.appId, files, personName), text, people: list.map((x) => ({ name: x.name, email: x.email })) },
      { sql, company: job.company, person: job.person, app: job.appId, ...(job.now ? { now: () => job.now! } : {}) },
      { building: false },
    );
    const kept = keepSuggestions(out.suggestions, files.get(job.appId)!, list.map((x) => x.name));
    await saveSuggestions(sql, job.company, job.appId, version, kept, job.now);
  } catch (e) {
    if (!(e instanceof AiError)) console.error(e);
  }
}
