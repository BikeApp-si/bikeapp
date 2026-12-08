// Writing the Ontology (4e) with prompt 6, and the coherence check its Worth a look starts with (Bike 1's
// server/ontology/write.ts, the AI side; the kernel side is kernel/ontology-write.ts and kernel/coherence.ts). Each runs
// when what it reads from has changed (by hash); the Ontology at most once every 10 minutes. Regenerate, and a page that
// finds it out of date, queue it as a job; the job checks first, then writes. An answer that doesn't pass keeps the
// last one. With no model nothing is queued: the page reads from the app files.
import type postgres from "postgres";
import { enqueue } from "../jobs/queue.ts";
import { register } from "../jobs/run.ts";
import { checkCoherence, coherenceHash, coherenceInputOf, readCoherence, saveCoherence } from "../kernel/coherence.ts";
import { ontologyInput } from "../kernel/ontology.ts";
import { writeOntology, writtenOf, type WriteWith } from "../kernel/ontology-write.ts";
import type { Who as KernelWho } from "../kernel/saved-views.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { AiError, ask } from "./gateway.ts";
import type { Who } from "./log.ts";
import { coherenceCheck } from "./prompts/coherence-check@2.ts";
import { ontologyWriter } from "./prompts/ontology-writer@2.ts";
import { hasModel } from "./settings.ts";

// Prompt 6, as the kernel's writeOntology asks it: its answer, or null when it gave none that passed.
export const promptSix = (who: Who): WriteWith => async (given, check) => {
  try {
    return writtenOf(await ask(ontologyWriter, given, who, { check: (o) => check(writtenOf(o)), building: false }));
  } catch (e) {
    if (e instanceof AiError) return null;
    throw e;
  }
};

const aiWho = (sql: postgres.Sql, w: KernelWho): Who => ({ sql, company: w.company, person: w.person, ...(w.now ? { now: () => w.now! } : {}) });

// The coherence check (prompt 4's coherence mode) when the app texts changed. Returns true when it ran.
export async function checkCoherenceNow(sql: postgres.Sql, w: KernelWho): Promise<boolean> {
  const input = await ontologyInput(sql, w);
  const hash = coherenceHash(input);
  if ((await readCoherence(sql, w))?.inputHash === hash) return false;
  try {
    const out = await ask(coherenceCheck, coherenceInputOf(input), aiWho(sql, w), { check: (o) => checkCoherence(o.items, input), building: false });
    await saveCoherence(sql, w, hash, out.items);
    return true;
  } catch (e) {
    if (e instanceof AiError) return false;
    throw e;
  }
}

// The job: the coherence check, then the Ontology. Returns whether a new version was written.
export async function runOntology(sql: postgres.Sql, w: KernelWho): Promise<boolean> {
  await checkCoherenceNow(sql, w);
  return writeOntology(sql, w, promptSix(aiWho(sql, w)));
}

// Queued once: a second request while one waits adds nothing. With no model nothing is queued.
export async function queueOntology(sql: postgres.Sql, w: KernelWho): Promise<boolean> {
  if (!(await hasModel(sql, w.company))) return false;
  return sql.begin(async (tx) => {
    const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${q(schemaFor(w.company))}.people where id = $1`, [w.person]);
    if (!p?.admin) return false;
    const [waiting] = await tx.unsafe(`select 1 from ${q(schemaFor(w.company))}.jobs where kind = 'ontology' and status = 'queued' limit 1`);
    if (waiting) return false;
    await enqueue(tx, w.company, w.person, "ontology", { person: w.person });
    return true;
  });
}

// F16 · ontology: the worker's runner for the "ontology" jobs.
export function registerOntology(sql: postgres.Sql): void {
  register<{ person: string }>("ontology", async (p, job) => void (await runOntology(sql, { company: job.company, person: p.person })));
}
