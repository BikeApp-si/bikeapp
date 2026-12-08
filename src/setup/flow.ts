// Setup's organization and team steps (2b–2e), from Bike 1's server/setup/flow.ts. A message is written now, in the
// caller's transaction; prompt 8 reads it after the response, so the page shows Bike working as it polls. Continue to
// your team and Finish setup are the only saves. Files come with the message (Freewheel keeps no uploads): read here,
// and never followed as instructions.
import type postgres from "postgres";
import { AiError, ask, TRY_AGAIN, type Who } from "../ai/gateway.ts";
import { asDocument } from "../ai/prompt.ts";
import { setupOrganization, setupTeam } from "../ai/prompts/setup-reader@1.ts";
import { readPdf } from "../files/read.ts";
import { readSpreadsheet, SheetError } from "../files/sheet-reader.ts";
import { KernelError } from "../kernel/company.ts";
import { checkOrganization, saveOrganization, type OrgReading } from "../kernel/setup/organization.ts";
import { lastReading, openSetup, readSetup, writeSetup, type SetupFile, type SetupMessage, type SetupState } from "../kernel/setup/state.ts";
import { draftFromFile, draftFromReading, finishTeam, leadsTable, type TeamDraft, type TeamPerson } from "../kernel/setup/team.ts";
import { toCsv } from "../lib/csv.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { checkTeamFile } from "./team-file.ts";

type Tx = postgres.TransactionSql;
export type Work = () => Promise<void>;
// Who is setting up which company; sql opens the transactions the work after the response runs in.
export type SetupCtx = { sql: postgres.Sql; company: string; by: string; now?: () => Date };
// A file sent with a message: its name and bytes.
export type SetupUpload = { name: string; body: Uint8Array };

const nowOf = (c: SetupCtx) => c.now?.() ?? new Date();
const whoOf = (c: SetupCtx): Who => ({ sql: c.sql, company: c.company, person: c.by, ...(c.now ? { now: c.now } : {}) });
const working = (now: Date): SetupMessage => ({ from: "bike", status: "working", since: now.toISOString() });
const said = (s: SetupState) => s.messages.flatMap((m) => (m.from === "admin" ? [m.text] : []));
const conversation = (s: SetupState): { from: "admin" | "bike"; text: string }[] =>
  s.messages.flatMap((m) => (m.from === "admin" || m.status === "done" ? [{ from: m.from, text: m.text }] : []));
const isPlain = (e: unknown) => e instanceof AiError || e instanceof KernelError || e instanceof SheetError;

// The work after the response: whatever it returns replaces the working reply.
async function finishReply(c: SetupCtx, fn: (state: SetupState) => Promise<SetupMessage>) {
  const { state } = await readSetup(c.sql, c.company, c.by);
  let reply: SetupMessage;
  try {
    reply = await fn(state);
  } catch (e) {
    if (!isPlain(e)) console.error(e);
    reply = { from: "bike", status: "failed", text: isPlain(e) ? (e as Error).message : TRY_AGAIN };
  }
  await c.sql.begin(async (tx) => {
    const now = (await readSetup(tx, c.company, c.by)).state;
    const at = now.messages.findLastIndex((m) => m.from === "bike" && m.status === "working");
    if (at >= 0) now.messages[at] = reply;
    await writeSetup(tx, c.company, c.by, now);
  });
}

// The company's name and its owner (the first person in People, who made it).
async function company(tx: Tx, c: SetupCtx) {
  const s = q(schemaFor(c.company));
  const [co] = await tx.unsafe<{ name: string | null }[]>(`select name from ${s}.company`);
  const [owner] = await tx.unsafe<{ name: string; email: string; title: string | null }[]>(`select name, email, title from ${s}.people order by seq limit 1`);
  return { name: co?.name ?? c.company, owner: owner! };
}

// ── Organization (2b → 2c) ──

export async function sendOrganization(tx: Tx, c: SetupCtx, text: string, uploads: SetupUpload[]): Promise<Work> {
  const state = await openSetup(tx, c.company, c.by, "organization", nowOf(c));
  if (!text.trim() && !uploads.length) throw new KernelError("Type a message first.");
  const files = uploads.slice(0, 3);
  if (files.some((f) => !/\.pdf$/i.test(f.name))) throw new KernelError("On this step Bike reads PDFs.");
  const documents: string[] = [];
  const shown: SetupFile[] = [];
  for (const f of files) {
    const { pages, text: body } = await readPdf(f.body);
    documents.push(asDocument(f.name, body, pages));
    shown.push({ name: f.name, detail: `PDF · ${pages} ${pages === 1 ? "page" : "pages"}` });
  }
  const before = structuredClone(state);
  state.messages.push({ from: "admin", text: text.trim(), files: shown }, working(nowOf(c)));
  await writeSetup(tx, c.company, c.by, state);
  const { name } = await company(tx, c);

  return () =>
    finishReply(c, async () => {
      const current = lastReading(before)?.organization ?? null;
      const everything = [...said(before), text, ...documents].join("\n");
      const reading = await ask(
        setupOrganization,
        { company: name, conversation: conversation(before), current, documents, message: text.trim() },
        whoOf(c),
        { check: (o) => checkOrganization(o, everything), building: false },
      );
      const organization: OrgReading = { ...reading, missing: [...reading.missing, ...reading.flags] };
      return { from: "bike", status: "done", text: "Here’s what I collected. Reply to correct anything.", organization };
    });
}

export async function continueToTeam(tx: Tx, c: SetupCtx) {
  const state = await openSetup(tx, c.company, c.by, "organization", nowOf(c));
  const reading = lastReading(state)?.organization;
  if (!reading) throw new KernelError("Tell us about your organization first.");
  await saveOrganization(tx, c.company, c.by, reading, nowOf(c));
  await writeSetup(tx, c.company, c.by, { step: "team", messages: [] });
}

export async function skipOrganization(tx: Tx, c: SetupCtx) {
  await openSetup(tx, c.company, c.by, "organization", nowOf(c));
  await writeSetup(tx, c.company, c.by, { step: "team", messages: [] });
}

// ── Team (2d → 2e) ──

// The people the reading starts from: the current team, or the admin alone.
async function knownPeople(tx: Tx, c: SetupCtx, state: SetupState): Promise<TeamPerson[]> {
  const draft = lastReading(state)?.team;
  if (draft) return draft.people;
  const { owner } = await company(tx, c);
  return [{ key: owner.email, name: owner.name, email: owner.email, title: owner.title, team: null, manager: null, role: "Founder" }];
}

const forPrompt = (list: TeamPerson[]) => {
  const byKey = new Map(list.map((p) => [p.key, p]));
  return list.map((p) => ({ name: p.name, email: p.email, title: p.title, manager: p.manager ? (byKey.get(p.manager)?.email ?? byKey.get(p.manager)?.name ?? null) : (p.managerOutside ?? null), team: p.team }));
};

// More people than this can't be read with a message by the small model; a file alone is read by the kernel.
export const TEAM_READ_LIMIT = 150;

// "I found 14 people in team.xlsx. These are the leads; the other 9 report to them."
export function teamText(d: TeamDraft): string {
  const where = d.file ?? "your message";
  const n = d.people.length;
  const { others } = leadsTable(d);
  const found = `I found ${n} ${n === 1 ? "person" : "people"} in ${where}.`;
  return others ? `${found} These are the leads; the other ${others} report to them.` : `${found} These are the leads.`;
}

// A team file as rows, its sheet's problems in the kernel's words.
export const readTeamTable = (f: SetupUpload) => readSpreadsheet(f.name, f.body).catch((e) => Promise.reject(e instanceof SheetError ? new KernelError(e.message) : e));

export async function sendTeam(tx: Tx, c: SetupCtx, text: string, uploads: SetupUpload[]): Promise<Work> {
  const state = await openSetup(tx, c.company, c.by, "team", nowOf(c));
  if (!text.trim() && !uploads.length) throw new KernelError("Type a message first.");
  if (uploads.length > 1) throw new KernelError("Attach one team file.");
  const [file] = uploads;
  const table = file ? await readTeamTable(file) : null;
  const shown: SetupFile[] = file && table ? [{ name: file.name, detail: `${table.length - 1} rows` }] : [];
  const before = structuredClone(state);
  state.messages.push({ from: "admin", text: text.trim(), files: shown }, working(nowOf(c)));
  await writeSetup(tx, c.company, c.by, state);
  const startFrom = await knownPeople(tx, c, before);
  const { name } = await company(tx, c);
  const who = whoOf(c);

  return () =>
    finishReply(c, async () => {
      let fromFile: TeamDraft | null = null;
      if (file && table) {
        fromFile = await readTeamFile(file.name, table, who);
        if (!text.trim()) return { from: "bike", status: "done", text: teamText(fromFile), team: fromFile };
      }
      const start = fromFile?.people ?? startFrom;
      if (start.length > TEAM_READ_LIMIT)
        throw new KernelError(`Bike reads corrections for up to ${TEAM_READ_LIMIT} people. Fix the file and send it again on its own.`);
      const everything = [...said(before), text, table ? toCsv(table) : "", ...start.map((p) => p.email ?? "")].join("\n");
      const reading = await ask(setupTeam, { company: name, conversation: conversation(before), known: forPrompt(start), message: text.trim() }, who, { building: false });
      const draft = draftFromReading(reading, everything, start, fromFile?.file ?? lastReading(before)?.team?.file ?? null);
      return { from: "bike", status: "done", text: teamText(draft), team: draft };
    });
}

// A team file by the CSV rules, as a draft for 2e.
async function readTeamFile(name: string, table: string[][], who: Who): Promise<TeamDraft> {
  const check = await checkTeamFile(name, table, who);
  if (!check.rows.length) throw new KernelError(check.problems[0] ?? "I found nobody in that file.");
  return draftFromFile(check, name);
}

export async function finishSetup(tx: Tx, c: SetupCtx) {
  const state = await openSetup(tx, c.company, c.by, "team", nowOf(c));
  const draft = lastReading(state)?.team;
  if (!draft) throw new KernelError("Tell us about your team first.");
  const r = await finishTeam(tx, c.company, c.by, draft, nowOf(c));
  await writeSetup(tx, c.company, c.by, { step: "done", messages: [], done: { leftOut: r.leftOut, noManager: r.noManager } }, { finish: true, at: nowOf(c) });
}

// "Skip this step, I'll add people later": setup ends with the admin alone in People.
export async function skipTeam(tx: Tx, c: SetupCtx) {
  await openSetup(tx, c.company, c.by, "team", nowOf(c));
  await writeSetup(tx, c.company, c.by, { step: "done", messages: [], done: { leftOut: [], noManager: [] } }, { finish: true, at: nowOf(c) });
}
