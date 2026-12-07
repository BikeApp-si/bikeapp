// The coherence check, the kernel's side (Bike 1's server/kernel/coherence.ts): what prompt 4's coherence mode reads
// (each app's Customize text, as the Ontology has it, and the company rules), the check of what it found, and the one
// current result. Shown on the Ontology under Worth a look, before prompt 6's items, at most 5 in all (ontology.ts).
import { createHash } from "node:crypto";
import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { KernelError } from "./company.ts";
import type { CoherenceItem, OntologyInput } from "./ontology.ts";
import type { Who } from "./saved-views.ts";

export type StoredCoherence = { inputHash: string; items: CoherenceItem[]; checkedAt: Date };

// The company's rules go along only when there are any, so a company without them is checked exactly as before.
export const coherenceInputOf = (o: OntologyInput) => ({
  capabilities: o.capabilities.map((c) => ({ name: c.name, text: c.text })),
  ...(o.companyRules?.length ? { companyRules: o.companyRules } : {}),
});
export const coherenceHash = (o: OntologyInput) => createHash("sha256").update(JSON.stringify(coherenceInputOf(o))).digest("hex");

// Each item names apps that exist and no number their texts don't have.
export function checkCoherence(items: CoherenceItem[], o: OntologyInput): string[] {
  const problems: string[] = [];
  const names = new Set(o.capabilities.map((c) => c.name));
  const given = new Set(([...o.capabilities.map((c) => c.text), ...(o.companyRules ?? []).map((r) => r.text)].join(" ").match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "")));
  for (const it of items) {
    for (const n of it.capabilities) if (!names.has(n)) problems.push(`"${n}" isn't an app; use ${[...names].join(", ")}.`);
    for (const n of (it.text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => x.replace(/,/g, ""))) if (!given.has(n)) problems.push(`${n} isn't in the app texts.`);
  }
  return problems;
}

const S = (w: Who) => q(schemaFor(w.company));

export async function readCoherence(sql: postgres.Sql, w: Who): Promise<StoredCoherence | null> {
  const [c] = await sql.unsafe<{ input_hash: string; items: CoherenceItem[]; checked_at: Date }[]>(`select input_hash, items, checked_at from ${S(w)}.coherence`);
  return c ? { inputHash: c.input_hash, items: c.items, checkedAt: c.checked_at } : null;
}

// Admins only; the result replaces the one before.
export async function saveCoherence(sql: postgres.Sql, w: Who, inputHash: string, items: CoherenceItem[]): Promise<void> {
  await sql.begin(async (tx) => {
    const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${S(w)}.people where id = $1`, [w.person]);
    if (!p?.admin) throw new KernelError("Only admins can do that.");
    await tx.unsafe(
      `insert into ${S(w)}.coherence (input_hash, items, checked_at) values ($1, $2, $3) on conflict (one) do update set input_hash = excluded.input_hash, items = excluded.items, checked_at = excluded.checked_at`,
      [inputHash, tx.json(items as never), (w.now ?? new Date()).toISOString()],
    );
  });
}
