// Build all (4c–4d), from Bike 1's server/chat/build.ts: People from the export, then each app in the plan's order. For
// each: prompt 2 designs it from its own policy pages, prompt 4 writes its rules, the kernel checks the whole plan,
// prompt 2b maps its tables and the kernel reads every row; then one change set creates it with its rows. Rows an app
// can't take (required columns empty) are the one question (4c): the build stops on it, keeping the design, and goes
// on once the admin answers. Each app is live as soon as its change set is. Nothing starts until an admin clicks
// Build all.
import type postgres from "postgres";
import { AiError, ask, TRY_AGAIN, type Who as AiWho } from "../ai/gateway.ts";
import { capabilityDesigner, type DesignOutput } from "../ai/prompts/capability-designer@11.ts";
import { coherenceCheck } from "../ai/prompts/coherence-check@2.ts";
import { importMapping } from "../ai/prompts/import-mapping@1.ts";
import { importQuestion, type QuestionOutput } from "../ai/prompts/import-question@2.ts";
import { ontologyWriter } from "../ai/prompts/ontology-writer@2.ts";
import type { Sheet } from "../appfile/file.ts";
import { enqueue } from "../jobs/queue.ts";
import { addMessage, getPlan, markCreated, readChat, touchChat, updateMessage, updateWaitingPlan, waitingPlan, type Part, type Who } from "../kernel/chats.ts";
import { checkCoherence, coherenceHash, coherenceInputOf, readCoherence, saveCoherence } from "../kernel/coherence.ts";
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { saveHolidays } from "../kernel/holidays.ts";
import { ontologyInput } from "../kernel/ontology.ts";
import { writeOntology, writtenOf } from "../kernel/ontology-write.ts";
import { importPeople } from "../kernel/people.ts";
import { applyPlan } from "../kernel/plans/apply.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import type { ReadTable, ReadText } from "../kernel/plans/build.ts";
import { applyAnswer, bestSheet, buildingParts, checkQuestion, collapsedLead, doneParts, editorsOf, importTargets, pagesOf, stepsLabel, type Built } from "../kernel/plans/build-run.ts";
import { waitOnGaps } from "../kernel/plans/build-waits.ts";
import { planContext, type PlanContext } from "../kernel/plans/context.ts";
import type { DraftRule } from "../kernel/plans/draft.ts";
import { checkImport, foundChoices, type ImportCheck, type Mapping } from "../kernel/plans/import-check.ts";
import { capabilityId } from "../kernel/plans/names.ts";
import { checkPlan, type PlanInput } from "../kernel/plans/plan.ts";
import { checkTeamFile } from "../setup/team-file.ts";
import { linkBuilt } from "./build-links.ts";
import { readFiles, type BuildDraft } from "./build-read.ts";
import { designProblems, writeRules } from "./design.ts";
import { peopleOf } from "./import.ts";
import { workFor, type ChatJob, type Work } from "./work.ts";

// "build": Build all clicked, or the one question answered; the build goes on from where it stopped.
export type BuildJob = ChatJob & { planId: string };

// An app designed and checked, waiting on the question about its rows.
type Pending = {
  name: string;
  newId: string;
  design: DesignOutput;
  rules: DraftRule[];
  imports: { file: string; sheetId: string; using: Mapping[] }[];
  question: QuestionOutput | null; // asked once the rows are read
  answer: number | null;
  added?: { item: string; why: string }[]; // choices the kernel added from the files (M25), for 4d's list
};

export type BuildState = {
  people: { rows: number; of: number } | null;
  built: Built[];
  pending: Pending | null;
  outcomes: { item: string; why: string }[];
  lastChangeSet: string | null;
};

type Draft = BuildDraft & { build?: BuildState };
type Tx = postgres.TransactionSql;

const INTRO_PARTS = (d: Draft, s: BuildState, totals: Map<string, number>, waitingOn?: string) => buildingParts(d.plan, { ...s, waitingOn }, totals);

async function buildPlanOf(tx: Tx, w: Who, chatId: string) {
  const plan = await waitingPlan(tx, w, chatId);
  const draft = plan?.draft as Draft | undefined;
  if (!plan || draft?.kind !== "build") throw new KernelError("There is no plan to build in this chat.");
  return { plan, draft };
}

const queueBuild = (tx: Tx, w: Who, chatId: string, replyId: string, planId: string) =>
  enqueue(tx, w.company, w.person, "build", { company: w.company, person: w.person, chatId, replyId, planId, ...(w.now ? { now: w.now.toISOString() } : {}) } satisfies BuildJob, {
    message: replyId,
    ...(w.now ? { at: w.now } : {}),
  });

// Build all (4b): the click is the admin's message; the plan's reply shrinks to its first line.
// A build that stopped before it finished (its worker stopped, or it failed) goes on from where it was: People and each
// app are kept as they were made, one change set each, so Build the rest starts at the first app not yet made.
export async function startBuild(tx: Tx, w: Who, chatId: string, label: string) {
  const { plan, draft } = await buildPlanOf(tx, w, chatId);
  if (draft.build) {
    const [active] = await tx.unsafe(`select 1 from ${q(schemaFor(w.company))}.jobs where kind = 'build' and payload->>'planId' = $1 and status in ('queued', 'running')`, [plan.id]);
    if (active || (draft.build.pending?.question && draft.build.pending.answer === null)) throw new KernelError("This plan is already being built.");
  }
  const state: BuildState = draft.build ?? { people: null, built: [], pending: null, outcomes: [], lastChangeSet: null };
  await updateWaitingPlan(tx, w, plan.id, { ...draft, build: state });
  await shrink(tx, w, chatId, plan.messageId, collapsedLead(draft.plan.lead));
  await addMessage(tx, w, chatId, { from: "person", text: label });
  const replyId = await addMessage(tx, w, chatId, { from: "bike", text: "", parts: INTRO_PARTS(draft, state, new Map()), status: "working" });
  await queueBuild(tx, w, chatId, replyId, plan.id);
}

// The answer to 4c's question: the admin's message, and the build goes on from the app it stopped at.
export async function answerBuild(tx: Tx, w: Who, chatId: string, choice: number) {
  const { plan, draft } = await buildPlanOf(tx, w, chatId);
  const pending = draft.build?.pending;
  if (!pending?.question || pending.answer !== null) throw new KernelError("There is no question waiting.");
  const option = pending.question.options[choice];
  if (!option) throw new KernelError("Choose one of the two answers.");
  const state: BuildState = { ...draft.build!, pending: { ...pending, answer: choice } };
  await updateWaitingPlan(tx, w, plan.id, { ...draft, build: state });
  const { messages } = await readChat(tx, w, chatId);
  await shrink(tx, w, chatId, messages.at(-1)?.id ?? null, `Building. … One question on ${pending.name} …`);
  await addMessage(tx, w, chatId, { from: "person", text: option.label });
  const replyId = await addMessage(tx, w, chatId, { from: "bike", text: "", parts: INTRO_PARTS(draft, state, new Map()), status: "working" });
  await queueBuild(tx, w, chatId, replyId, plan.id);
}

async function shrink(tx: Tx, w: Who, chatId: string, messageId: string | null, text: string) {
  if (!messageId) return;
  const m = (await readChat(tx, w, chatId)).messages.find((x) => x.id === messageId);
  if (m?.from === "bike") await updateMessage(tx, w, messageId, { parts: [...m.parts.filter((p) => p.kind !== "collapsed"), { kind: "collapsed", text }] });
}

export async function runBuild(sql: postgres.Sql, job: BuildJob): Promise<void> {
  const k = workFor(sql, job);
  const stored = await k.tx((tx) => getPlan(tx, k.w, job.planId));
  let draft = stored.draft as Draft;
  let state = draft.build!;
  const totals = new Map<string, number>();
  const show = (parts: Part[], status: "working" | "done" | "failed" = "working", text = "") => k.say({ text, parts, status });
  const save = async (s: BuildState) => {
    state = s;
    draft = { ...draft, build: s };
    await k.tx((tx) => updateWaitingPlan(tx, k.w, job.planId, draft));
  };

  try {
    const { texts, tables } = await readFiles(k, draft.files);
    for (const t of tables) totals.set(t.file, Math.max(0, t.table.length - 1));
    await show(INTRO_PARTS(draft, state, totals));

    if (!state.people) await save({ ...state, people: await buildPeople(k, draft, tables) });
    await show(INTRO_PARTS(draft, state, totals));

    for (const cap of draft.plan.capabilities) {
      if (state.built.some((b) => b.name === cap.name)) continue;
      const pc = await k.call(planContext);
      const ready = state.pending?.name === cap.name ? state.pending : await design(k, cap, pc, texts, tables, draft);
      const out = await importsFor(k, ready, pc, tables, totals);

      // Rows the app can't take: the one question, unless it has been answered.
      if (out.gaps.length && ready.answer === null) {
        const question = await askQuestion(k.ai, cap.name, out, pc, pagesOf(texts, cap.pages), tables);
        await save({ ...state, pending: { ...ready, question } });
        await show(
          [...INTRO_PARTS(draft, state, totals, cap.name), { kind: "text", text: question.text }, { kind: "buttons", buttons: question.options.map((o, i) => ({ action: `answer:${i}`, label: o.label, primary: i === 0 })) }],
          "done",
        );
        return;
      }
      const everyone = pc.people.map((p) => ({ id: pc.peopleByEmail.get(p.email.toLowerCase())!, name: p.name, email: p.email }));
      const answered = out.gaps.length && ready.question ? applyAnswer(ready.question, ready.answer!, { sheet: out.sheet, gaps: out.gaps, people: everyone, capability: cap.name }) : null;
      const checked = checkPlan(
        { capability: ready.design.capability!, rules: ready.rules, alsoChanges: ready.design.also_changes.filter((a) => a.kind === "add") },
        { newId: ready.newId, files: pc.files, people: pc.peopleByEmail, companyRules: pc.companyRules },
      );
      if (checked.problems.length) throw new KernelError(`${cap.name} can’t be created as planned: ${checked.problems[0]}`, checked.problems);
      // The answer's rows go with the table they came from; rows left waiting come in with their empty columns.
      const gapsFile = answered?.gaps ? out.gapsFile : null;
      const imports = out.files.map((f) => ({
        sheetId: f.sheetId,
        fileName: f.file,
        rows: [
          ...f.rows,
          ...(f.file === out.gapsFile && answered ? answered.rows : []),
          ...(f.file === gapsFile ? answered!.gaps!.rows.map((g) => ({ values: g.values, missing: g.missing })) : []),
        ],
      }));
      const ctx = { company: job.company, person: job.person, way: "screen" as const, today: await k.call(async (call) => call.ctx.today), now: k.now() };
      const built = await k.build(async (tx) => {
        const res = await applyPlan(tx, ctx, { plan: checked, newId: ready.newId, chatId: job.chatId, changes: changesOf(ready, pc), imports, source: "build", email: false });
        if (answered?.gaps && gapsFile) {
          const sheetId = out.files.find((f) => f.file === gapsFile)!.sheetId;
          await waitOnGaps(tx, ctx, res.app, sheetId, { personId: answered.gaps.personId, label: answered.gaps.label, columns: [...new Set(answered.gaps.rows.flatMap((g) => g.missing))] });
        }
        await touchChat(tx, k.w, job.chatId, { apps: [res.app] });
        const rows = imports.reduce((n, im) => n + im.rows.length, 0);
        const b: Built = { name: cap.name, app: res.app, key: res.key, rows, of: cap.data.reduce((n, f) => n + (totals.get(f) ?? 0), 0), sheets: checked.file.sheets.length, steps: stepsLabel(checked.file), rules: checked.file.rules.length };
        return { b, changeSet: res.changeSet };
      });
      await save({ ...state, built: [...state.built, built.b], pending: null, outcomes: [...state.outcomes, ...(ready.added ?? []), ...(answered ? [answered.outcome] : []), ...out.leftOut], lastChangeSet: built.changeSet });
      await show(INTRO_PARTS(draft, state, totals));
    }

    // The rows linked to each other from the files' own ids (a deal's account and contact), once every app is made.
    const linked = await linkBuilt(k, state.built, tables, job.chatId).catch((e: unknown) => {
      if (!(e instanceof KernelError)) console.error(e);
      return [{ item: "Links", why: `Bike couldn't link the rows from your files${e instanceof KernelError ? `: ${e.message}` : ""}. Say Link the rows to try again.` }];
    });
    if (linked.length) await save({ ...state, outcomes: [...state.outcomes, ...linked] });

    // Done (4d): the holidays the policies list are kept, text a document tried to direct Bike with is recorded, and
    // the plan is marked built.
    const pc = await k.call(planContext);
    const holidays = await k.tx((tx) => saveHolidays(tx, job.company, job.person, draft.plan.holidays, { chat: job.chatId, at: k.now() }));
    // The Ontology page, written from what was just built (4d says so only when it was).
    await checkCoherenceNow(k).catch((e: unknown) => console.error(e));
    const ontology = await ontologyNow(k).catch((e: unknown) => (console.error(e), false));
    await k.tx(async (tx) => {
      for (const f of draft.flags)
        await logEvent(tx, job.company, { at: k.now(), who: job.person, event: "document.flagged", details: { file: f.file, page: f.page, excerpt: f.excerpt }, chat: job.chatId });
      const last = state.built.at(-1);
      if (last && state.lastChangeSet) await markCreated(tx, k.w, job.planId, last.app, state.lastChangeSet);
    });
    await show(doneParts(draft.plan, { company: pc.company.name, people: state.people!, built: state.built, outcomes: state.outcomes, flags: draft.flags, holidays, ontology }), "done");
  } catch (e) {
    const known = e instanceof AiError || e instanceof KernelError;
    if (!known) console.error(e);
    const parts = INTRO_PARTS(draft, state, totals).map((p) => (p.kind === "status" ? { ...p, rows: p.rows.map((r) => (r.state === "doing" ? { ...r, state: "failed" as const } : r)) } : p));
    await show(parts, "failed", known ? e.message : TRY_AGAIN);
  }
}

// People from the export's people table, through the team file rules (2b maps other headers).
async function buildPeople(k: Work, draft: Draft, tables: ReadTable[]) {
  const file = draft.plan.people.file;
  const table = file ? tables.find((t) => t.file === file) : undefined;
  if (!file || !table) return { rows: 0, of: 0 };
  const check = await checkTeamFile(file, table.table, k.ai);
  await k.tx((tx) => importPeople(tx, k.job.company, k.job.person, check.rows, `build:${file}`, k.now()));
  return { rows: check.rows.length, of: Math.max(0, table.table.length - 1) };
}

// Prompt 2 for one app of the plan, from its own pages, tables, rules and connections; then prompt 4 for its rules.
// The kernel checks the design, its name and its rules against the company as it is now.
async function design(k: Work, cap: Draft["plan"]["capabilities"][number], pc: PlanContext, texts: ReadText[], tables: ReadTable[], draft: Draft): Promise<Pending> {
  const newId = crypto.randomUUID();
  const checkWith = (input: PlanInput) => checkPlan(input, { newId, files: pc.files, people: pc.peopleByEmail, companyRules: pc.companyRules });
  const builtNames = new Set(pc.order.map((id) => pc.files.get(id)!.name.toLowerCase()));
  const links = draft.plan.connections.filter((c) => (c.from === cap.name && builtNames.has(c.to.toLowerCase())) || (c.to === cap.name && builtNames.has(c.from.toLowerCase())));
  const request = [
    `Set up ${cap.name}: ${cap.what_it_runs}. ${cap.purpose}`,
    cap.rules.length ? `Its rules, from the policies:\n${cap.rules.map((r) => `- ${r}`).join("\n")}` : "",
    links.length ? `Where it connects to what is already built:\n${links.map((l) => `- ${l.says}`).join("\n")}` : "",
    cap.data.length
      ? `Its rows come from ${cap.data.join(", ")}, imported into its first sheet. The file's columns fill plain columns of that sheet (text, dates, amounts, people, choices, steps); a link can't be filled from a file, so a link column there stays empty for imported rows.`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  const own = tables.filter((t) => cap.data.includes(t.file));
  const out = await ask(
    capabilityDesigner,
    {
      user: pc.user,
      company: pc.company,
      existing: pc.existing,
      people: pc.people,
      conversation: [],
      currentPlan: null,
      latestMessage: request,
      documents: pagesOf(texts, cap.pages),
      tables: own.map((t) => ({ file: t.file, from: t.from, rows: Math.max(0, t.table.length - 1), header: t.table[0] ?? [] })),
    },
    k.ai,
    {
      check: (d) => [
        ...(d.type !== "new_capability" ? [`This is one app of a build: answer type "new_capability" for ${cap.name}.`] : []),
        ...(d.capability && d.capability.name.trim().toLowerCase() !== cap.name.toLowerCase() ? [`Name it ${cap.name}, as the plan does.`] : []),
        ...designProblems(d, checkWith, false),
      ],
    },
  );
  const { rules, couldNot } = await writeRules(out, pc, newId, checkWith, k.ai);
  const capability = { ...out.capability!, name: cap.name, later: [...out.capability!.later, ...couldNot.map((c) => c.sentence)] };
  const checked = checkWith({ capability, rules, alsoChanges: out.also_changes.filter((a) => a.kind === "add") });
  if (checked.problems.length) {
    // Said in the log, as the gateway says a failed answer: the chat only says to try again.
    console.warn(`Build: ${cap.name} refused by the kernel: ${checked.problems.join(" | ").slice(0, 1000)}`);
    throw new AiError(TRY_AGAIN);
  }

  // Prompt 2b maps each of its tables onto each sheet that can take it; the kernel picks the sheet where most of the
  // table's columns land.
  const people = await k.call(peopleOf);
  const imports = [];
  for (const t of own) {
    const [header = [], ...lines] = t.table;
    const options = [];
    for (const sheet of importTargets(checked.file)) {
      const columns = sheet.columns
        .filter((c) => !["computed", "link", "file"].includes(c.type))
        .map((c) => ({ name: c.name, type: c.type, ...(c.type === "step" ? { choices: sheet.steps?.map((s) => s.name) } : c.options ? { choices: c.options.map((o) => o.name) } : {}) }));
      // A sheet the table doesn't fit may get no usable mapping; it just isn't an option.
      const mapped = await ask(
        importMapping,
        { target: { capability: cap.name, sheet: sheet.name, columns }, file: { name: t.file, header, sample: lines.slice(0, 20) } },
        k.ai,
        { check: (o) => checkImport(sheet, t.table, o.mapping, people).problems, building: false },
      ).catch((e: unknown) => {
        if (e instanceof AiError) return null;
        throw e;
      });
      if (mapped) options.push({ sheetId: sheet.id, using: mapped.mapping, mapped: checkImport(sheet, t.table, mapped.mapping, people).mapping.length });
    }
    const best = bestSheet(options);
    if (!best) throw new AiError(`I couldn't match ${t.file} to any sheet of ${cap.name}.`);
    imports.push({ file: t.file, sheetId: best.sheetId, using: best.using });
  }
  // Choice values the files use that the design missed become choices, so their rows come in (M25).
  const added: { item: string; why: string }[] = [];
  for (const im of imports) {
    const t = own.find((x) => x.file === im.file)!;
    const into = checked.file.sheets.find((s) => s.id === im.sheetId)!;
    for (const f of foundChoices(into, t.table, im.using)) {
      const column = capability.sheets.find((s) => s.name === into.name)?.columns.find((c) => c.name === f.column);
      if (!column) continue;
      column.options = [...column.options, ...f.values];
      added.push({ item: `${f.values.map((v) => `“${v}”`).join(", ")} in ${f.column}`, why: `Used in ${im.file} but not among the choices. Added as ${f.values.length === 1 ? "a choice" : "choices"}.` });
    }
  }
  const withChoices = added.length ? checkWith({ capability, rules, alsoChanges: out.also_changes.filter((a) => a.kind === "add") }).problems : [];
  if (withChoices.length) {
    console.warn(`Build: ${cap.name} with its added choices refused by the kernel: ${withChoices.join(" | ").slice(0, 1000)}`);
    throw new AiError(TRY_AGAIN);
  }
  return { name: cap.name, newId, design: { ...out, capability }, rules, imports, question: null, answer: null, added };
}

// Every row of the app's tables, read by the kernel with the checked mapping, against its file as it would be created
// now.
async function importsFor(k: Work, p: Pending, pc: PlanContext, tables: ReadTable[], totals: Map<string, number>) {
  const checked = checkPlan(
    { capability: p.design.capability!, rules: p.rules, alsoChanges: p.design.also_changes.filter((a) => a.kind === "add") },
    { newId: p.newId, files: pc.files, people: pc.peopleByEmail, companyRules: pc.companyRules },
  );
  const people = await k.call(peopleOf);
  const files: { file: string; sheetId: string; rows: ImportCheck["rows"] }[] = [];
  let gaps: ImportCheck["gaps"] = [];
  let gapsFile = "";
  let sheet: Sheet = checked.file.sheets[0]!; // the sheet with the rows the question is about
  const leftOut: { item: string; why: string }[] = [];
  for (const im of p.imports) {
    const t = tables.find((x) => x.file === im.file);
    if (!t) continue;
    const into = checked.file.sheets.find((s) => s.id === im.sheetId)!;
    const c = checkImport(into, t.table, im.using, people);
    files.push({ file: im.file, sheetId: into.id, rows: c.rows });
    if (c.gaps.length && !gaps.length) {
      gaps = c.gaps;
      gapsFile = im.file;
      sheet = into;
    }
    const unread = (totals.get(im.file) ?? 0) - c.rows.length - (gapsFile === im.file ? c.gaps.length : 0);
    const first = c.checks.find((x) => x.action === "Leave this row out" && !c.gaps.some((g) => g.row === x.row));
    if (unread > 0) leftOut.push({ item: `${unread.toLocaleString("en-US")} ${into.row?.one ?? "row"} ${unread === 1 ? "row" : "rows"} in ${im.file}`, why: `${first?.issue ?? "Bike couldn't read them"}. Left out.` });
  }
  return { sheet, files, gaps, gapsFile, leftOut, file: checked.file };
}

// Prompt 2's question about the rows, checked: the person can edit every row, a value is one the column takes.
async function askQuestion(ai: AiWho, name: string, out: Awaited<ReturnType<typeof importsFor>>, pc: PlanContext, pages: ReadText[], tables: ReadTable[]) {
  const everyone = pc.people.map((x) => ({ id: pc.peopleByEmail.get(x.email.toLowerCase())!, name: x.name, email: x.email, title: x.title }));
  const editors = editorsOf(out.file, out.sheet.id, everyone);
  const missing = [...new Set(out.gaps.flatMap((g) => g.missing))].map((id) => out.sheet.columns.find((c) => c.id === id)!);
  return ask(
    importQuestion,
    {
      capability: name,
      file: out.gapsFile,
      from: tables.find((t) => t.file === out.gapsFile)?.from ?? null,
      rows: out.sheet.row ?? { one: "row", many: "rows" },
      count: out.gaps.length,
      missing: missing.map((c) => ({ name: c.name, type: c.type, ...(c.options ? { choices: c.options.map((o) => o.name) } : {}) })),
      examples: out.gaps.slice(0, 5).map((g) => g.row),
      people: editors.map((e) => ({ name: e.name, email: e.email, title: e.title })),
      documents: pages,
    },
    ai,
    { check: (q) => checkQuestion(q, { sheet: out.sheet, gaps: out.gaps, editors }), building: false },
  );
}

// What each Also change says, per app, for its Audit entry.
function changesOf(p: Pending, pc: PlanContext) {
  const changes = new Map<string, string[]>();
  const world = { newId: p.newId, newName: p.name, files: pc.files, people: pc.peopleByEmail, companyRules: pc.companyRules };
  for (const a of p.design.also_changes.filter((x) => x.kind === "add")) {
    const id = capabilityId(world, a.capability, p.newId);
    if (id) changes.set(id, [...(changes.get(id) ?? []), a.change]);
  }
  return changes;
}

// The coherence check (prompt 4's coherence mode) when the apps' texts changed, then the Ontology page (prompt 6), from
// Bike 1's server/ontology/write.ts checkCoherenceNow and writeOntology. Both keep work going (building: false), and a
// failed answer keeps what was there. Returns true when it ran / when a new Ontology was written.
async function checkCoherenceNow(k: Work): Promise<boolean> {
  const w = { company: k.job.company, person: k.job.person, now: k.now() };
  const input = await ontologyInput(k.sql, w);
  const hash = coherenceHash(input);
  if ((await readCoherence(k.sql, w))?.inputHash === hash) return false;
  try {
    const out = await ask(coherenceCheck, coherenceInputOf(input), k.ai, { check: (o) => checkCoherence(o.items, input), building: false });
    await saveCoherence(k.sql, w, hash, out.items);
    return true;
  } catch (e) {
    if (e instanceof AiError) return false;
    throw e;
  }
}

function ontologyNow(k: Work): Promise<boolean> {
  return writeOntology(k.sql, { company: k.job.company, person: k.job.person, now: k.now() }, (given, check) =>
    ask(ontologyWriter, given, k.ai, { check: (o) => check(writtenOf(o)), building: false })
      .then(writtenOf)
      .catch((e: unknown) => {
        if (e instanceof AiError) return null;
        throw e;
      }),
  );
}
