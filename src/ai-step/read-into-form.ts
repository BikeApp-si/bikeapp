// 7c: a document read into a new row's form by prompt 5's form mode (Bike 1's server/ai-step/read-into-form.ts), its
// answer turned into the form's values by the kernel. Nothing is saved: the person checks the form and creates the
// row. Freewheel keeps no uploaded files yet, so the document comes as its text; the form's file column stays empty.
// Text in it that tries to direct Bike is recorded (document.flagged) and never followed.
import type postgres from "postgres";
import { AiError, ask } from "../ai/gateway.ts";
import { readIntoFields } from "../ai/prompts/read-into-fields@1.ts";
import { fieldsFrom, formReading } from "../kernel/read-into-fields.ts";
import { recordFlags } from "./flags.ts";

export type ReadDocument = { name: string; pages: number | null; text: string };
export type FormRead = { ok: true; values: Record<string, unknown>; unread: string[] } | { ok: false; error: string; problems: string[] };

// Throws the kernel's refusal (KernelError) for someone who can't add rows to the sheet, or a sheet with no file column.
export async function readIntoForm(sql: postgres.Sql, ctx: { company: string; person: string; now?: Date }, appRef: string, sheetId: string, document: ReadDocument): Promise<FormRead> {
  const r = await formReading(sql, ctx, appRef, sheetId);
  const now = () => ctx.now ?? new Date();
  try {
    const out = await ask(
      readIntoFields,
      { capability: r.capability, rowName: r.rowName, columns: r.columns, people: r.people, document, image: null, formats: r.formats },
      { sql, company: ctx.company, person: ctx.person, app: r.app, now },
      { building: false },
    );
    const { values, unread } = fieldsFrom(r.sheet, out.values, r.keys);
    await recordFlags(sql, ctx.company, { who: ctx.person, app: r.app, when: now() }, [document], out.flags);
    return { ok: true, values, unread };
  } catch (e) {
    if (e instanceof AiError) return { ok: false, error: e.message, problems: [] };
    throw e;
  }
}
