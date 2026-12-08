// Proposals (8h), from Bike 1's server/kernel/proposals.ts: what an AI step suggested for a row, waiting on a person.
// The kernel reads the row for the step, checks the answer is a value the column takes, and keeps it apart from the
// row; only Confirm or Change writes it, through the one door (write.ts) as the person who settles it. A row with a
// suggestion waiting doesn't move on until then (write.ts's move). The AI call itself lives outside the kernel: it
// reads aiStepWork, asks the model, and passes the answer to saveProposal (or endStep).
import type postgres from "postgres";
import type { Column, Sheet } from "../appfile/file.ts";
import { displayValue, type Formats } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { may, SYSTEM_ID, titleOf, tryLoad, type Call, type Data } from "./call.ts";
import { KernelError } from "./company.ts";
import { logEvent } from "./events.ts";
import { companyFormats } from "./settings.ts";
import type { LoadedApp } from "./setup.ts";
import { readCall } from "./waiting.ts";
import { writeIn, type Ctx } from "./write.ts";

export const SURE = 0.8;

type Tx = postgres.TransactionSql;
type Step = { id: string; app: string; sheet: string | null; rule: string; row_id: string; question: string; column_id: string | null; person: string | null; status: string };
type Proposal = { id: string; app: string; sheet: string; row_id: string; column_id: string; value: unknown; reason: string; confidence: number; person: string | null; status: string };

export type StepWork = {
  step: { id: string; app: string; sheet: string; rule: string; rowId: string; question: string };
  skip: false;
  app: string; // the app's name
  sheet: Sheet;
  column: Column;
  rowName: string; // what a row of the sheet is called ("expense")
  title: string; // the row's title as a person reads it
  values: Record<string, string>; // the row's other columns in plain words, by column name
  receipt: string | null; // the upload a file column holds, if any
  personId: string | null; // who confirms; null: whoever may edit the row
  formats: Formats;
};

const names = (call: Call, sheet: Sheet) => ({
  person: (id: string) => call.setup.people.get(id)?.name ?? "",
  step: (id: string) => sheet.steps?.find((s) => s.id === id)?.name ?? "",
});

// What one AI step reads: its row's own columns in plain words, the question and the column it answers, who confirms,
// and the row's receipt, if it holds one. Null when the step isn't queued any more (already run); skip when its row,
// app, sheet or column is gone (then endStep(…, "skipped")).
export async function aiStepWork(tx: Tx, company: string, aiStepId: string, today: string): Promise<StepWork | { step: { id: string }; skip: true } | null> {
  const s = q(schemaFor(company));
  const [step] = await tx.unsafe<Step[]>(`select id, app, sheet, rule, row_id, question, column_id, person, status from ${s}.ai_steps where id = $1`, [aiStepId]);
  if (!step || step.status !== "queued") return null;
  const call = await readCall(tx, company, step.person ?? SYSTEM_ID, today);
  const app = call.setup.apps.find((a) => a.id === step.app);
  const sheet = app?.file.sheets.find((x) => x.id === step.sheet);
  const column = sheet?.columns.find((c) => c.id === step.column_id);
  const row = app && sheet ? await tryLoad(call, app, sheet, step.row_id) : null;
  if (!app || !sheet || !column || !row) return { step: { id: step.id }, skip: true };
  const formats = await companyFormats(tx, company);
  const values: Record<string, string> = {};
  for (const c of sheet.columns) {
    if (c.type === "file" || c.type === "link" || c.id === column.id) continue;
    const text = displayValue(c, row.data[c.id], names(call, sheet), formats);
    if (text) values[c.name] = text;
  }
  const receipt = sheet.columns.filter((c) => c.type === "file").map((c) => row.data[c.id]).find((v): v is string => typeof v === "string") ?? null;
  return {
    step: { id: step.id, app: app.id, sheet: sheet.id, rule: step.rule, rowId: step.row_id, question: step.question },
    skip: false,
    app: app.file.name,
    sheet,
    column,
    rowName: sheet.row?.one ?? "row",
    title: await titleOf(call, app, sheet, row.data),
    values,
    receipt,
    personId: step.person,
    formats,
  };
}

const choiceOf = (column: Column, name: string) => column.options?.find((o) => o.name.toLowerCase() === name.trim().toLowerCase());

// The answer is a value the column takes: one of a choice column's choices, or plain text. The AI path sends these
// problems back to the model once.
export function checkAnswer(value: string, column: Column): string[] {
  if (column.type === "choice" && !choiceOf(column, value)) return [`“${value}” isn't one of ${column.name}'s choices: ${column.options?.map((o) => o.name).join(", ")}.`];
  if (!["choice", "text", "long_text"].includes(column.type)) return [`${column.name} can't take a suggested value.`];
  return [];
}

const stored = (column: Column, value: string) => (column.type === "choice" ? choiceOf(column, value)!.id : value.trim());

export type Answer = { value: string; reason: string; confidence: number };

// The step's answer, kept as a proposal (never written into the row), with its Audit entry. The answer must pass
// checkAnswer; it is checked again here.
export async function saveProposal(tx: Tx, company: string, work: StepWork, answer: Answer, at = new Date()): Promise<string> {
  const problems = checkAnswer(answer.value, work.column);
  if (problems.length) throw new KernelError(problems[0]!, problems);
  const s = q(schemaFor(company));
  const [p] = await tx.unsafe<{ id: string }[]>(
    `insert into ${s}.proposals (app, sheet, row_id, column_id, ai_step, value, reason, confidence, person, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
    [work.step.app, work.sheet.id, work.step.rowId, work.column.id, work.step.id, tx.json(stored(work.column, answer.value)), answer.reason, answer.confidence, work.personId, at.toISOString()],
  );
  await tx.unsafe(`update ${s}.ai_steps set status = 'done', done_at = $2 where id = $1`, [work.step.id, at.toISOString()]);
  await logEvent(tx, company, {
    at,
    who: null,
    app: work.step.app,
    event: "proposal.created",
    details: { sheet: work.sheet.name, row: work.title, column: work.column.name, value: answer.value, confidence: answer.confidence },
  });
  return p!.id;
}

// A step that ends without a suggestion: failed (the answer was refused twice) or skipped (no model, or its row is gone).
export async function endStep(tx: Tx | postgres.Sql, company: string, aiStepId: string, status: "failed" | "skipped", at = new Date()): Promise<void> {
  await tx.unsafe(`update ${q(schemaFor(company))}.ai_steps set status = $2, done_at = $3 where id = $1`, [aiStepId, status, at.toISOString()]);
}

// ── For the person who confirms ──

export type ProposalView = {
  id: string;
  rowId: string;
  sheetId: string;
  column: string;
  value: string;
  reason: string;
  confidence: number;
  sure: boolean;
  choices: { id: string; name: string }[]; // for Change, when the column is a choice
  title: string;
  person: { id: string; name: string; column: string } | null; // the row's first person column (8h's Who)
  amount: { text: string; column: string } | null; // its first money column (8h's Amount)
  receipt: boolean;
};

type Found = { app: LoadedApp; sheet: Sheet; column: Column; row: { data: Data; parent: string | null } };

async function find(call: Call, p: Proposal): Promise<Found | null> {
  const app = call.setup.apps.find((a) => a.id === p.app);
  const sheet = app?.file.sheets.find((x) => x.id === p.sheet);
  const column = sheet?.columns.find((c) => c.id === p.column_id);
  const row = app && sheet ? await tryLoad(call, app, sheet, p.row_id) : null;
  return app && sheet && column && row ? { app, sheet, column, row } : null;
}

// The person it names settles it; with none named, whoever may edit the row.
async function mayDecide(call: Call, p: Proposal, f: Found | null): Promise<boolean> {
  if (p.person) return p.person === call.ctx.person;
  return !!f && (await may(call, f.app, f.sheet, "edit", f.row));
}

const waitingIn = (call: Call, app: string) =>
  call.tx.unsafe<Proposal[]>(`select id, app, sheet, row_id, column_id, value, reason, confidence, person, status from ${q(call.setup.schema)}.proposals where app = $1 and status = 'waiting' order by created_at, seq`, [app]);

async function viewsIn(call: Call, appId: string): Promise<ProposalView[]> {
  const formats = await companyFormats(call.tx, call.ctx.company);
  const out: ProposalView[] = [];
  for (const p of await waitingIn(call, appId)) {
    const f = await find(call, p);
    if (!f || !(await mayDecide(call, p, f))) continue;
    const { sheet, column, row } = f;
    const person = (id: string) => call.setup.people.get(id)?.name ?? "";
    const personCol = sheet.columns.find((c) => c.type === "person" && c.id !== sheet.titleColumn && typeof row.data[c.id] === "string");
    const moneyCol = sheet.columns.find((c) => c.type === "money" && typeof row.data[c.id] === "number");
    out.push({
      id: p.id,
      rowId: p.row_id,
      sheetId: sheet.id,
      column: column.name,
      value: displayValue(column, p.value, {}, formats),
      reason: p.reason,
      confidence: p.confidence,
      sure: p.confidence >= SURE,
      choices: column.options?.map((o) => ({ id: o.id, name: o.name })) ?? [],
      title: await titleOf(call, f.app, sheet, row.data),
      person: personCol ? { id: row.data[personCol.id] as string, name: person(row.data[personCol.id] as string), column: personCol.name } : null,
      amount: moneyCol ? { text: displayValue(moneyCol, row.data[moneyCol.id], {}, formats), column: moneyCol.name } : null,
      receipt: sheet.columns.some((c) => c.type === "file" && typeof row.data[c.id] === "string"),
    });
  }
  return out;
}

// The suggestions waiting on this person in an app (its id or key), by row.
export async function proposalsFor(sql: postgres.Sql, ctx: Ctx, appRef: string): Promise<ProposalView[]> {
  return sql.begin(async (tx) => {
    const call = await readCall(tx, ctx.company, ctx.person, ctx.today);
    const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef);
    return app ? viewsIn(call, app.id) : [];
  });
}

async function decide(tx: Tx, ctx: Ctx, id: string, value: unknown | undefined, event: "proposal.confirmed" | "proposal.changed") {
  const s = q(schemaFor(ctx.company));
  const [p] = await tx.unsafe<Proposal[]>(`select id, app, sheet, row_id, column_id, value, reason, confidence, person, status from ${s}.proposals where id = $1 for update`, [id]);
  if (!p) throw new KernelError("That suggestion doesn't exist.");
  if (p.status !== "waiting") throw new KernelError("That suggestion has already been confirmed or changed.");
  const call = await readCall(tx, ctx.company, ctx.person, ctx.today);
  const f = await find(call, p);
  if (!(await mayDecide(call, p, f))) throw new KernelError("That suggestion waits on someone else.");
  if (!f) throw new KernelError("That suggestion doesn't exist.");
  const at = ctx.now ?? new Date();
  const final = value === undefined ? p.value : value;
  // Settled first, so the row's own edit isn't held by its waiting suggestion.
  await tx.unsafe(`update ${s}.proposals set status = $2, decided_by = $3, decided_at = $4 where id = $1`, [id, event === "proposal.confirmed" ? "confirmed" : "changed", ctx.person, at.toISOString()]);
  await writeIn(tx, ctx, [{ kind: "change", app: f.app.id, sheet: f.sheet.id, row: p.row_id, values: { [p.column_id]: final } }]);
  const formats = await companyFormats(tx, ctx.company);
  const after = await tryLoad(call, f.app, f.sheet, p.row_id);
  await logEvent(tx, ctx.company, {
    at,
    who: ctx.person,
    agent: ctx.agent ?? null,
    app: p.app,
    event,
    details: {
      sheet: f.sheet.name,
      row: await titleOf(call, f.app, f.sheet, after?.data ?? f.row.data),
      column: f.column.name,
      suggested: displayValue(f.column, p.value, {}, formats),
      value: displayValue(f.column, final, {}, formats),
    },
  });
}

// Confirm: the suggested value goes into the row, as the person's own edit.
export async function confirmProposal(sql: postgres.Sql, ctx: Ctx, id: string): Promise<void> {
  await sql.begin((tx) => decide(tx, ctx, id, undefined, "proposal.confirmed"));
}

// Change: the person's own value instead (for a choice column, a choice's id).
export async function changeProposal(sql: postgres.Sql, ctx: Ctx, id: string, value: unknown): Promise<void> {
  await sql.begin((tx) => decide(tx, ctx, id, value, "proposal.changed"));
}

// "Confirm the N sure ones" (8h): every suggestion waiting on this person in the app at 0.8 or more, in one change.
export async function confirmSure(sql: postgres.Sql, ctx: Ctx, appRef: string): Promise<number> {
  return sql.begin(async (tx) => {
    const call = await readCall(tx, ctx.company, ctx.person, ctx.today);
    const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef);
    const sure = app ? (await viewsIn(call, app.id)).filter((p) => p.sure) : [];
    for (const p of sure) await decide(tx, ctx, p.id, undefined, "proposal.confirmed");
    return sure.length;
  });
}

// Rows with a suggestion still waiting (they don't move on until it is settled).
export async function rowsWithProposals(db: Tx | postgres.Sql, company: string, rowIds: string[]): Promise<Set<string>> {
  if (!rowIds.length) return new Set();
  const found = await db.unsafe<{ row_id: string }[]>(`select distinct row_id from ${q(schemaFor(company))}.proposals where row_id = any($1::uuid[]) and status = 'waiting'`, [rowIds]);
  return new Set(found.map((f) => f.row_id));
}
