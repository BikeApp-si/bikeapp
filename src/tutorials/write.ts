// From Bike 1's server/tutorials/write.ts. An app's tutorial for this person (0.4, M24; G6): read back when one exists
// for their access and the app's version; otherwise written once by the small model from their access summary, checked
// by the kernel (one retry with its problems), kept, and read back. The AI call runs outside the kernel's transactions.
import type postgres from "postgres";
import { AiError, ask } from "../ai/gateway.ts";
import { tutorialWriter } from "../ai/prompts/tutorial-writer@3.ts";
import type { Call } from "../kernel/call.ts";
import { asPerson } from "../kernel/reads.ts";
import { checkTutorial, saveTutorial, tutorialState, type Tutorial, type TutorialState } from "../kernel/tutorial.ts";

export type Reader = { company: string; person: string; now?: Date };
export type TutorialAnswer = { ok: true; state: Extract<TutorialState, { ready: true }> } | { ok: false; error: string };

export async function tutorialFor(sql: postgres.Sql, who: Reader, appRef: string): Promise<TutorialAnswer> {
  const at = who.now ?? new Date();
  const k = <T>(fn: (call: Call) => Promise<T>) => asPerson(sql, who.company, who.person, at, fn);
  const first = await k((call) => tutorialState(call, appRef));
  if (first.ready) return { ok: true, state: first };
  const failed = { ok: false as const, error: `Bike couldn't write ${first.capability}'s tutorial just now. Try again in a moment.` };
  let page: Tutorial;
  try {
    page = await ask(
      tutorialWriter,
      { company: first.company, access: first.summary },
      { sql, company: who.company, person: who.person, app: first.app, ...(who.now ? { now: () => who.now! } : {}) },
      { building: false, check: (o) => checkTutorial(first.summary, o) },
    );
  } catch (e) {
    if (e instanceof AiError) return failed;
    throw e;
  }
  await k((call) => saveTutorial(call, first.app, first.version, first.hash, page, at));
  const now = await k((call) => tutorialState(call, appRef));
  return now.ready ? { ok: true, state: now } : failed;
}
