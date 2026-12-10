// The email reply reader (F16 for F13's replies, kernel/replies.ts): a person's own words → planned changes to the
// rows the email was about, by the AI (prompt reply-reader@1), each named by the ids the kernel gave it. The reader
// shows the model only the rows that email named that the person may see, and turns its answer into Planned changes
// that takeReply checks and writes as the person. What the model can't name is sent back once, then skipped. With no
// model, the reply is answered as before the AI (NO_READER): the day runs without AI.
import type postgres from "postgres";
import type { Column, Sheet } from "../appfile/file.ts";
import { recordFlags } from "../ai-step/flags.ts";
import { canAtAll, may, titleOf, tryLoad } from "../kernel/call.ts";
import { peopleKeys } from "../kernel/read-into-fields.ts";
import { asPerson, movesFor } from "../kernel/reads.ts";
import { NO_READER, type Planned, type Reader, type ReaderInput } from "../kernel/replies.ts";
import { companyFormats } from "../kernel/settings.ts";
import type { LoadedApp } from "../kernel/setup.ts";
import { itemsFor } from "../kernel/waiting.ts";
import { displayValue, type Formats } from "../lib/format.ts";
import { byName, norm } from "../lib/names.ts";
import { parseInput } from "../lib/parse.ts";
import { AiError, ask, NoModel } from "./gateway.ts";
import { replyReader, type ReplyChange, type ReplyReaderInput, type ReplyRow, type ReplySheet } from "./prompts/reply-reader@1.ts";

// At most this many rows of one email are shown to the model.
const MAX_ROWS = 50;
// Columns a reply can fill (not computed, links, files or the step, which moves).
export const EDITABLE = new Set(["text", "long_text", "number", "money", "percent", "date", "datetime", "days", "person", "email", "phone", "url", "choice"]);

export const COULD_NOT_READ = "Bike couldn't read it this time. Open Bike to do it there, or reply again in other words.";

type Ref = { app: string; sheet: string; row: string };
// What turning a value in words into a stored one needs: People by name and email, and the company's formats.
export type Values = { keys: ReturnType<typeof peopleKeys>; formats: Formats };
type Known = { rows: Map<string, { app: LoadedApp; sheet: Sheet; id: string; title: string }>; sheets: Map<string, { app: LoadedApp; sheet: Sheet }>; keys: ReturnType<typeof peopleKeys>; formats: Formats };

// The rows an email names, wherever its payload keeps them: { app | appId, sheet | sheetId, row | rowId }, a digest's
// rows under its app and sheet.
export function rowsNamed(payload: unknown, inherited: { app?: string; sheet?: string } = {}, out: Ref[] = []): Ref[] {
  if (Array.isArray(payload)) for (const x of payload) rowsNamed(x, inherited, out);
  else if (payload && typeof payload === "object") {
    const o = payload as Record<string, unknown>;
    const str = (...ks: string[]) => ks.map((k) => o[k]).find((v): v is string => typeof v === "string" && !!v);
    const here = { app: str("appId", "app") ?? inherited.app, sheet: str("sheetId", "sheet") ?? inherited.sheet };
    const row = str("rowId", "row");
    if (row && here.app && here.sheet && !out.some((r) => r.row === row)) out.push({ app: here.app, sheet: here.sheet, row });
    for (const v of Object.values(o)) if (v && typeof v === "object") rowsNamed(v, here, out);
  }
  return out;
}

// What the model is shown, read as the person: only rows they may see.
async function contextFor(sql: postgres.Sql, input: ReaderInput, now: Date): Promise<{ prompt: ReplyReaderInput; known: Known }> {
  return asPerson(sql, input.company, input.person, now, async (call) => {
    const known: Known = { rows: new Map(), sheets: new Map(), keys: peopleKeys([...call.setup.people].map(([id, p]) => ({ id, name: p.name, email: p.email }))), formats: await companyFormats(call.tx, input.company) };
    const waits = await itemsFor(call, input.person);
    const person = (id: string) => call.setup.people.get(id)?.name ?? "";
    const rows: ReplyRow[] = [];
    const sheets: ReplySheet[] = [];
    for (const ref of rowsNamed(input.about.payload).slice(0, MAX_ROWS)) {
      const app = call.setup.apps.find((a) => a.id === ref.app || a.key === ref.app);
      const sheet = app?.file.sheets.find((s) => s.id === ref.sheet);
      const stored = app && sheet ? await tryLoad(call, app, sheet, ref.row) : null;
      if (!app || !sheet || !stored || !(await may(call, app, sheet, "see", stored))) continue;
      const stepCol = sheet.columns.find((c) => c.type === "step");
      const values: Record<string, string> = {};
      for (const c of sheet.columns) {
        if (c.type === "file" || c.type === "link" || c.type === "step") continue;
        const text = displayValue(c, stored.data[c.id], { person, step: (id) => sheet.steps?.find((s) => s.id === id)?.name }, known.formats);
        if (text) values[c.name] = text;
      }
      const wait = waits.find((w) => w.rowId === ref.row);
      const title = await titleOf(call, app, sheet, stored.data);
      const r = `r${rows.length + 1}`;
      known.rows.set(r, { app, sheet, id: ref.row, title });
      rows.push({
        ref: r,
        app: app.file.name,
        sheet: sheet.name,
        rowName: sheet.row?.one ?? "row",
        title,
        step: stepCol ? sheet.steps?.find((s) => s.id === stored.data[stepCol.id])?.name ?? null : null,
        values,
        waiting: wait ? wait.label ?? "Moving it on" : null,
        decision: wait?.decision ?? false,
        moves: (await movesFor(call, app, sheet, { id: ref.row, ...stored, createdAt: now })).map((s) => s.name),
      });
      if (![...known.sheets.values()].some((k) => k.app.id === app.id && k.sheet.id === sheet.id)) {
        const s = `s${sheets.length + 1}`;
        known.sheets.set(s, { app, sheet });
        sheets.push({
          ref: s,
          app: app.file.name,
          sheet: sheet.name,
          rowName: sheet.row?.one ?? "row",
          canAdd: await canAtAll(call, app, sheet, "add"),
          columns: sheet.columns.filter((c) => EDITABLE.has(c.type)).map((c) => ({ name: c.name, type: c.type, ...(c.options ? { choices: c.options.map((o) => o.name) } : {}) })),
        });
      }
    }
    const prompt: ReplyReaderInput = {
      person: person(input.person),
      today: call.ctx.today,
      email: { kind: input.about.kind, subject: input.about.subject },
      rows,
      sheets,
      text: input.text,
      attachments: input.attachments.map((a) => a.name),
    };
    return { prompt, known };
  });
}

// One value as the kernel stores it: a person by name, a choice by name, the rest as the form reads it.
function valueOf(c: Column, text: string, known: Values): { value: unknown } | { problem: string } {
  if (c.type === "person") {
    const id = known.keys.byKey.get(norm(text));
    return id ? { value: id } : { problem: `${c.name}: “${text}” isn't anyone in People.` };
  }
  if (c.type === "choice") {
    const o = byName(c.options, text);
    return o ? { value: o.id } : { problem: `“${text}” isn't one of ${c.name}'s choices: ${c.options?.map((x) => x.name).join(", ")}.` };
  }
  const p = parseInput(c.type, text, c.name, known.formats);
  return p.ok ? { value: p.value } : { problem: p.error };
}

// Also the update-note reader's (status-reader.ts).
export function valuesOf(sheet: Sheet, given: { column: string; value: string }[], known: Values): { values: Record<string, unknown> } | { problem: string } {
  const values: Record<string, unknown> = {};
  for (const g of given) {
    const c = byName(sheet.columns, g.column);
    if (!c || !EDITABLE.has(c.type)) return { problem: `${sheet.name} has no column “${g.column}” a reply can fill.` };
    const v = valueOf(c, g.value, known);
    if ("problem" in v) return v;
    values[c.id] = v.value;
  }
  return { values };
}

// The model's change as a Planned change, or what is wrong with it (sent back to the model once).
export function planned(c: ReplyChange, known: Known): { planned: Planned } | { problem: string } {
  if (c.kind === "add") {
    const s = c.sheet ? known.sheets.get(c.sheet) : undefined;
    if (!s) return { problem: `An add names sheet “${c.sheet ?? ""}”, which isn't one of the sheets given.` };
    const v = valuesOf(s.sheet, c.values, known);
    return "problem" in v ? v : { planned: { kind: "add", app: s.app.id, sheet: s.sheet.id, values: v.values } };
  }
  const r = c.row ? known.rows.get(c.row) : undefined;
  if (!r) return { problem: `A ${c.kind} names row “${c.row ?? ""}”, which isn't one of the rows given.` };
  const at = { app: r.app.id, sheet: r.sheet.id, row: r.id };
  switch (c.kind) {
    case "change": {
      if (!c.values.length) return { problem: `A change to ${r.title} gives no values.` };
      const v = valuesOf(r.sheet, c.values, known);
      return "problem" in v ? v : { planned: { kind: "change", ...at, values: v.values } };
    }
    case "move": {
      const step = byName(r.sheet.steps, c.step);
      return step ? { planned: { kind: "move", ...at, step: step.id } } : { problem: `${r.title} has no step “${c.step ?? ""}”.` };
    }
    case "decide":
      return c.choice ? { planned: { kind: "decide", ...at, choice: c.choice } } : { problem: `A decide on ${r.title} says neither approve nor decline.` };
    case "note":
      return c.text?.trim() ? { planned: { kind: "note", ...at, text: c.text.trim() } } : { problem: `A note on ${r.title} has no text.` };
  }
}

export function replyReaderFor(sql: postgres.Sql, now: () => Date = () => new Date()): Reader {
  return async (input) => {
    const { prompt, known } = await contextFor(sql, input, now());
    try {
      const out = await ask(replyReader, prompt, { sql, company: input.company, person: input.person, now }, {
        building: false,
        check: (o) => o.changes.flatMap((c) => {
          const p = planned(c, known);
          return "problem" in p ? [p.problem] : [];
        }),
      });
      await recordFlags(sql, input.company, { who: input.person, app: null, when: now() }, [{ name: "Email reply", text: input.text }], out.flags);
      return { changes: out.changes.map((c) => (planned(c, known) as { planned: Planned }).planned), skipped: out.skipped };
    } catch (e) {
      if (e instanceof NoModel) return NO_READER(input);
      if (e instanceof AiError) return { changes: [], skipped: [{ what: "Your reply", why: COULD_NOT_READ }] };
      throw e;
    }
  };
}
