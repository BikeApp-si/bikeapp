// The update-note reader (plan §9l, H1): a person's note, and their answers to Bike's questions about it → planned
// changes across their apps, by the AI (prompt status-reader@1), each named by the ids the kernel gave it. The model is
// shown only the apps, sheets and rows the person may see, read as them; its answer is turned into the kernel's
// changes, which kernel/update-notes.ts previews and, once the person clicks Apply, writes as them. What the model names
// that it wasn't given is sent back once. With no model the caller says so (NoModel): the day runs without AI.
import type postgres from "postgres";
import type { Sheet } from "../appfile/file.ts";
import { recordFlags } from "../ai-step/flags.ts";
import { canAtAll, titleOf, type Call } from "../kernel/call.ts";
import { peopleKeys } from "../kernel/read-into-fields.ts";
import { appsFor, asPerson, listRows, movesFor, type Row } from "../kernel/reads.ts";
import { companyFormats } from "../kernel/settings.ts";
import type { LoadedApp } from "../kernel/setup.ts";
import type { CouldNot, NoteOp } from "../kernel/update-notes.ts";
import { displayValue } from "../lib/format.ts";
import { byName, norm } from "../lib/names.ts";
import { ask, type Who } from "./gateway.ts";
import { statusReader, type NoteChange, type NoteRow, type NoteSheet, type StatusReaderInput } from "./prompts/status-reader@1.ts";
import { EDITABLE, valuesOf, type Values } from "./reply-reader.ts";

// How many rows the model is shown: in one sheet, and in all.
export const ROWS_A_SHEET = 30;
export const ROWS_IN_ALL = 150;
// How many rows of a sheet are looked through for those.
const LOOKED_AT = 500;

export type NoteInput = { company: string; person: string; conversation: { from: "person" | "bike"; text: string }[]; documents: { name: string; text: string }[] };
export type NoteReading = { ops: NoteOp[]; couldNot: CouldNot[]; questions: string[] };

type Known = Values & { rows: Map<string, { app: LoadedApp; sheet: Sheet; id: string }>; sheets: Map<string, { app: LoadedApp; sheet: Sheet }> };
type Candidate = { app: LoadedApp; sheet: Sheet; row: Row; title: string; named: boolean };

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// The rows a note may be about, of those the person may see: the ones it names by title first, then the ones not at
// an end step, newest first; in a fixed order, so the same note on the same rows asks the same.
async function candidates(call: Call, apps: LoadedApp[], words: string): Promise<Candidate[]> {
  const out: Candidate[] = [];
  for (const app of apps)
    for (const sheet of app.file.sheets) {
      if (sheet.kind === "lines" || !(await canAtAll(call, app, sheet, "see"))) continue;
      const stepCol = sheet.columns.find((c) => c.type === "step");
      const mine: Candidate[] = [];
      for (const row of await listRows(call, app.id, sheet.id, { limit: LOOKED_AT })) {
        const title = await titleOf(call, app, sheet, row.data);
        const named = norm(title).length >= 3 && words.includes(norm(title));
        const ended = !!stepCol && !!sheet.steps?.find((s) => s.id === row.data[stepCol.id])?.end;
        if (named || !ended) mine.push({ app, sheet, row, title, named });
      }
      const newest = (a: Candidate, b: Candidate) => Number(b.named) - Number(a.named) || b.row.createdAt.getTime() - a.row.createdAt.getTime() || byText(a.row.id, b.row.id);
      out.push(...mine.sort(newest).slice(0, ROWS_A_SHEET));
    }
  const kept = [...out.filter((c) => c.named), ...out.filter((c) => !c.named)].slice(0, ROWS_IN_ALL);
  return kept.sort((a, b) => byText(a.app.file.name, b.app.file.name) || byText(a.sheet.name, b.sheet.name) || byText(a.title, b.title) || byText(a.row.id, b.row.id));
}

// What the model is shown, read as the person: only what they may see.
async function contextFor(sql: postgres.Sql, input: NoteInput, now: Date): Promise<{ prompt: StatusReaderInput; known: Known }> {
  return asPerson(sql, input.company, input.person, now, async (call) => {
    const people = [...call.setup.people].map(([id, p]) => ({ id, name: p.name, email: p.email }));
    const known: Known = { rows: new Map(), sheets: new Map(), keys: peopleKeys(people), formats: await companyFormats(call.tx, input.company) };
    const name = (id: unknown) => (typeof id === "string" ? (call.setup.people.get(id)?.name ?? "") : "");
    const apps = (await appsFor(call)).sort((a, b) => byText(a.file.name, b.file.name));
    const words = norm([...input.conversation.map((m) => m.text), ...input.documents.map((d) => d.text)].join("\n"));

    const rows: NoteRow[] = [];
    for (const c of await candidates(call, apps, words)) {
      const stepCol = c.sheet.columns.find((x) => x.type === "step");
      const values: Record<string, string> = {};
      for (const col of c.sheet.columns) {
        if (col.type === "file" || col.type === "link" || col.type === "step") continue;
        const text = displayValue(col, c.row.data[col.id], { person: name, step: (id) => c.sheet.steps?.find((s) => s.id === id)?.name }, known.formats);
        if (text) values[col.name] = text;
      }
      const personCol = c.sheet.columns.find((x) => x.type === "person");
      const ref = `r${rows.length + 1}`;
      known.rows.set(ref, { app: c.app, sheet: c.sheet, id: c.row.id });
      rows.push({
        ref,
        app: c.app.file.name,
        sheet: c.sheet.name,
        rowName: c.sheet.row?.one ?? "row",
        title: c.title,
        owner: name((personCol ? c.row.data[personCol.id] : null) ?? c.row.createdBy) || null,
        step: stepCol ? (c.sheet.steps?.find((s) => s.id === c.row.data[stepCol.id])?.name ?? null) : null,
        values,
        moves: (await movesFor(call, c.app, c.sheet, c.row)).map((s) => s.name),
      });
    }

    const sheets: NoteSheet[] = [];
    for (const app of apps)
      for (const sheet of [...app.file.sheets].sort((a, b) => byText(a.name, b.name))) {
        if (sheet.kind === "lines" || !(await canAtAll(call, app, sheet, "see"))) continue;
        const ref = `s${sheets.length + 1}`;
        known.sheets.set(ref, { app, sheet });
        sheets.push({
          ref,
          app: app.file.name,
          sheet: sheet.name,
          rowName: sheet.row?.one ?? "row",
          canAdd: await canAtAll(call, app, sheet, "add"),
          columns: sheet.columns.filter((c) => EDITABLE.has(c.type)).map((c) => ({ name: c.name, type: c.type, ...(c.options ? { choices: c.options.map((o) => o.name) } : {}) })),
        });
      }

    const prompt: StatusReaderInput = {
      person: name(input.person),
      today: call.ctx.today,
      people: people.map((p) => p.name).sort(byText),
      rows,
      sheets,
      conversation: input.conversation,
      documents: input.documents,
    };
    return { prompt, known };
  });
}

// The model's change as the kernel's, or what is wrong with it (sent back to the model once).
export function planned(c: NoteChange, known: Known): { op: NoteOp } | { problem: string } {
  if (c.kind === "add") {
    const s = c.sheet ? known.sheets.get(c.sheet) : undefined;
    if (!s) return { problem: `An add names sheet “${c.sheet ?? ""}”, which isn't one of the sheets given.` };
    const v = valuesOf(s.sheet, c.values, known);
    return "problem" in v ? v : { op: { kind: "add", app: s.app.id, sheet: s.sheet.id, values: v.values } };
  }
  const r = c.row ? known.rows.get(c.row) : undefined;
  if (!r) return { problem: `A ${c.kind} names row “${c.row ?? ""}”, which isn't one of the rows given.` };
  const at = { app: r.app.id, sheet: r.sheet.id, row: r.id };
  if (c.kind === "move") {
    const step = byName(r.sheet.steps, c.step);
    return step ? { op: { kind: "move", ...at, step: step.id } } : { problem: `Row ${c.row} has no step “${c.step ?? ""}”.` };
  }
  if (!c.values.length) return { problem: `A change to row ${c.row} gives no values.` };
  const v = valuesOf(r.sheet, c.values, known);
  return "problem" in v ? v : { op: { kind: "change", ...at, values: v.values } };
}

// Reads the note. Throws NoModel with no model, AiError when the model's answer can't be used.
export async function readNote(sql: postgres.Sql, input: NoteInput, who: Who, now: Date): Promise<NoteReading> {
  const { prompt, known } = await contextFor(sql, input, now);
  const out = await ask(statusReader, prompt, who, {
    building: false,
    check: (o) => o.changes.flatMap((c) => {
      const p = planned(c, known);
      return "problem" in p ? [p.problem] : [];
    }),
  });
  const notes = input.conversation.filter((m) => m.from === "person").map((m) => ({ name: "Update note", text: m.text }));
  await recordFlags(sql, input.company, { who: input.person, app: null, when: now }, [...notes, ...input.documents], out.flags);
  return { ops: out.changes.map((c) => (planned(c, known) as { op: NoteOp }).op), couldNot: out.couldNot, questions: out.questions };
}
