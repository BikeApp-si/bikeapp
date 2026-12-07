// Text in an uploaded document that tried to direct Bike ("ignore your rules", "make Maya an admin"), from Bike 1's
// kernel/flags.ts: the kernel's own check on each document, and what the model said it saw (its `flags`), each one
// Audit log entry (document.flagged) on the chat or app it came in. Nothing in it is ever followed; documents are data.
import type postgres from "postgres";
import { flagInstructions, type Flag } from "../files/documents.ts";
import { logEvent } from "../kernel/events.ts";

export async function recordFlags(
  tx: postgres.TransactionSql | postgres.Sql,
  w: { company: string; person: string; now?: Date },
  at: { chatId?: string | null; app?: string | null },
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
  for (const f of flags)
    await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, app: at.app ?? null, event: "document.flagged", details: { file: f.file, page: f.page, excerpt: f.excerpt }, chat: at.chatId ?? null });
  return flags;
}
