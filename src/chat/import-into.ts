// "Import a spreadsheet" into an app that exists (5i, and from the app's ⋯ menu, N2), from Bike 1's
// server/chat/import-into.ts: a CSV read into one of its sheets, as 5g reads one into a plan. Prompt 2b maps the
// columns; the kernel reads every row and names those that need a check; nothing is imported until "Import N rows",
// and then all or nothing, with the person's own access.
import type postgres from "postgres";
import type { Sheet } from "../appfile/file.ts";
import { AiError, ask, TRY_AGAIN } from "../ai/gateway.ts";
import { importMapping } from "../ai/prompts/import-mapping@1.ts";
import { canAtAll, type Call, type Ctx } from "../kernel/call.ts";
import { readChat, touchChat, type Part, type Who } from "../kernel/chats.ts";
import { KernelError } from "../kernel/company.ts";
import { applyCustomizeIn } from "../kernel/customize/apply.ts";
import { logEvent } from "../kernel/events.ts";
import { checkImport, foundChoices, type Mapping } from "../kernel/plans/import-check.ts";
import { byName, newId } from "../kernel/plans/names.ts";
import { appsFor } from "../kernel/reads.ts";
import type { LoadedApp } from "../kernel/setup.ts";
import { readCall, todayOf } from "../kernel/waiting.ts";
import { importIn } from "../kernel/write.ts";
import { flagCells, mappingColumns, peopleOf, readUpload, type ImportPeople } from "./import.ts";
import type { ImportDraft } from "./types.ts";
import { workFor, type ChatJob } from "./work.ts";

export type ImportIntoJob = ChatJob & { uploadId: string; capabilityId: string; sheetId?: string };

// The sheet a file goes into: the one named (from the app's ⋯ menu, N2), or else the first one the person can add rows
// to. Lines sheets are left out: their rows belong under a document.
async function targetSheet(call: Call, capabilityId: string, sheetId?: string): Promise<{ app: LoadedApp; name: string; sheet: Sheet }> {
  const app = (await appsFor(call)).find((a) => a.id === capabilityId || a.key === capabilityId);
  if (!app) throw new KernelError("That app doesn't exist, or you can't see it.");
  const name = app.file.name;
  const open: Sheet[] = [];
  for (const s of app.file.sheets) if (s.kind !== "lines" && (await canAtAll(call, app, s, "add"))) open.push(s);
  const sheet = sheetId ? open.find((s) => s.id === sheetId) : open[0];
  if (!sheet) throw new KernelError(sheetId ? `You can't add rows to that sheet of ${name}.` : `You can't add rows to ${name}.`);
  return { app, name, sheet };
}

// The person's reads in the caller's transaction, on the company's day.
const callIn = async (tx: postgres.TransactionSql, w: Who) => readCall(tx, w.company, w.person, await todayOf(tx, w.company, w.now ?? new Date()));

export async function runImportInto(sql: postgres.Sql, job: ImportIntoJob): Promise<void> {
  const k = workFor(sql, job);
  try {
    const { app, name, sheet } = await k.call((c) => targetSheet(c, job.capabilityId, job.sheetId));
    const { name: fileName, table } = await k.tx((tx) => readUpload(tx, k.w, job.uploadId));
    const [header = [], ...lines] = table;
    if (!lines.length) throw new AiError(`${fileName} has no rows to import.`);
    await k.tx((tx) => flagCells(tx, k.w, { chatId: job.chatId, app: app.id }, fileName, table));
    const people = await k.call(peopleOf);
    const mapped = await ask(
      importMapping,
      { target: { capability: name, sheet: sheet.name, columns: mappingColumns(sheet) }, file: { name: fileName, header, sample: lines.slice(0, 20) } },
      { ...k.ai, app: app.id },
      { check: (o) => checkImport(sheet, table, o.mapping, people).problems, building: false },
    );
    const draft = checkedDraft(sheet, table, mapped.mapping, people, job.uploadId, fileName);
    const parts: Part[] = [{ kind: "import_rows", capabilityId: app.id, ...(job.sheetId ? { sheetId: sheet.id } : {}), capability: name, rows: sheet.row ?? { one: "row", many: "rows" }, draft }];
    await k.say({ text: "", parts, status: "done" });
    await k.tx((tx) => touchChat(tx, k.w, job.chatId, { title: `Import into ${name}` }));
  } catch (e) {
    const plain = e instanceof AiError || e instanceof KernelError;
    if (!plain) console.error(e);
    await k.say({ text: plain ? e.message : TRY_AGAIN, parts: [], status: "failed" });
  }
}

// The file as the kernel checked it against the sheet, with the choice values it uses that the sheet doesn't have (S3).
function checkedDraft(sheet: Sheet, table: string[][], using: Mapping[], people: ImportPeople, uploadId: string, fileName: string): ImportDraft {
  const checked = checkImport(sheet, table, using, people);
  return {
    uploadId,
    fileName,
    sheet: sheet.name,
    rows: checked.rows.length,
    columns: table[0]?.length ?? 0,
    mapping: checked.mapping,
    unmapped: checked.unmapped,
    checks: checked.checks,
    using,
    found: foundChoices(sheet, table, using),
  };
}

async function importPart(tx: postgres.TransactionSql, w: Who, chatId: string, messageId: string) {
  const { messages } = await readChat(tx, w, chatId);
  const part = messages.find((m) => m.id === messageId)?.parts.find((p) => p.kind === "import_rows");
  if (!part || part.kind !== "import_rows") throw new KernelError("That import isn't in this chat.");
  return { messages, part };
}

const quoted = (values: string[]) => values.map((v) => `“${v}”`).join(", ");

// S3: an admin adds the choices a file uses to its column, from the import's reply: a Customize change (add_choices),
// checked by the kernel and saved as a new version of the app with its Audit log entry, applied by the click. The file is
// then checked again against the app as it is now, in a new reply, and its rows come in on Import.
export async function addFoundChoices(tx: postgres.TransactionSql, w: Who, chatId: string, messageId: string, column: string): Promise<{ text: string; parts: Part[] }> {
  const { part } = await importPart(tx, w, chatId, messageId);
  const found = part.draft.found?.find((f) => f.column === column);
  if (!found) throw new KernelError(`Nothing is waiting to be added to ${column}.`);
  const call = await callIn(tx, w);
  const { app, sheet } = await targetSheet(call, part.capabilityId, part.sheetId);
  const col = byName(sheet.columns, column);
  if (!col || col.type !== "choice") throw new KernelError(`${column} isn't a choice to add to.`);
  const names = [...new Set(found.values.map((v) => v.trim()).filter(Boolean))];
  const options = col.options ?? [];
  const fresh = names.filter((n) => !byName(options, n));
  if (!fresh.length) throw new KernelError(`${column} already has ${quoted(names)}.`);
  const taken = new Set(options.map((o) => o.id));
  const ctx: Ctx = { company: w.company, person: w.person, way: "screen", today: call.ctx.today, now: w.now };
  const done = await applyCustomizeIn(tx, ctx, app.id, [{ kind: "add_choices", sheet: sheet.id, column: col.id, choices: fresh.map((name) => ({ id: newId(name, taken), name })) }], {
    basedOn: app.version,
    words: [`${fresh.length === 1 ? "A choice" : "Choices"} added to ${col.name}: ${quoted(fresh)}`],
    chat: chatId,
  });
  const after = await callIn(tx, w);
  const { sheet: now } = await targetSheet(after, part.capabilityId, part.sheetId);
  const { table } = await readUpload(tx, w, part.draft.uploadId);
  const draft = checkedDraft(now, table, part.draft.using, await peopleOf(after), part.draft.uploadId, part.draft.fileName);
  return {
    text: `${column} has ${quoted(fresh)} now (${part.capability} is at version ${done.version}).`,
    parts: [{ ...part, draft }],
  };
}

// "Import N rows": the file read again with the mapping that was checked, imported in one go as one change set. The
// change set has no chat of its own, so an import.done event links the chat to it (the Audit log's entry).
export async function importChecked(tx: postgres.TransactionSql, w: Who, chatId: string, messageId: string): Promise<{ text: string; parts: Part[] }> {
  const { messages, part } = await importPart(tx, w, chatId, messageId);
  if (messages.some((m) => m.parts.some((p) => p.kind === "imported" && p.messageId === messageId))) throw new KernelError("Those rows have already been imported.");
  const call = await callIn(tx, w);
  const { app, sheet } = await targetSheet(call, part.capabilityId, part.sheetId);
  const { table } = await readUpload(tx, w, part.draft.uploadId);
  const rows = checkImport(sheet, table, part.draft.using, await peopleOf(call)).rows;
  const ctx: Ctx = { company: w.company, person: w.person, way: "import", today: call.ctx.today, now: w.now };
  await importIn(tx, ctx, app.id, sheet.id, rows);
  await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, app: app.id, event: "import.done", details: { file: part.draft.fileName, rows: rows.length }, chat: chatId });
  await touchChat(tx, w, chatId, { apps: [app.key] }); // chats name apps by key (chat-list.ts)
  const words = rows.length === 1 ? part.rows.one : part.rows.many;
  return {
    text: `**${rows.length} ${words}** ${rows.length === 1 ? "is" : "are"} in ${part.capability}.`,
    parts: [{ kind: "imported", messageId }, { kind: "link", label: `Open ${part.capability}`, href: `/a/${app.key}` }],
  };
}
