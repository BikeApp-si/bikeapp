// A message on Home becomes a plan (5a–5f, 5j), from Bike 1's server/chat/design.ts: the designer (prompt 2), the
// kernel's check, the logic writer (prompt 4) for its rules, the kernel's check of the whole plan and its preview, then
// the plan reply. The Step / Status list in Bike's reply moves as each part is done (5b). Nothing here is live: Create
// applies it. AI proposes, Bike checks.
import type postgres from "postgres";
import { AiError, ask, TRY_AGAIN, type Who as AiWho } from "../ai/gateway.ts";
import { capabilityDesigner, type DesignOutput } from "../ai/prompts/capability-designer@11.ts";
import { logicWriter } from "../ai/prompts/logic-writer@7.ts";
import { readChat, savePlan, touchChat, turnInto, updateMessage, waitingPlan, type Part } from "../kernel/chats.ts";
import { planContext, type PlanContext } from "../kernel/plans/context.ts";
import type { DraftRule } from "../kernel/plans/draft.ts";
import { unnamedInRoles } from "../kernel/plans/named.ts";
import { checkPlan, type PlanInput } from "../kernel/plans/plan.ts";
import { previewPlan } from "../kernel/plans/preview-plan.ts";
import { describeCapability } from "../kernel/plans/structure.ts";
import { summary } from "../kernel/plans/summary.ts";
import { recordFlags } from "./flags.ts";
import type { PlanDraft } from "./types.ts";
import { workFor, type ChatJob } from "./work.ts";

export type DesignJob = ChatJob & {
  text: string;
  documents: { name: string; pages: number | null; text: string }[];
  tables?: { file: string; from: string | null; rows: number; header: string[] }[];
};

// Where a question about data goes (11a–11c) and where several apps go (4a–4b): set by the report and build parts, so
// this file doesn't import them. Each answers in the same reply.
type Handoff = (sql: postgres.Sql, job: ChatJob & { text: string }) => Promise<void>;
const handoffs: { report: Handoff | null; build: Handoff | null } = { report: null, build: null };
export const handReportsTo = (fn: Handoff) => void (handoffs.report = fn);
export const handBuildsTo = (fn: Handoff) => void (handoffs.build = fn);

const steps = (n: number) => ["Understand the request", `Check your ${n} capabilit${n === 1 ? "y" : "ies"} for a fit`, "Draft what to set up"];

// "1 sheet, 5 steps, 2 rules, 2 roles"; with Also changes, "1 sheet, 4 steps, 4 rules, 3 changes" (5j).
export function planSummary(file: Parameters<typeof summary>[0], changes: number): string {
  if (!changes) return summary(file);
  return `${summary(file).split(", ").slice(0, 3).join(", ")}, ${changes} change${changes === 1 ? "" : "s"}`;
}

export async function runDesign(sql: postgres.Sql, job: DesignJob): Promise<void> {
  const k = workFor(sql, job);
  const progress = (labels: string[], doneUpTo: number): Part => ({
    kind: "status",
    head: "Step",
    rows: labels.map((label, i) => ({ label, state: i < doneUpTo ? "done" : i === doneUpTo ? "doing" : "next" })),
  });
  const say = (parts: Part[], text = "") => k.say({ parts, text });

  try {
    const pc = await k.call(planContext);
    const labels = steps(pc.order.length);
    await say([progress(labels, 0)], "Working on it.");
    const { messages } = await k.tx((tx) => readChat(tx, k.w, job.chatId));
    const waiting = await k.tx((tx) => waitingPlan(tx, k.w, job.chatId));
    const waitingDraft = waiting?.draft as PlanDraft | undefined;
    // Exports with rows bring data, and only a build brings it in, every file at once with every row previewed (Dec 9,
    // after Fernwood's Create left its Sales CRM empty): the chat becomes a build without asking the designer.
    if (!waitingDraft && (job.tables ?? []).some((t) => t.rows > 0)) {
      await k.tx((tx) => turnInto(tx, k.w, job.chatId, "build"));
      if (!handoffs.build) throw new AiError(TRY_AGAIN);
      await handoffs.build(sql, { ...job, text: job.text });
      return;
    }
    // The conversation before this message: what was said, and the plans Bike replied with.
    const before = messages.filter((m) => m.id !== job.replyId).slice(0, -1);
    const conversation = before
      .filter((m) => m.status !== "working")
      .map((m) => ({ from: m.from, text: m.from === "person" ? m.text : m.text || (m.parts.some((p) => p.kind === "plan") ? "(sent the plan)" : "") }))
      .filter((m) => m.text);
    await say([progress(labels, 1)], "Working on it.");

    const newId = waitingDraft?.newId ?? crypto.randomUUID();
    const checkWith = (input: PlanInput) => checkPlan(input, { newId, files: pc.files, people: pc.peopleByEmail, companyRules: pc.companyRules });
    // Who the admin named: in this message, their earlier ones in the chat, and the documents.
    const said = { adminEmail: pc.user.email, people: pc.people, texts: [job.text, ...conversation.filter((m) => m.from === "person").map((m) => m.text), ...job.documents.map((d) => d.text)] };
    const design = await ask(
      capabilityDesigner,
      {
        user: pc.user,
        company: pc.company,
        existing: pc.existing,
        people: pc.people,
        conversation,
        currentPlan: waitingDraft ? { ...waitingDraft.design, rules: waitingDraft.rules } : null,
        latestMessage: job.text,
        documents: job.documents,
        tables: job.tables ?? [],
      },
      k.ai,
      { check: (d) => [...designProblems(d, checkWith, !!waitingDraft), ...(d.capability ? unnamedInRoles(d.capability.roles.map((role) => ({ capability: d.capability!.name, role })), d.also_changes, said) : [])] },
    );
    // Text in the documents that tried to direct Bike: recorded, never followed (a build records its own).
    if (design.type !== "build" && (job.documents.length || design.flags.length)) await k.tx((tx) => recordFlags(tx, k.w, { chatId: job.chatId }, job.documents, design.flags));
    // A question about data: the chat becomes a report chat, and the same reply answers it (11a–11c).
    // ── REPORT QUESTION GOES HERE ── the report part registers its answer with handReportsTo (see jobs.ts).
    if (design.type === "report") {
      await k.tx((tx) => turnInto(tx, k.w, job.chatId, "report"));
      if (!handoffs.report) throw new AiError("Reports from chat aren't ready yet.");
      await handoffs.report(sql, { ...job, text: job.text });
      return;
    }
    // Several apps: the chat becomes a build, and the same reply reads the files and plans it (4a–4b).
    if (design.type === "build") {
      await k.tx((tx) => turnInto(tx, k.w, job.chatId, "build"));
      if (!handoffs.build) throw new AiError(TRY_AGAIN);
      await handoffs.build(sql, { ...job, text: job.text });
      return;
    }
    await say([progress(labels, 2)], "Working on it.");

    if (design.type !== "new_capability" || !design.capability) {
      await finishWith(k.say, design);
      return;
    }

    const { rules, couldNot } = await writeRules(design, pc, newId, checkWith, k.ai);
    const capability = { ...design.capability, later: [...design.capability.later, ...couldNot.map((c) => c.sentence)] };
    const checked = checkWith({ capability, rules, alsoChanges: design.also_changes });
    if (checked.problems.length) throw new AiError(TRY_AGAIN);
    const preview = await k.call((call) => previewPlan(call, checked));
    const changes = design.also_changes.filter((a) => a.kind === "add").length;
    const draft: PlanDraft = {
      newId,
      design: { ...design, capability },
      rules,
      couldNot,
      summary: planSummary(checked.file, changes),
      preview,
      import: waitingDraft?.import ?? null,
    };
    await k.tx(async (tx) => {
      const plan = await savePlan(tx, k.w, job.chatId, job.replyId, draft, { name: capability.name, summary: draft.summary });
      await updateMessage(tx, k.w, job.replyId, { text: "", parts: [{ kind: "plan", planId: plan.id }], status: "done" });
      await touchChat(tx, k.w, job.chatId, { title: capability.name });
    });
  } catch (e) {
    if (!(e instanceof AiError)) console.error(e);
    await k.say({ text: e instanceof AiError ? e.message : TRY_AGAIN, parts: [], status: "failed" });
  }
}

// The designer's answer is usable when its app and Also changes compile; its rules come next.
export function designProblems(d: DesignOutput, checkWith: (i: PlanInput) => { problems: string[] }, waiting: boolean): string[] {
  if (d.type === "build" && waiting) return ["There is a waiting plan; change it rather than starting a build."];
  if (d.type === "clarify" && !d.question?.options.length) return ["A question needs its choices."];
  if (d.type !== "new_capability") return [];
  if (!d.capability) return ["A new app needs its sheets."];
  return checkWith({ capability: d.capability, rules: [], alsoChanges: d.also_changes }).problems;
}

// The rules from the designer's sentences, written by prompt 4 against the plan's structure (the new app first, then
// the others as the plan leaves them), and checked with the whole plan.
export async function writeRules(
  design: DesignOutput,
  pc: PlanContext,
  newId: string,
  checkWith: (i: PlanInput) => ReturnType<typeof checkPlan>,
  who: AiWho,
): Promise<{ rules: DraftRule[]; couldNot: { sentence: string; reason: string }[] }> {
  if (!design.rule_requests.length || !design.capability) return { rules: [], couldNot: [] };
  const shape = checkWith({ capability: design.capability, rules: [], alsoChanges: design.also_changes });
  const files = new Map([...pc.files, ...[...shape.edited].map(([id, e]) => [id, e.after] as const), [newId, shape.file]]);
  const out = await ask(
    logicWriter,
    {
      company: { name: pc.company.name, timeZone: pc.company.timeZone },
      capabilities: [newId, ...pc.order].map((id) => describeCapability(id, files, pc.personName)),
      people: pc.people.map((p) => ({ name: p.name, email: p.email, title: p.title })),
      sentences: design.rule_requests,
    },
    who,
    { check: (o) => checkWith({ capability: design.capability!, rules: o.rules, alsoChanges: design.also_changes }).problems },
  );
  return { rules: out.rules, couldNot: out.could_not };
}

// A reply that isn't a plan: a question with choices (sent back as the next message), or words pointing to where to
// do it.
async function finishWith(say: (m: { text?: string; parts?: Part[]; status?: "done" }) => Promise<void>, d: DesignOutput) {
  const parts: Part[] = d.type === "clarify" && d.question ? [{ kind: "buttons", buttons: d.question.options.map((o) => ({ action: "reply", label: o })) }] : [];
  const text = d.type === "clarify" && d.question ? `${d.lead}\n\n${d.question.text}` : d.lead;
  await say({ text, parts, status: "done" });
}
