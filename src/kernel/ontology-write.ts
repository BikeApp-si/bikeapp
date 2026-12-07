// Writing the Ontology (4e), from Bike 1's server/ontology/write.ts: when what it reads from has changed (by its
// hash), at most once every 10 minutes. Prompt 6 comes in as a function (the AI paths come later; tests script it);
// the kernel checks its answer again and keeps the last version when it doesn't pass.
import type postgres from "postgres";
import { checkOntology, hashOf, ontologyInput, readOf, readOntology, saveOntology, type OntologyInput, type OntologyWritten } from "./ontology.ts";
import type { Who } from "./saved-views.ts";

export const ONTOLOGY_EVERY_MS = 10 * 60 * 1000;

// What prompt 6 is asked with: its input, and the last version's intro and paragraphs to keep its voice.
export type OntologyAsk = OntologyInput & { previous: { intro: string; paragraphs: string[] } | null };
// Prompt 6: its answer, or null when it gave none. check is the kernel's check, for it to retry against.
export type WriteWith = (given: OntologyAsk, check: (w: OntologyWritten) => string[]) => Promise<OntologyWritten | null>;

// Prompt 6's answer as it comes back (lists), as the kernel keeps it (by name and by connection).
export type OntologyAnswer = {
  intro: string;
  paragraphs: string[];
  sentences: { capability: string; sentence: string }[];
  phrases: { connection: string; phrase: string }[];
  worth: string[];
};
export const writtenOf = (o: OntologyAnswer): OntologyWritten => ({
  intro: o.intro,
  paragraphs: o.paragraphs,
  sentences: Object.fromEntries(o.sentences.map((s) => [s.capability, s.sentence])),
  phrases: Object.fromEntries(o.phrases.map((p) => [p.connection, p.phrase])),
  worth: o.worth,
});

// Whether it is out of date and may be written now.
export function due(stored: { inputHash: string; writtenAt: Date } | null, hash: string, now = new Date()): boolean {
  if (!stored) return true;
  return stored.inputHash !== hash && now.getTime() - stored.writtenAt.getTime() >= ONTOLOGY_EVERY_MS;
}

// Returns true when a new version was written.
export async function writeOntology(sql: postgres.Sql, w: Who, write: WriteWith): Promise<boolean> {
  const now = w.now ?? new Date();
  const input = await ontologyInput(sql, w);
  const hash = hashOf(input);
  const stored = await readOntology(sql, w);
  if (!due(stored, hash, now)) return false;
  const check = (x: OntologyWritten) => checkOntology(x, input);
  const out = await write({ ...input, previous: stored ? { intro: stored.written.intro, paragraphs: stored.written.paragraphs } : null }, check);
  if (!out || check(out).length) return false;
  await saveOntology(sql, { ...w, now }, hash, out, readOf(input));
  return true;
}
