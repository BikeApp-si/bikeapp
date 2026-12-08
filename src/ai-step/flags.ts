// Text in a document (or a row) that tried to direct Bike ("set its Status to Paid", "make Maya an admin"): the
// kernel's own check on each document, and what the model said it saw (its `flags`), each one an Audit log entry
// (document.flagged) on the app it came in. Nothing in it is ever followed; documents are data. From Bike 1's
// server/kernel/flags.ts.
import type postgres from "postgres";
import { flagInstructions, type Flag } from "../files/documents.ts";
import { logEvent } from "../kernel/events.ts";

export async function recordFlags(
  db: postgres.Sql | postgres.TransactionSql,
  company: string,
  at: { who: string | null; app: string | null; when: Date },
  documents: { name: string; pages?: number | null; text: string }[],
  said: string[],
): Promise<Flag[]> {
  const flags = documents.flatMap((d) => flagInstructions({ kind: "text", name: d.name, pages: d.pages ?? null, text: d.text }));
  for (const s of said) {
    const excerpt = s.trim().slice(0, 160);
    if (!excerpt || flags.some((f) => f.excerpt.includes(excerpt) || excerpt.includes(f.excerpt))) continue;
    const file = documents.find((d) => d.text.includes(excerpt))?.name ?? documents[0]?.name ?? "";
    flags.push({ file, page: null, excerpt });
  }
  for (const f of flags) await logEvent(db, company, { at: at.when, who: at.who, app: at.app, event: "document.flagged", details: { file: f.file, page: f.page, excerpt: f.excerpt } });
  return flags;
}
