// Email in (plan §9m, H2): an email's attachment (or, without one, its own words) read into a proposed row by prompt
// 5's form mode, exactly as a document dropped on a new row's form (read-into-form.ts), for the person who sent it:
// their access, the sheet's fields. The kernel reads the answer as it reads the form's (fieldsFrom). Text in it that
// tries to direct Bike is recorded (document.flagged) and never followed. Without a model, or when it fails, the
// kernel proposes the row with only its files (email-in.ts).
import type postgres from "postgres";
import { AiError, ask } from "../ai/gateway.ts";
import { readIntoFields } from "../ai/prompts/read-into-fields@1.ts";
import type { EmailInReader } from "../kernel/email-in.ts";
import { fieldsFrom, formReading } from "../kernel/read-into-fields.ts";
import { recordFlags } from "./flags.ts";

export function emailInReaderFor(sql: postgres.Sql, now: () => Date = () => new Date()): EmailInReader {
  return async (i) => {
    if (!i.document && !i.image) return { ok: false, why: "There was nothing to read." };
    const r = await formReading(sql, { company: i.company, person: i.person, now: now() }, i.app, i.sheet, { needFile: false });
    try {
      const out = await ask(
        readIntoFields,
        { capability: r.capability, rowName: r.rowName, columns: r.columns, people: r.people, document: i.document, image: i.image, formats: r.formats },
        { sql, company: i.company, person: i.person, app: r.app, now },
        { building: false },
      );
      const { values, unread } = fieldsFrom(r.sheet, out.values, r.keys);
      await recordFlags(sql, i.company, { who: i.person, app: r.app, when: now() }, i.document ? [i.document] : [{ name: "Photo", text: "" }], out.flags);
      return { ok: true, values, unread };
    } catch (e) {
      if (e instanceof AiError) return { ok: false, why: e.message };
      throw e;
    }
  };
}
