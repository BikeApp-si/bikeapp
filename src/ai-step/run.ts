// An AI step a rule queued (prompt 5), from Bike 1's server/ai-step/run.ts: the row in, a suggestion out, kept as a
// proposal that waits on a person (8h). Run by Bike itself (no person), reading only that row. The model's answer is
// checked by the kernel (checkAnswer) and sent back once; a second failure ends the step "failed". With no model the
// step is skipped, as when its row is gone: the rule's other actions already ran. The day runs without AI.
import type postgres from "postgres";
import { AiError, ask, NoModel } from "../ai/gateway.ts";
import { aiStep } from "../ai/prompts/ai-step@1.ts";
import { register, type Job } from "../jobs/run.ts";
import { aiStepWork, checkAnswer, endStep, saveProposal } from "../kernel/proposals.ts";
import { todayOf } from "../kernel/waiting.ts";
import { recordFlags } from "./flags.ts";

export type AiStepJob = { aiStep: string };

export async function runAiStep(sql: postgres.Sql, company: string, aiStepId: string, now = () => new Date()): Promise<void> {
  const work = await sql.begin(async (tx) => aiStepWork(tx, company, aiStepId, await todayOf(tx, company, now())));
  if (!work) return;
  if (work.skip) return endStep(sql, company, aiStepId, "skipped", now());
  // Freewheel keeps no uploaded files yet: the row's own words are read, without its receipt.
  try {
    const out = await ask(
      aiStep,
      {
        capability: work.app,
        rowName: work.rowName,
        question: work.step.question,
        column: { name: work.column.name, type: work.column.type, ...(work.column.options ? { choices: work.column.options.map((o) => o.name) } : {}) },
        values: work.values,
        document: null,
        image: null,
      },
      { sql, company, person: null, app: work.step.app, now },
      { check: (o) => checkAnswer(o.value, work.column), building: false },
    );
    await sql.begin(async (tx) => {
      const at = now();
      await saveProposal(tx, company, work, out, at);
      // Text in the row that tried to direct the step: recorded, never followed.
      if (out.flags.length) await recordFlags(tx, company, { who: null, app: work.step.app, when: at }, [{ name: work.title, text: "" }], out.flags);
    });
  } catch (e) {
    await endStep(sql, company, aiStepId, e instanceof NoModel ? "skipped" : "failed", now());
    if (!(e instanceof AiError)) throw e;
  }
}

// F16 · AI steps: the worker's runner for the "ai-step" jobs a rule queues (kernel/rules.ts).
export function registerAiSteps(sql: postgres.Sql, now?: () => Date): void {
  register<AiStepJob>("ai-step", (p: AiStepJob, job: Job) => runAiStep(sql, job.company, p.aiStep, now));
}
