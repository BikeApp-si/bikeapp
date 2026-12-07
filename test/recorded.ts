// Bike 1's recorded answers for a replay, from src/ai/fixtures (copied with `pnpm fixtures:copy`). A request that is the
// very same as Bike 1's replays its recording as it is; one that isn't (Freewheel's Fernwood and prompts differ
// slightly) gets, from a stand-in, the recording named here for its prompt. Each test says which prompts needed the
// stand-in (`standIns`); those want recording again with a real key before the proof. Any other prompt (the Ontology,
// suggestions) gets an empty answer.
import { readFileSync } from "node:fs";
import path from "node:path";
import { FIXTURES_DIR, fixturesProvider, MissingFixture } from "../src/ai/providers/fixtures.ts";
import type { Provider, ProviderResponse } from "../src/ai/providers/types.ts";

const recorded = (prompt: string, key: string) => (JSON.parse(readFileSync(path.join(FIXTURES_DIR, prompt, `${key}.json`), "utf8")) as { response: ProviderResponse }).response;

// keys: prompt@version → [the recorded first answer, the recorded answer on a retry (optional)].
export function recordedOrStandIn(keys: Record<string, [string, string?]>, empty: unknown = { items: [] }): Provider & { standIns: Set<string> } {
  const replay = fixturesProvider();
  const standIns = new Set<string>();
  return {
    standIns,
    async call(req, key) {
      const mine = keys[req.prompt];
      if (!mine) return { model: req.model, text: JSON.stringify(empty), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
      try {
        return await replay.call(req, key);
      } catch (e) {
        if (!(e instanceof MissingFixture)) throw e;
        standIns.add(req.prompt);
        return recorded(req.prompt, req.retry && mine[1] ? mine[1] : mine[0]);
      }
    },
  };
}
