// Bike 1's recorded answers read where they are (../server/ai/fixtures), keyed exactly as Freewheel keys its own, for
// the replays whose recordings can't be copied into the open fixtures: Step 4's synthetic pack names someone with a
// private surname, so its recordings stay in Bike 1 (scripts/copy-fixtures.ts says "private"). A request that isn't
// the same as Bike 1's finds nothing here and falls back to Freewheel's own recordings, which log the miss. Where Bike 1
// isn't beside Freewheel (the open repo), the tests that use this are skipped.
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fixturesProvider, keyOf } from "../src/ai/providers/fixtures.ts";
import type { Provider, ProviderResponse } from "../src/ai/providers/types.ts";

const BIKE1 = path.join(import.meta.dirname, "..", "..", "server", "ai", "fixtures");
export const HAS_BIKE1 = existsSync(BIKE1);

type Recorded = { message: string; retry: unknown; response: ProviderResponse };

// byMessage: prompts whose context differs from Bike 1's on purpose (listed in the test that names them); for those, a
// recording of Bike 1's with the very same message, and no retry, stands in for the equivalent request.
export function bike1Recordings(byMessage: string[] = []): Provider {
  return {
    async call(req, key) {
      const saved = await readFile(path.join(BIKE1, req.prompt, `${keyOf(req)}.json`), "utf8").catch(() => null);
      if (saved) return (JSON.parse(saved) as Recorded).response;
      if (byMessage.includes(req.prompt) && !req.retry) {
        const dir = path.join(BIKE1, req.prompt);
        for (const f of await readdir(dir)) {
          const r = JSON.parse(await readFile(path.join(dir, f), "utf8")) as Recorded;
          if (r.message === req.message && !r.retry) return r.response;
        }
      }
      return fixturesProvider().call(req, key);
    },
  };
}
