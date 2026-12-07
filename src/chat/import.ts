// A CSV attached while a plan waits (5g), from Bike 1's server/chat/import.ts: prompt 2b maps its columns from the
// header and 20 sample rows, the kernel reads every row and names those that need a check, and the reply shows it all.
// The rows are imported only on Create, with the app, all or nothing. The file's cells are data, never instructions.
import type postgres from "postgres";
import { AiError, ask, TRY_AGAIN } from "../ai/gateway.ts";
import { importMapping } from "../ai/prompts/import-mapping@1.ts";
import type { Call } from "../kernel/call.ts";
import { updateWaitingPlan, waitingPlan, type Part, type Who } from "../kernel/chats.ts";
import { KernelError } from "../kernel/company.ts";
import type { PlanContext } from "../kernel/plans/context.ts";
import { planContext } from "../kernel/plans/context.ts";
import { checkImport, peopleKeys, type Mapping } from "../kernel/plans/import-check.ts";
import { checkPlan, type CheckedPlan } from "../kernel/plans/plan.ts";
import { companyFormats } from "../kernel/settings.ts";
import type { Sheet } from "../appfile/file.ts";
import { parseCsv } from "../lib/csv-read.ts";
import { openFile } from "./files.ts";
import { recordFlags } from "./flags.ts";
import type { ImportDraft, PlanDraft } from "./types.ts";
import { workFor, type ChatJob } from "./work.ts";

export type ImportJob = ChatJob & { uploadId: string };

// The plan's files as they would be created now (the import goes into its first sheet).
export function planNow(draft: PlanDraft, pc: PlanContext): CheckedPlan {
  const { design, rules, newId } = draft;
  return checkPlan({ capability: design.capability!, rules, alsoChanges: design.also_changes }, { newId, files: pc.files, people: pc.peopleByEmail, companyRules: pc.companyRules });
}

// The file's rows as the kernel reads them, with the mapping prompt 2b gave.
export async function readUpload(tx: postgres.TransactionSql | postgres.Sql, w: Who, uploadId: string): Promise<{ name: string; table: string[][] }> {
  const file = await openFile(tx, w, uploadId);
  if (!/\.csv$/i.test(file.name)) throw new AiError("Bike reads CSV files for an import. Save the spreadsheet as CSV and attach it again.");
  return { name: file.name, table: parseCsv(new TextDecoder().decode(file.body)) };
}

// People by name, unique first name and email, and how the company writes money and dates (5g's examples).
export const peopleOf = async (call: Call) => ({
  ...peopleKeys([...call.setup.people].map(([id, p]) => ({ id, name: p.name, email: p.email }))),
  formats: await companyFormats(call.tx, call.ctx.company),
});
export type ImportPeople = Awaited<ReturnType<typeof peopleOf>>;

// What prompt 2b is told about the sheet: every column a file can fill, with its steps or choices.
export const mappingColumns = (sheet: Sheet) =>
  sheet.columns
    .filter((c) => c.type !== "computed")
    .map((c) => ({ name: c.name, type: c.type, ...(c.type === "step" ? { choices: sheet.steps?.map((s) => s.name) } : c.options ? { choices: c.options.map((o) => o.name) } : {}) }));

// Cells that try to direct Bike are recorded, never followed (the kernel's check: the mapping has no flags).
export const flagCells = (tx: postgres.TransactionSql | postgres.Sql, w: Who, at: { chatId: string; app?: string | null }, name: string, table: string[][]) =>
  recordFlags(tx, w, at, [{ name, text: table.map((r) => r.join(" ")).join("\n") }], []);

export async function runImport(sql: postgres.Sql, job: ImportJob): Promise<void> {
  const k = workFor(sql, job);
  try {
    const plan = await k.tx((tx) => waitingPlan(tx, k.w, job.chatId));
    if (!plan) throw new AiError("Describe what you want to manage first; then attach the file to import into it.");
    const draft = plan.draft as PlanDraft;
    const pc = await k.call(planContext);
    const sheet = planNow(draft, pc).file.sheets[0]!;
    const { name, table } = await k.tx((tx) => readUpload(tx, k.w, job.uploadId));
    const [header = [], ...lines] = table;
    if (!lines.length) throw new AiError(`${name} has no rows to import.`);
    await k.tx((tx) => flagCells(tx, k.w, { chatId: job.chatId }, name, table));
    const people = await k.call(peopleOf);
    const mapped = await ask(
      importMapping,
      { target: { capability: draft.design.capability!.name, sheet: sheet.name, columns: mappingColumns(sheet) }, file: { name, header, sample: lines.slice(0, 20) } },
      k.ai,
      { check: (o) => checkImport(sheet, table, o.mapping, people).problems },
    );
    const using: Mapping[] = mapped.mapping;
    const checked = checkImport(sheet, table, using, people);
    const imported: ImportDraft = {
      uploadId: job.uploadId,
      fileName: name,
      sheet: sheet.name,
      rows: checked.rows.length,
      columns: header.length,
      mapping: checked.mapping,
      unmapped: checked.unmapped,
      checks: checked.checks,
      using,
    };
    // Bike 1's attachImport: the waiting plan keeps the file, not as a new version.
    await k.tx((tx) => updateWaitingPlan(tx, k.w, plan.id, { ...draft, import: imported } satisfies PlanDraft));
    const parts: Part[] = [{ kind: "import", planId: plan.id }];
    await k.say({ text: "", parts, status: "done" });
  } catch (e) {
    const plain = e instanceof AiError || e instanceof KernelError;
    if (!plain) console.error(e);
    await k.say({ text: plain ? e.message : TRY_AGAIN, parts: [], status: "failed" });
  }
}
