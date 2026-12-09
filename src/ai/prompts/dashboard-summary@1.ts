import { z } from "zod";
import type { TileNumbers } from "../../kernel/dashboard/tiles.ts";
import { type Prompt } from "../prompt.ts";
import { companyWays, PLAIN_WORDS } from "./shared.ts";
import type { Formats } from "../../lib/format.ts";

// A dashboard's summary (G3, small model): a few sentences from the numbers the kernel worked out for the person who
// clicked Refresh summary, passed as data. Written once per click, never on a view; the kernel checks every number in
// it is one the tiles give.

export type SummaryInput = { title: string; today: string; tiles: TileNumbers[]; formats?: Formats };

export const summaryOutput = z.object({ summary: z.string().min(1).max(600) });
export type SummaryOutput = z.infer<typeof summaryOutput>;

const SYSTEM = `You write the summary on a dashboard in Bike, from its tiles' numbers only. Two to four short sentences: what stands out first, with its number in **bold**, then what changed or needs a look (a drop against last month, the biggest one, a gap). Use only numbers the tiles give, or plain differences and percents of them; say them as the tiles write them ("$95,300", "87%"). No lists, no headings.
${PLAIN_WORDS}

Answer with the JSON object only.`;

export const dashboardSummary: Prompt<SummaryInput, SummaryOutput> = {
  name: "dashboard-summary",
  version: 1,
  model: "small",
  effort: "low",
  maxTokens: 800,
  structured: true,
  system: SYSTEM,
  schema: summaryOutput,
  render(i) {
    return {
      context: [JSON.stringify({ dashboard: i.title }), companyWays(i.formats, ["write"])].filter(Boolean).join("\n"),
      message: JSON.stringify({ today: i.today, tiles: i.tiles }),
    };
  },
};
