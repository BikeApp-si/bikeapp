// Filters in plain words (Bike 1's server/filters/words.ts, 0.4 M21): the small model's answer, turned into the
// sheet's filters by the kernel (kernel/filter-words.ts). A name the kernel can't use goes back to the model once;
// after that, what could be used is kept and the rest is said in plain words. Nothing is saved. Runs outside the
// kernel's transactions.
import { AiError, ask } from "../ai/gateway.ts";
import type { Who } from "../ai/log.ts";
import { filterWords } from "../ai/prompts/filter-words@1.ts";
import { filtersFrom, type filterWordsInput } from "../kernel/filter-words.ts";
import type { Filter } from "../kernel/query.ts";

export async function wordsToFilters(
  prep: Awaited<ReturnType<typeof filterWordsInput>>,
  who: Who,
): Promise<{ ok: true; filters: Filter[]; couldNot: string[] } | { ok: false; error: string }> {
  let made: ReturnType<typeof filtersFrom> | null = null;
  try {
    await ask(filterWords, prep.input, who, {
      building: false,
      check: (o) => {
        made = filtersFrom(prep.sheet, prep.people, o);
        // Only what the kernel added; what the model itself says it can't do is a fine answer.
        return made.couldNot.slice(o.could_not.length);
      },
    });
  } catch (e) {
    if (!(e instanceof AiError)) throw e;
    if (!made) return { ok: false, error: e.message };
  }
  const out = made as ReturnType<typeof filtersFrom> | null;
  if (!out) return { ok: false, error: "Bike couldn't turn that into filters. Try saying it differently." };
  return { ok: true, filters: out.filters, couldNot: out.couldNot };
}
